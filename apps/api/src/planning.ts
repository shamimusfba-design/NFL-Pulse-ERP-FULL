import { lineKey, sewingPlaces } from './production/places';
import { cancelledStyles } from './planning-records/ship-plan';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsNumber, IsObject, IsOptional, IsString, Max, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { Prisma } from '@prisma/client';
import { JwtAuthGuard } from './auth';
import { PrismaService } from './prisma.service';
import { actorOf } from './merch/merch.common';
import { stepDataOf, toJson } from './merch/merch.common';
import { draftPlan, LEAD_KEY, readLead, rowsFromPlan, syncTnaStep, withProcesses } from './merch/tna.link';
import { cleanLead, DEFAULT_LEAD, LEAD_ROWS, leadProblem, leadTable } from './planning-records/lead.rules';
import { loadActuals } from './planning-records/actuals';
import { type Actuals, BEHIND, bestMonth, FIELDS, Load, loadsOf, type Outside, slotOf, spread } from './planning-records/actuals.rules';
import { openWork } from './planning-records/open-work';
import { planningFollowUp } from './planning-records/planning-records.controller';
import { statusFacts } from './management/present-status';
import { ahead, AHEAD_STEPS, presentStatus } from './management/management.rules';
import { needsOf, PROCESSES } from './production/production.rules';
import { cutNeed } from './cutting/extra-cut.rules';
import { classify } from './ie/library.rules';
import { fitPlan } from './planning-records/line-watch.rules';
import {
  TA_DATE_FIELDS,
  type TaDateField,
  type HolidayEntry,
  type TaActivityTrack,
  addDays,
  iso,
  dateOnly,
  dayOnlyUtc,
  inclusiveDays,
  diffDays,
  firstCcd,
  slotForDate,
  monthKey,
  daysInMonth,
  daysInSlot,
  styleFacts,
  sewingLeadDays,
  timelineSpan,
  compressRows,
  buildTaRows,
  scheduleFromCcd,
  computeCriticalPathAndRisk,
  buildSectionTasksForApprovedTa,
  floorJobs,
  floorOver,
  floorTable,
  floorText,
  floorUsed,
  openDay,
  type FloorJob,
  addWorkingDays,
  workingDays,
  dropReferenceCopies,
  overlappingPlans,
  followDates,
  FOLLOW_STEPS,
  pushLaterPlans,
  T_AND_A_SECTION,
  type LinePlan,
  holidaysOn,
  riskOf,
} from './planning.rules';
import { jobInSearch } from './job-number';
import { oldStep } from './tasks/flow.rules';
import { LEARNING_DAYS, largestShare, runningPace, sewingDays } from './planning.curve';
import { closedDays, PUBLIC_HOLIDAYS, workDayChange } from './planning.holidays';

export {
  TA_DATE_FIELDS,
  firstCcd,
  daysInSlot,
  buildTaRows,
  scheduleFromCcd,
  computeCriticalPathAndRisk,
  buildSectionTasksForApprovedTa,
};

function toPrismaJson(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/** Dated tasks for every department when the T&A of a style is approved. Approved again with other dates, the open tasks get the new ones. Returns how many were new. */
export async function createSectionTasks(tx: Prisma.TransactionClient, order: { id: string; jobNo: string }, style: { id: string; styleNo: string }, planning: Record<string, any>) {
  let created = 0;
  // In the order workflow, file handover and size set have their own tasks.
  const inWorkflow = await tx.merchStep.count({ where: { styleId: style.id } });
  const have = await tx.task.findMany({ where: { orderId: order.id, entityId: style.id, status: { not: 'CANCELLED' } }, select: { id: true, title: true, module: true, status: true, flowKey: true } });
  for (const { dueDate, ...task } of buildSectionTasksForApprovedTa({ id: order.id, jobNo: order.jobNo }, { id: style.id, styleNo: style.styleNo }, planning)) {
    if (inWorkflow && /^Complete (File Handover|Test Cutting)/.test(task.title)) continue;
    const same = have.filter((t) => (task.flowKey ? (t.flowKey || oldStep(t.title)) === task.flowKey : t.module === task.module && t.title === task.title)), open = same.filter((t) => t.status !== 'COMPLETED');
    if (open.length) await tx.task.updateMany({ where: { id: { in: open.map((t) => t.id) } }, data: { dueAt: dueDate } });
    if (same.length) continue;
    await tx.task.create({ data: { ...task, dueAt: dueDate, status: 'PENDING' } });
    created += 1;
  }
  return created;
}

const PLANNING_ROLES = ['ADMIN', 'PLANNING'];
export const NFL_SHIFTING_LINES = new Set(['D1', 'D2', 'E1', 'E2', 'F', 'G1', 'G2', 'H1', 'H2', 'U', 'V1', 'V2', 'W1', 'W2', 'ZA1', 'ZA2']);

/** Reasons a planner picks when a line plan is late. The web has the same list. */
export const DELAY_REASONS = ['FABRIC', 'TRIMS', 'PRINT_EMB', 'CUTTING', 'SAMPLE_PP', 'FILE', 'BUYER', 'LINE_BUSY', 'LOW_OUTPUT', 'MACHINE', 'MANPOWER', 'OTHER'] as const;
/** Carries the result of a trial out of a transaction that must not be saved. */
class TrialDone extends Error {
  constructor(readonly result: any) { super('trial'); }
}

class TaStylePlanDto {
  @IsString() styleId!: string;
  @IsOptional() @IsDateString() orderConfirmDate?: string;
  @IsOptional() @IsDateString() yarnInhouseDate?: string;
  @IsOptional() @IsDateString() ppSampleApprovalDate?: string;
  @IsOptional() @IsObject() applicableProcesses?: Record<string, boolean>;
  /** per process: made outside, and by whom. Sets the print / embroidery outside flags used by Merchandising and the heatmap. */
  @IsOptional() @IsObject() outsideProcesses?: Record<string, { outside?: boolean; vendor?: string }>;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) fabricRequiredKg?: number;
  @IsOptional() @IsDateString() yarnDyeingStart?: string;
  @IsOptional() @IsDateString() yarnDyeingEnd?: string;
  @IsOptional() @IsDateString() knittingStart?: string;
  @IsOptional() @IsDateString() knittingEnd?: string;
  @IsOptional() @IsDateString() dyeingFinishingStart?: string;
  @IsOptional() @IsDateString() dyeingFinishingEnd?: string;
  @IsOptional() @IsDateString() aopStart?: string;
  @IsOptional() @IsDateString() aopEnd?: string;
  @IsOptional() @IsDateString() trimsInhouseDate?: string;
  @IsOptional() @IsDateString() fileHandoverDate?: string;
  @IsOptional() @IsDateString() ppMeetingDate?: string;
  @IsOptional() @IsDateString() testCuttingDate?: string;
  @IsOptional() @IsDateString() cuttingStart?: string;
  @IsOptional() @IsDateString() cuttingEnd?: string;
  @IsOptional() @IsDateString() printingStart?: string;
  @IsOptional() @IsDateString() printingEnd?: string;
  @IsOptional() @IsDateString() stoneStart?: string;
  @IsOptional() @IsDateString() stoneEnd?: string;
  @IsOptional() @IsDateString() embroideryStart?: string;
  @IsOptional() @IsDateString() embroideryEnd?: string;
  @IsOptional() @IsDateString() sewingStartDate?: string;
  @IsOptional() @IsDateString() sewingEnd?: string;
  @IsOptional() @IsDateString() garmentWashStart?: string;
  @IsOptional() @IsDateString() garmentWashEnd?: string;
  @IsOptional() @IsDateString() finishingStart?: string;
  @IsOptional() @IsDateString() finishingEnd?: string;
  @IsOptional() @IsDateString() preFinalInspection?: string;
  @IsOptional() @IsDateString() finalInspection?: string;
  @IsOptional() @IsDateString() exFactoryDate?: string;
  @IsOptional() @IsDateString() cargoClosingDate?: string;
  @IsOptional() @IsBoolean() printOutsidePlan?: boolean;
  @IsOptional() @IsBoolean() embroideryOutsidePlan?: boolean;
  @IsOptional() @IsIn(['PRINTING', 'EMBROIDERY', 'BOTH', 'OTHER']) outsideProcessType?: 'PRINTING' | 'EMBROIDERY' | 'BOTH' | 'OTHER';
  @IsOptional() @IsString() outsideVendor?: string;
  @IsOptional() @IsString() outsideDescription?: string;
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() replanReason?: string;
  @IsOptional() actualDates?: Record<string, string>;
  @IsOptional() activityTracking?: Record<string, TaActivityTrack>;
}

class SaveTaPlanDto {
  @IsArray() @ValidateNested({ each: true }) @Type(() => TaStylePlanDto) styles!: TaStylePlanDto[];
  @IsOptional() @IsString() remarks?: string;
  @IsOptional() @IsString() replanReason?: string;
  @IsOptional() @IsBoolean() approve?: boolean;
  @IsOptional() @IsBoolean() capacityOverride?: boolean;
  /** the signed paper T&A is in hand; needed before the first approval */
  @IsOptional() @IsBoolean() signedCopy?: boolean;
}

class GenerateDto { @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) styleIds?: string[]; }
/** The processes and the fabric kg as they stand on the planner's screen. */
class GenerateOneDto { @IsOptional() @IsString() styleId?: string; @IsOptional() @IsObject() applicableProcesses?: Record<string, boolean>; @IsOptional() @Type(() => Number) @IsNumber() @Min(0) fabricRequiredKg?: number; }
class LeadDto { @IsObject() table!: Record<string, any>; }
/** What the T&A of a style is counted from. */
const TA_INCLUDE = { purchaseOrders: true, merchSteps: true, order: { include: { buyer: true } } } satisfies Prisma.StyleInclude;

const factoryToday = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
/** Hours a day in a saved plan, and the machines its job needs. */
export const hoursOf = (g: any) => Number(g?.totalHours) || Number(g?.workingHours || 8) + Number(g?.overtimeHours || 0);
export const machinesOfPlan = (sm: any) => Number(sm?.ieBulletin?.machineQty ?? sm?.ganttPlan?.machineQty) || 0;
class WorkDayDto {
  @IsArray() @ArrayMaxSize(31) @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true }) dates!: string[];
  @IsIn(['GENERAL', 'OT', 'OFF']) work!: 'GENERAL' | 'OT' | 'OFF';
  /** hours worked on an opened day */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(24) hours?: number;
  /** "NFL|Sewing-01"; empty: the whole factory */
  @IsOptional() @IsString() @MaxLength(60) floor?: string;
}

class FloorLimitDto { @IsString() @MaxLength(60) floor!: string; /** 0: no limit */ @Type(() => Number) @IsNumber() @Min(0) @Max(5000) machines!: number; }

class GanttUpdateDto {
  @IsOptional() @IsString() lineId?: string;
  @IsOptional() @IsString() lineCode?: string;
  @IsOptional() @IsString() factoryCode?: string;
  @IsOptional() @IsString() floorCode?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(24) workingHours?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.1) smv?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) manpower?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100) efficiencyPct?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(200) achievementPct?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) machineQty?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) overtimeHours?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) changeoverMinutes?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100) learningEfficiencyPct?: number;
  /** working days until a new style runs at full efficiency */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(60) learningDays?: number;
  /** pieces an hour at 100% efficiency, for a job without an IE bulletin */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) targetPerHour?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) actualQty?: number;
  @IsOptional() @IsDateString() preStartDate?: string;
  @IsOptional() @IsDateString() startDate?: string;
  @IsOptional() @IsDateString() finishDate?: string;
  @IsOptional() @IsBoolean() skipSunday?: boolean;
  /** keep the plan's number of working days and work out the finish date from the new start */
  @IsOptional() @IsBoolean() keepWorkingDays?: boolean;
  /** what to do when another plan uses the line on the same days */
  @IsOptional() @IsIn(['REFUSE', 'PUSH', 'ALLOW']) onOverlap?: 'REFUSE' | 'PUSH' | 'ALLOW';
  @IsOptional() @IsBoolean() locked?: boolean;
  @IsOptional() @IsString() shiftProfile?: string;
  @IsOptional() @IsString() planningStatus?: string;
  @IsOptional() @IsString() splitPlanJson?: string;
  @IsOptional() @IsString() remark?: string;
  /** why the plan is late; '' takes it away */
  @IsOptional() @IsIn(['', ...DELAY_REASONS]) delayReason?: string;
  @IsOptional() @IsIn(['DRAFT', 'REVIEWED']) status?: 'DRAFT' | 'REVIEWED';
}

class GanttChangeDto extends GanttUpdateDto {
  @IsString() styleId!: string;
}
class GanttWhatIfDto {
  /** in the order the planner made them */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => GanttChangeDto) changes!: GanttChangeDto[];
  /** false or left out: only calculate, nothing is saved */
  @IsOptional() @IsBoolean() keep?: boolean;
}

class OutsideDto { @Type(() => Number) @IsNumber() @Min(0) qty!: number; @IsOptional() @IsString() @MaxLength(120) vendor?: string; @IsOptional() @IsDateString() from?: string; @IsOptional() @IsDateString() to?: string; }
/** The sections that Central Planning plans, with the desk that makes the work order when a part goes outside. Knitting and dyeing are planned by their section planner. */
const CENTRAL_DESK: Record<string, string> = { cutting: 'MERCH_BULK', printing: 'PRINTING', embroidery: 'EMBROIDERY', sewing: 'MERCH_BULK', finishing: 'MERCH_BULK' };
class MoveDto {
  @IsString() styleId!: string;
  @IsIn(Object.keys(CENTRAL_DESK), { message: 'Knitting and dyeing are planned by the section planner' }) section!: string;
  @IsString() @MaxLength(300) reason!: string;
  @IsOptional() @IsDateString() start?: string;
  @IsOptional() @IsDateString() end?: string;
  @IsOptional() @IsIn(['PUSH', 'ALLOW']) onOverlap?: 'PUSH' | 'ALLOW';
  @IsOptional() @ValidateNested() @Type(() => OutsideDto) outside?: OutsideDto;
}
class GanttApproveDto {
  @IsOptional() @IsArray() styleIds?: string[];
  @IsOptional() @IsBoolean() capacityOverride?: boolean;
}

/** Pieces a day of the floor sections until Planning writes its own figure and there is no full month of entries yet. */
const NO_OUTPUT_YET: Record<string, [process: string, daily: number]> = { cutting: ['CUT', 60000], sewing: ['SEW', 42000], finishing: ['PACK', 45000] };
const DEFAULT_CAPACITY_POLICIES = {
  weeklyHoliday: 'SUNDAY',
  holidays: PUBLIC_HOLIDAYS,
  thresholds: { greenMax: 85, amberMax: 100 },
  bulk: {
    knitting: {
      label: 'Knitting', unit: 'KG', dailyCapacity: 8500, sundayFactor: 0.5,
      workingHours: 23, normalShifts: 2, sundayShifts: 1,
      machineRules: [
        { dia: '30–32', fabric: 'Rib', minCount: 20, maxCount: 40, highKg: 200, lowKg: 200 },
        { dia: '30–32', fabric: 'Single Jersey', minCount: 25, maxCount: 40, highKg: 250, lowKg: 200 },
        { dia: '30–32', fabric: 'Terry', minCount: 20, maxCount: 40, highKg: 250, lowKg: 250 },
        { dia: '34–38', fabric: 'Rib', minCount: 20, maxCount: 40, highKg: 250, lowKg: 250 },
        { dia: '34–38', fabric: 'Single Jersey', minCount: 25, maxCount: 40, highKg: 400, lowKg: 300 },
        { dia: '34–38', fabric: 'Terry', minCount: 25, maxCount: 40, highKg: 400, lowKg: 300 },
      ],
    },
    dyeing: { label: 'Dyeing', unit: 'KG', dailyCapacity: 9500, sundayFactor: 0 },
    cutting: { label: 'Cutting', unit: 'PCS', dailyCapacity: null, sundayFactor: 0 },
    printing: { label: 'Printing', unit: 'PCS', dailyCapacity: 58500, sundayFactor: 0 }, // Print & Emb Capacity of the factory: machines and tables 20,500, manual 35,000, heat press 3,000
    embroidery: { label: 'Embroidery', unit: 'PCS', dailyCapacity: 7300, sundayFactor: 0 },
    sewing: { label: 'Sewing', unit: 'PCS', dailyCapacity: null, sundayFactor: 0 },
    finishing: { label: 'Finishing & Packing', unit: 'PCS', dailyCapacity: null, sundayFactor: 0 },
  },
  sample: {
    knitting: { label: 'Sample Knitting', primaryUnit: 'KG', dailyKg: 350, secondaryUnit: 'COLOR', dailyColors: 40 },
    dyeing: { label: 'Sample Dyeing', primaryUnit: 'BATCH/COLOR', slotCapacity: 185, ppDevelopmentSlot: 80, smsSlot: 105 },
    printing: { label: 'Sample Printing', dailyStyles: 60, dailyPcs: 800, monthlyPcsMin: 20000, monthlyPcsMax: 30000 },
    making: { label: 'Sample Making', monthlyStyles: 800 },
  },
};

function cleanPlan(input: TaStylePlanDto) {
  const result: Record<string, any> = {};
  for (const field of TA_DATE_FIELDS) {
    const value = input[field as TaDateField];
    if (value) result[field] = new Date(value).toISOString();
  }
  if (input.applicableProcesses) result.applicableProcesses = input.applicableProcesses;
  if (input.fabricRequiredKg !== undefined) result.fabricRequiredKg = input.fabricRequiredKg;
  if (input.outsideProcesses) {
    result.outsideProcesses = input.outsideProcesses;
    const { printing, embroidery } = input.outsideProcesses;
    input.printOutsidePlan = Boolean(printing?.outside);
    input.embroideryOutsidePlan = Boolean(embroidery?.outside);
    input.outsideVendor = [printing?.outside && printing.vendor, embroidery?.outside && embroidery.vendor].filter(Boolean).join(' / ') || undefined;
  }
  result.printOutsidePlan = Boolean(input.printOutsidePlan);
  result.embroideryOutsidePlan = Boolean(input.embroideryOutsidePlan);
  if (input.outsideProcessType) result.outsideProcessType = input.outsideProcessType;
  if (input.outsideVendor?.trim()) result.outsideVendor = input.outsideVendor.trim();
  if (input.outsideDescription?.trim()) result.outsideDescription = input.outsideDescription.trim();
  if (input.remarks?.trim()) result.remarks = input.remarks.trim();
  if (input.actualDates && typeof input.actualDates === 'object') {
    result.actualDates = input.actualDates;
  }
  if (input.activityTracking && typeof input.activityTracking === 'object') {
    result.activityTracking = input.activityTracking;
  }
  const outsideRequired = Boolean(input.printOutsidePlan || input.embroideryOutsidePlan || input.outsideProcessType);
  result.outsidePlan = outsideRequired;
  result.outsideProcess = {
    required: outsideRequired,
    process: input.outsideProcessType || (input.printOutsidePlan && input.embroideryOutsidePlan ? 'BOTH' : input.printOutsidePlan ? 'PRINTING' : input.embroideryOutsidePlan ? 'EMBROIDERY' : ''),
    vendor: input.outsideVendor?.trim() || '',
    description: input.outsideDescription?.trim() || '',
  };
  return result;
}

const PROCESS_FIELDS: Record<string, [string, string]> = {
  yarnDyeing: ['yarnDyeingStart', 'yarnDyeingEnd'], knitting: ['knittingStart', 'knittingEnd'], dyeing: ['dyeingFinishingStart', 'dyeingFinishingEnd'], aop: ['aopStart', 'aopEnd'],
  printing: ['printingStart', 'printingEnd'], embroidery: ['embroideryStart', 'embroideryEnd'], stone: ['stoneStart', 'stoneEnd'], wash: ['garmentWashStart', 'garmentWashEnd'],
};
const STEP_PAIRS = [...Object.values(PROCESS_FIELDS), ['cuttingStart', 'cuttingEnd'], ['sewingStartDate', 'sewingEnd'], ['finishingStart', 'finishingEnd']];

function normalizedPhysicalLineName(line: any) {
  return String(line?.name || line?.code || '').trim().toUpperCase().replace(/\s+/g, '');
}
function physicalLineKey(line: any) {
  return `${String(line?.floor?.section?.factory?.code || '').toUpperCase()}|${String(line?.floor?.code || '').toUpperCase()}|${normalizedPhysicalLineName(line)}`;
}
function activeMachineCount(line: any) {
  return (line?.machinePools || []).filter((x: any) => x.active !== false).reduce((sum: number, x: any) => sum + Number(x.machineCount || 0), 0);
}
export function dedupePhysicalLines(lines: any[]): any[] {
  const map = new Map<string, any>();
  for (const line of lines) {
    const key = physicalLineKey(line);
    const prev = map.get(key);
    if (!prev) { map.set(key, line); continue; }
    const prevMachines = activeMachineCount(prev);
    const nextMachines = activeMachineCount(line);
    const prevDate = new Date(prev?.effectiveFrom || 0).getTime() || 0;
    const nextDate = new Date(line?.effectiveFrom || 0).getTime() || 0;
    if (nextMachines > prevMachines || (nextMachines === prevMachines && nextDate > prevDate)) map.set(key, line);
  }
  return dropReferenceCopies(Array.from(map.values()));
}

function withChoice<T extends { sourceMetadata: any }>(style: T, b?: GenerateOneDto): T {
  if (!b?.applicableProcesses && !b?.fabricRequiredKg) return style; const sm = style.sourceMetadata || {};
  return { ...style, sourceMetadata: { ...sm, planning: { ...sm.planning, ...(b.applicableProcesses ? { applicableProcesses: b.applicableProcesses } : {}), ...(b.fabricRequiredKg ? { fabricRequiredKg: b.fabricRequiredKg } : {}) } } };
}

@Controller('planning')
@UseGuards(JwtAuthGuard)
export class PlanningController {
  constructor(private prisma: PrismaService) {}

  private ensurePlanning(req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((r) => PLANNING_ROLES.includes(r))) throw new ForbiddenException('Central Planning access is required');
  }

  private ensurePlanningView(req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((r) => [...PLANNING_ROLES, 'MANAGEMENT'].includes(r))) throw new ForbiddenException('Planning / management view access is required');
  }

  async capacityPolicies() {
    const latest = await this.prisma.auditLog.findFirst({
      where: { entityType: 'SYSTEM_SETTING', entityId: 'CAPACITY_POLICIES', action: 'CAPACITY_POLICIES_UPDATED' },
      orderBy: { createdAt: 'desc' },
    });
    const stored = (latest?.after as any)?.policies;
    if (!stored) return DEFAULT_CAPACITY_POLICIES;
    // The database does not keep the order of the sections: put them back in the order of the work.
    const names = [...new Set([...Object.keys(DEFAULT_CAPACITY_POLICIES.bulk), ...Object.keys(stored.bulk || {})])];
    return {
      ...DEFAULT_CAPACITY_POLICIES,
      ...stored,
      bulk: Object.fromEntries(names.map((k) => [k, { ...(DEFAULT_CAPACITY_POLICIES.bulk as any)[k], ...stored.bulk?.[k] }])),
      weeklyHoliday: 'SUNDAY',
      holidays: closedDays(stored.holidays),
    };
  }

  /** The settings with a capacity for every section: where Planning wrote none, what the floor made a day in its best month of the last three. */
  async capacityInUse() {
    const p: any = await this.capacityPolicies(), open = Object.keys(NO_OUTPUT_YET).filter((k) => p.bulk[k]?.dailyCapacity == null); if (!open.length) return p;
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), from = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 4, 1));
    const made = await this.prisma.productionEntry.groupBy({ by: ['process', 'entryDate'], where: { process: { in: open.map((k) => NO_OUTPUT_YET[k][0]) }, entryDate: { gte: from } }, _sum: { qty: true } });
    const workdays = (m: string) => [1, 2, 3].reduce((a, slot) => a + daysInSlot(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, slot, 0, p.holidays || []), 0);
    const own = open.map((k) => [k, { ...p.bulk[k], auto: true, dailyCapacity: bestMonth(made.filter((x) => x.process === NO_OUTPUT_YET[k][0]).map((x) => ({ date: x.entryDate.toISOString().slice(0, 10), qty: x._sum.qty || 0 })), today, workdays) ?? NO_OUTPUT_YET[k][1] }]);
    return { ...p, bulk: { ...p.bulk, ...Object.fromEntries(own) } };
  }

  /** Load of every section by job and ten-day slot. `plans` replaces the saved dates of a style, to test dates before they are saved. */
  async capacityLoad(months: string[], plans: Map<string, Record<string, any>> = new Map()) {
    const policies: any = await this.capacityInUse(), holidays: HolidayEntry[] = Array.isArray(policies.holidays) ? policies.holidays : [], sections = Object.keys(policies.bulk || {});
    const factor = (s: string) => Number(policies.bulk[s].sundayFactor ?? (s === 'knitting' ? 0.5 : 0));
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), now = slotOf(today), slots = months.flatMap((m) => [1, 2, 3].map((slot) => ({ key: `${m}-${slot}`, month: m, slot })));
    // Of the running slot only the days from today on are still free.
    const gone = holidays.concat(Array.from({ length: 11 }, (_, i) => addDays(new Date(`${today}T00:00:00Z`), -i - 1).toISOString().slice(0, 10)).filter((d) => slotOf(d) === now).map((date) => ({ date, name: '', factor: 0 }) as HolidayEntry));
    const capacity = Object.fromEntries(sections.map((s) => [s, slots.map((x) => { const days = daysInSlot(Number(x.month.slice(0, 4)), Number(x.month.slice(5)) - 1, x.slot, factor(s), x.key === now ? gone : holidays); return { slot: x.key, days, capacity: Math.round(Number(policies.bulk[s].dailyCapacity || 0) * days) }; })]));
    const [every, off] = await Promise.all([this.prisma.style.findMany({ select: { id: true, quantity: true, printEmbType: true, itemDescription: true, planningItemDesc: true, sourceMetadata: true, order: { select: { jobNo: true, buyer: { select: { name: true } } } }, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }), cancelledStyles(this.prisma)]), styles = every.filter((s) => !off.has(s.id));
    const work = await openWork(this.prisma, styles.map((s) => ({ id: s.id, quantity: s.quantity, jobNo: s.order.jobNo }))), wanted = new Set([BEHIND, ...slots.map((s) => s.key)]), rows: Array<Load & { slot: string; part: number }> = [], undated: Record<string, number> = {};
    for (const style of styles) {
      const sm = (style.sourceMetadata || {}) as any, planning = plans.get(style.id) || sm.planning || {};
      const res = loadsOf({ id: style.id, quantity: style.quantity, fabricKg: styleFacts(style).fabricKg, needs: needsOf(style), planning, gantt: plans.has(style.id) && sm.ganttPlan?.status !== 'APPROVED' ? null : sm.ganttPlan, work: work.get(style.id) }, sections);
      if ((dateOnly(firstCcd(style)) || today) >= today) for (const s of res.undated) // of a job whose ship date has passed the missing dates no longer matter
        undated[s] = (undated[s] || 0) + 1;
      for (const l of res.loads) for (const [slot, part] of spread(l, factor(l.section), holidays, today)) if (wanted.has(slot)) rows.push({ ...l, slot, part: Math.round(part * 100) / 100 });
    }
    return { policies, holidays, sections: sections.map((s) => ({ section: s, label: policies.bulk[s].label || s, unit: policies.bulk[s].unit || 'PCS', daily: Number(policies.bulk[s].dailyCapacity || 0), auto: !!policies.bulk[s].auto, sundayFactor: factor(s), undated: undated[s] || 0, slots: capacity[s] })), slots, rows };
  }

  /** One month of the capacity plan, for the dashboards. */
  private async heatmap(month?: string) {
    const key = /^\d{4}-(0[1-9]|1[0-2])$/.test(month || '') ? month! : new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7), { policies, holidays, sections, rows } = await this.capacityLoad([key]);
    const green = Number(policies.thresholds?.greenMax ?? 85), amber = Number(policies.thresholds?.amberMax ?? 100), pct = (a: number, b: number) => (b > 0 ? Number(((a / b) * 100).toFixed(1)) : 0);
    return {
      month: key, weeklyHoliday: 'SUNDAY', holidays, thresholds: policies.thresholds, sampleRows: [], samplePolicies: policies.sample, bulkPolicies: policies.bulk,
      rows: sections.map((s) => {
        const own = rows.filter((l) => l.section === s.section && !l.out), slots = s.slots.map((c, i) => { const list = own.filter((l) => l.slot === c.slot), demand = Number(list.reduce((a, l) => a + l.part, 0).toFixed(2)), loadPct = pct(demand, c.capacity); return { slot: i + 1, effectiveDays: c.days, demand, capacity: c.capacity, jobs: new Set(list.map((l) => l.styleId)).size, loadPct, status: loadPct <= green ? 'GOOD' : loadPct <= amber ? 'ATTENTION' : 'OVERLOAD' }; });
        const monthDemand = slots.reduce((a, c) => a + c.demand, 0), monthCapacity = slots.reduce((a, c) => a + c.capacity, 0);
        return { section: s.section, label: s.label, unit: s.unit, sundayFactor: s.sundayFactor, slots, monthDemand, monthCapacity, monthLoadPct: pct(monthDemand, monthCapacity) };
      }),
    };
  }

  /** The slots this job uses that are too full with it. Other jobs' crowded slots do not hold it up. */
  private async crowded(styleIds: string[], plans?: Map<string, Record<string, any>>) {
    const ids = new Set(styleIds), saved = await this.prisma.style.findMany({ where: { id: { in: styleIds } }, select: { id: true, sourceMetadata: true } });
    const months = [...new Set(saved.flatMap((s) => { const m = (s.sourceMetadata || {}) as any, p = plans?.get(s.id) || m.planning || {}, days = [...TA_DATE_FIELDS.map((f) => p[f]), m.ganttPlan?.startDate, m.ganttPlan?.finishDate].flatMap((v) => dateOnly(v) || []).sort(), out: string[] = []; for (let d = days[0]?.slice(0, 7); d && d <= days.at(-1)!.slice(0, 7) && out.length < 24; d = monthKey(new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5)), 1)))) out.push(d); return out; }))];
    if (!months.length) return { maxLoadPct: 0, slots: [] };
    const { policies, sections, rows } = await this.capacityLoad(months, plans), limit = Number(policies.thresholds?.amberMax ?? 100);
    const now = slotOf(new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10)), used = new Set(rows.filter((l) => !l.out && ids.has(l.styleId) && l.slot >= now).map((l) => `${l.section}|${l.slot}`)), sum = new Map<string, number>();
    for (const l of rows) { const k = `${l.section}|${l.slot}`; if (!l.out && used.has(k)) sum.set(k, (sum.get(k) || 0) + l.part); }
    const all = sections.flatMap((s) => s.slots.flatMap((c) => { const demand = sum.get(`${s.section}|${c.slot}`); return demand === undefined ? [] : [{ section: s.label, slot: c.slot, demand: Math.round(demand), capacity: c.capacity, loadPct: c.capacity > 0 ? Number(((demand / c.capacity) * 100).toFixed(1)) : 999 }]; }));
    return { maxLoadPct: Math.max(0, ...all.map((s) => s.loadPct)), slots: all.filter((s) => s.loadPct > limit) };
  }

  async autoLoadGanttForOrder(orderId: string, user: any) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { buyer: true, styles: { include: { purchaseOrders: true } } } });
    if (!order) return;
    const holidays = ((await this.capacityPolicies()) as any).holidays as HolidayEntry[];
    // New plans go to physical lines only, never to the T&A workbook's reference names.
    const lineRows = dedupePhysicalLines(await this.prisma.line.findMany({
      where: { active: true, floor: { active: true, section: { active: true, code: { startsWith: 'SEW', not: T_AND_A_SECTION }, factory: { active: true } } } },
      include: { machinePools: true, floor: { include: { section: { include: { factory: true } } } } },
    }));
    const lineNumber = (v: string) => Number(String(v || '').match(/(\d+)/)?.[1] || 999);
    lineRows.sort((a: any, b: any) => {
      const af = a.floor.section.factory.code; const bf = b.floor.section.factory.code;
      if (af !== bf) return af.localeCompare(bf);
      return lineNumber(a.code || a.name) - lineNumber(b.code || b.name);
    });
    if (!lineRows.length) return;

    const existingStyles = await this.prisma.style.findMany({ where: { sourceMetadata: { not: Prisma.DbNull } }, select: { sourceMetadata: true } });
    const availability = new Map<string, Date>();
    for (const line of lineRows) availability.set(line.id, new Date('2000-01-01T00:00:00.000Z'));
    for (const s of existingStyles) {
      const g = ((s.sourceMetadata || {}) as any).ganttPlan;
      if (!g?.finishDate) continue;
      let lineId = g.lineId as string | undefined;
      if (!lineId || !availability.has(lineId)) {
        const key = `${String(g.factoryCode || 'NFL').toUpperCase()}|${String(g.lineCode || '').trim().toUpperCase()}`;
        lineId = lineRows.find((line: any) => `${line.floor.section.factory.code}|${normalizedPhysicalLineName(line)}` === key)?.id;
      }
      if (!lineId || !availability.has(lineId)) continue;
      const end = new Date(g.finishDate);
      const current = availability.get(lineId);
      if (!current || end > current) availability.set(lineId, end);
    }

    const limits = await this.floorLimits(), busy = await this.floorPlans(), places = await sewingPlaces(this.prisma);
    for (const style of order.styles) {
      const sm = (style.sourceMetadata || {}) as any;
      const p = sm.planning || {};
      if (p.taStatus !== 'APPROVED' || sm.ganttPlan?.lineCode) continue;
      const preferred = p.sewingStartDate ? new Date(p.sewingStartDate) : addDays(firstCcd(style) || new Date(), -16);
      const sorted = lineRows.map((line: any) => ({ line, free: availability.get(line.id)! })).sort((a: any, b: any) => a.free.getTime() - b.free.getTime());
      const ie = sm.ieBulletin || {};
      const baseDailyTarget = Math.max(500, Number(ie.dailyTarget || sm.sectionData?.sewing?.target || 1400));
      const workingHours = 8;
      const effectiveDailyTarget = Math.round(baseDailyTarget * workingHours / 8);
      const days = Math.max(1, Math.ceil(Number(style.quantity || 0) / effectiveDailyTarget));
      // A floor that already runs its highest number of machines gives no line; with no line left the job stays under "No line yet".
      const spots = [...sorted.filter((x: any) => x.free < preferred), ...sorted.filter((x: any) => x.free >= preferred)].map((x: any) => {
        const start = openDay(x.free >= preferred ? addDays(x.free, 1) : preferred, holidays), finish = addWorkingDays(start, days, holidays);
        return { ...x, start, finish, jobs: floorJobs(style.id, { factoryCode: x.line.floor.section.factory.code, lineCode: x.line.name || x.line.code, startDate: iso(start), finishDate: iso(finish) }, machinesOfPlan(sm), places.find) };
      });
      const choice = spots.find((x: any) => !floorOver(busy, [...busy, ...x.jobs], new Set([style.id]), limits, factoryToday())); if (!choice) continue;
      busy.push(...choice.jobs);
      const { start, finish } = choice;
      const ccd = firstCcd(style);
      const bufferDays = ccd ? Math.floor((ccd.getTime() - finish.getTime()) / 86400000) : null;
      const line: any = choice.line;
      const next = {
        ...(sm.ganttPlan || {}), status: 'DRAFT',
        factoryCode: line.floor.section.factory.code, factoryName: line.floor.section.factory.name,
        floorCode: line.floor.code, floorName: line.floor.name, lineId: line.id, lineCode: line.name || line.code,
        startDate: iso(start), finishDate: iso(finish), workingHours, baseDailyTarget, dailyTarget: effectiveDailyTarget,
        bufferDays, risk: bufferDays === null ? 'UNKNOWN' : bufferDays < 0 ? 'CRITICAL' : bufferDays <= 2 ? 'RISK' : 'ON_TRACK',
        version: Number(sm.ganttPlan?.version || 0) + 1, generatedAt: new Date().toISOString(), generatedByUserId: user.id, generatedByName: user.name,
      };
      await this.prisma.style.update({ where: { id: style.id }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: next }) } });
      availability.set(line.id, finish);
    }
  }

  @Get('ta/workqueue')
  async workqueue(@Req() req: any) {
    this.ensurePlanning(req);
    // List view only: job, buyer, styles, first dates and T&A status. The full plan is loaded per job from ta/orders/:orderId.
    const rows = await this.prisma.$queryRaw<Array<any>>`
      SELECT o.id AS "orderId", o."jobNo", b.name AS buyer, b.code AS "buyerCode", s.id, s."styleNo", s."itemDescription", s.quantity,
        s."sourceMetadata"->'planning'->>'taStatus' AS "taStatus", COALESCE((s."sourceMetadata"->'planning'->>'taVersion')::int, 1) AS "taVersion",
        (SELECT min(COALESCE(p.ccd, p."shipmentDate")) FROM "PurchaseOrder" p WHERE p."styleId" = s.id) AS ccd
      FROM "Order" o JOIN "Buyer" b ON b.id = o."buyerId" JOIN "Style" s ON s."orderId" = o.id
      ORDER BY o."createdAt" DESC, o."jobNo" DESC, s."styleNo"`;
    const orders = new Map<string, any>();
    for (const r of rows) {
      let item = orders.get(r.orderId);
      if (!item) orders.set(r.orderId, (item = { orderId: r.orderId, order: { id: r.orderId, jobNo: r.jobNo, buyer: { name: r.buyer, code: r.buyerCode }, styles: [] } }));
      item.order.styles.push({ id: r.id, styleNo: r.styleNo, itemDescription: r.itemDescription, quantity: r.quantity, purchaseOrders: r.ccd ? [{ ccd: r.ccd }] : [], sourceMetadata: { planning: { taStatus: r.taStatus, taVersion: r.taVersion } } });
    }
    return [...orders.values()].map((item) => {
      const st = item.order.styles.map((x: any) => x.sourceMetadata.planning.taStatus);
      return { ...item, taStatus: st.every((x: string) => x === 'APPROVED') ? 'APPROVED' : st.some(Boolean) ? 'DRAFT' : 'PENDING' };
    });
  }

  @Get('ta/orders/:orderId')
  async getTa(@Param('orderId') orderId: string, @Req() _req: any) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { buyer: true, styles: { include: { purchaseOrders: true, breakdowns: true } } } });
    if (!order) throw new BadRequestException('Order not found');
    const facts = await loadActuals(this.prisma, order.styles.map((s) => s.id));
    const signed = new Map((await this.prisma.merchStep.findMany({ where: { step: 'TNA', style: { orderId } } })).map((s) => [s.styleId, Boolean((s.data as any)?.signedCopy)]));
    return {
      ...order,
      styles: order.styles.map((style) => {
        const sm = withProcesses((style.sourceMetadata || {}) as any, style.printEmbType);
        const { actuals, shares } = facts.get(style.id)!, cp = computeCriticalPathAndRisk({ ...style, sourceMetadata: sm }, undefined, actuals, shares);
        return { ...style, needs: needsOf(style), actuals, signedCopy: signed.get(style.id) || Boolean(sm.planning?.signedCopyAt), planning: sm.planning || {}, ganttPlan: sm.ganttPlan || null, criticalPathSummary: cp };
      }),
    };
  }

  /** Makes the T&A of many jobs at once: those the planner sees on the screen, or every open job. Only jobs without dates that can still ship; a T&A with dates stays as it is. */
  @Post('ta/generate-pending')
  async generatePending(@Body() b: GenerateDto, @Req() req: any) {
    this.ensurePlanning(req); await readLead(this.prisma);
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), holidays = ((await this.capacityPolicies()) as any).holidays as HolidayEntry[], off = await cancelledStyles(this.prisma), a = actorOf(req);
    const styles = await this.prisma.style.findMany({ where: b?.styleIds ? { id: { in: b.styleIds } } : {}, include: TA_INCLUDE });
    const sent = new Set((await this.prisma.productionEntry.findMany({ where: { process: { in: ['CUT', 'SEW', 'SHIP'] }, ...(b?.styleIds ? { styleId: { in: b.styleIds } } : {}) }, distinct: ['styleId'], select: { styleId: true } })).map((x) => x.styleId));
    let made = 0, noDate = 0, short = 0;
    for (const style of styles) {
      const p = ((style.sourceMetadata || {}) as any).planning || {}, ccd = dateOnly(firstCcd(style));
      if (p.taStatus === 'APPROVED' || p.cuttingStart || off.has(style.id) || sent.has(style.id)) continue;
      if (!ccd) { noDate += 1; continue; }
      if (ccd <= today) continue;
      await this.prisma.$transaction((tx) => this.keepDraft(tx, style, a, holidays)).then((x) => { made += 1; if (x.taGeneration?.remainingGapDays) short += 1; });
    }
    if (made) await this.prisma.auditLog.create({ data: { userId: a.id, action: 'TA_BULK_AUTO_GENERATED', entityType: 'PLANNING', entityId: 'T&A', after: toPrismaJson({ made, noDate, short }) } });
    return { ok: true, made, noDate, short };
  }

  /** One style: the counted dates in the T&A, in the order workflow, and the task to check them. */
  private async keepDraft(tx: Prisma.TransactionClient, style: Prisma.StyleGetPayload<{ include: typeof TA_INCLUDE }>, a: ReturnType<typeof actorOf>, holidays: HolidayEntry[], again = false) {
    const { planning } = draftPlan(style, undefined, a, holidays, again), sm = (style.sourceMetadata || {}) as any, om = (style.order.sourceMetadata || {}) as any, now = new Date().toISOString();
    await tx.style.update({ where: { id: style.id }, data: { sourceMetadata: toPrismaJson({ ...sm, planning }) } });
    await tx.order.update({ where: { id: style.orderId }, data: { sourceMetadata: toPrismaJson({ ...om, taPlan: { ...om.taPlan, status: 'DRAFT', autoSuggested: true, templateGeneratedAt: om.taPlan?.templateGeneratedAt || now, updatedAt: now, updatedByUserId: a.id, updatedByName: a.name } }) } });
    await syncTnaStep(tx, a, style.id, planning, false);
    const open = await tx.task.findFirst({ where: { orderId: style.orderId, module: 'T&A', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } } });
    if (!open) await tx.task.create({ data: { title: `Review / approve T&A for ${style.order.jobNo}`, module: 'T&A', entityType: 'ORDER', entityId: style.orderId, orderId: style.orderId, ownerRoleCode: 'PLANNING', priority: 'HIGH' } });
    await tx.auditLog.create({ data: { userId: a.id, action: 'TA_TEMPLATE_GENERATED', entityType: 'STYLE', entityId: style.id, after: toPrismaJson(rowsFromPlan(planning)) } });
    return planning as any;
  }

  /** Dates of one job, made or made again from the ship date. */
  @Post('ta/orders/:orderId/generate')
  async generateTa(@Param('orderId') orderId: string, @Body() b: GenerateOneDto, @Req() req: any) {
    this.ensurePlanning(req); await readLead(this.prisma);
    const styles = await this.prisma.style.findMany({ where: { orderId, ...(b?.styleId ? { id: b.styleId } : {}) }, include: TA_INCLUDE }); if (!styles.length) throw new BadRequestException('Order not found');
    const holidays = ((await this.capacityPolicies()) as any).holidays as HolidayEntry[], open = styles.filter((s) => ((s.sourceMetadata || {}) as any).planning?.taStatus !== 'APPROVED');
    await this.prisma.$transaction(async (tx) => { for (const s of open) await this.keepDraft(tx, withChoice(s, b), actorOf(req), holidays, true); });
    return { ok: true, status: 'DRAFT', made: open.length };
  }

  /** Days of every section behind the automatic T&A, with how many jobs of 2026 stand behind each. */
  @Get('ta/lead-times')
  async leadTimes(@Req() req: any) {
    const row = await readLead(this.prisma);
    return { can: (req.user.roles || []).some((r: string) => PLANNING_ROLES.includes(r)), rows: LEAD_ROWS.map(({ key, group, label, basis, wait, jobs }) => ({ key, group, label, basis, wait: !!wait, jobs: jobs || null })), table: leadTable(), first: DEFAULT_LEAD, changed: row ? { by: row.updatedByName, at: row.updatedAt } : null };
  }

  @Put('ta/lead-times')
  async saveLeadTimes(@Body() b: LeadDto, @Req() req: any) {
    this.ensurePlanning(req);
    const next = cleanLead(b.table), problem = leadProblem(next); if (problem) throw new BadRequestException(problem);
    await this.prisma.$transaction(async (tx) => {
      const was = await tx.factorySetting.findUnique({ where: { key: LEAD_KEY } }), value = toPrismaJson(next)!;
      await tx.factorySetting.upsert({ where: { key: LEAD_KEY }, update: { value, updatedByName: req.user.name || null }, create: { key: LEAD_KEY, value, updatedByName: req.user.name || null } });
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'TA_LEAD_TIMES_CHANGED', entityType: 'PLANNING', entityId: 'T&A', before: toPrismaJson(was?.value ?? null), after: value } });
    });
    return this.leadTimes(req);
  }

  @Get('capacity/policies')
  async getCapacityPolicies(@Req() req: any) { this.ensurePlanningView(req); return this.capacityInUse(); }

  @Put('capacity/policies')
  async updateCapacityPolicies(@Body() body: any, @Req() req: any) {
    this.ensurePlanning(req);
    if (!body || typeof body !== 'object') throw new BadRequestException('Capacity policy object is required');
    const current = await this.capacityPolicies();
    const next = {
      ...current,
      ...body,
      weeklyHoliday: 'SUNDAY',
      floorDays: (current as any).floorDays, floorMachines: (current as any).floorMachines, // written on the Line Plan
      holidays: Array.isArray(body.holidays) ? body.holidays : (current as any).holidays,
      thresholds: { ...(current as any).thresholds, ...(body.thresholds || {}) },
      bulk: { ...(current as any).bulk, ...Object.fromEntries(Object.entries<any>(body.bulk || {}).map(([k, { auto, ...b }]) => [k, auto ? { ...b, dailyCapacity: null } : b])) }, // a figure taken from the floor stays open, so it follows the floor
      sample: { ...(current as any).sample, ...(body.sample || {}) },
    };
    await this.prisma.auditLog.create({ data: { userId: req.user.id, action: 'CAPACITY_POLICIES_UPDATED', entityType: 'SYSTEM_SETTING', entityId: 'CAPACITY_POLICIES', before: toPrismaJson({ policies: current }), after: toPrismaJson({ policies: next }) } });
    return next;
  }

  /** A job moved from the Capacity page, in the sections that Central Planning plans (not knitting and dyeing, those have their section planner): writes the T&A, the line plan of sewing, or the request for outside work. A date after the ship date is refused: the buyer's date is not Planning's to move. */
  @Post('capacity/move')
  async capacityMove(@Body() dto: MoveDto, @Req() req: any) {
    this.ensurePlanning(req);
    if (!CENTRAL_DESK[dto.section]) throw new BadRequestException('Knitting and dyeing are planned by the section planner');
    const reason = dto.reason.trim(), day = (v?: string) => (v ? String(v).slice(0, 10) : ''), start = day(dto.start), end = day(dto.end), today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), nowIso = new Date().toISOString();
    if (!reason) throw new BadRequestException('Write the reason');
    if (!!start !== !!end) throw new BadRequestException('Give the start and the finish');
    if (start && end < start) throw new BadRequestException('The finish is before the start');
    if (!start && !dto.outside) throw new BadRequestException('Nothing is changed');
    const holidays = await this.holidays();
    if ((await cancelledStyles(this.prisma)).has(dto.styleId)) throw new BadRequestException('This order is cancelled');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`CapacityMove ${dto.styleId}`}))`;
      const read = () => tx.style.findUnique({ where: { id: dto.styleId }, include: { order: { include: { buyer: true } }, purchaseOrders: true } }), style = await read(); if (!style) throw new BadRequestException('Job not found');
      const ccd = dateOnly(firstCcd(style)), late = [end, day(dto.outside?.to)].find((d) => d && ccd && d > ccd), sm0 = (style.sourceMetadata || {}) as any, [a, b] = FIELDS[dto.section], gantt = dto.section === 'sewing' && !!sm0.ganttPlan?.lineCode;
      const was = { start: dateOnly((gantt && sm0.ganttPlan.startDate) || sm0.planning?.[a]) || '', end: dateOnly((gantt && sm0.ganttPlan.finishDate) || sm0.planning?.[b]) || '' };
      if (late) throw new BadRequestException(`${late} is after the ship date ${ccd}. The merchandiser must first agree a new ship date`);
      if (end && end < today) throw new BadRequestException('The finish has already passed');
      if (start && start < today && start !== was.start) throw new BadRequestException('The new start has already passed');
      if (gantt && start) await this.applyGantt(tx, dto.styleId, { startDate: start, finishDate: end, remark: reason, onOverlap: dto.onOverlap }, req.user, holidays);
      const now = await read(), sm = (now!.sourceMetadata || {}) as any, before = sm.planning || {}, approved = before.taStatus === 'APPROVED', changed = start ? [...(dateOnly(before[a]) !== start ? [a] : []), ...(dateOnly(before[b]) !== end ? [b] : [])] : [];
      const next: Record<string, any> = { ...before, taReviewedAt: nowIso, taLastUpdatedAt: nowIso, taLastUpdatedByUserId: req.user.id, taLastUpdatedByName: req.user.name };
      if (changed.length) {
        const version = Number(before.taVersion || 1) + (approved ? 1 : 0);
        Object.assign(next, { [a]: new Date(start).toISOString(), [b]: new Date(end).toISOString(), taVersion: version, baselinePlan: before.baselinePlan || (approved ? Object.fromEntries(TA_DATE_FIELDS.flatMap((f) => (before[f] ? [[f, before[f]]] : []))) : null) });
        if (approved) next.replanHistory = [{ version, previousVersion: version - 1, reason, changedFields: changed, replannedAt: nowIso, replannedByUserId: req.user.id, replannedByName: req.user.name }, ...(Array.isArray(before.replanHistory) ? before.replanHistory : [])];
      }
      if (dto.outside) {
        const o = dto.outside, all = style.quantity;
        if (o.qty > all) throw new BadRequestException(`The job has only ${all.toLocaleString('en-US')} pcs`);
        if (o.qty > 0 && (!o.from || !o.to || day(o.to) < day(o.from))) throw new BadRequestException('Give the day it goes out and the day it is back');
        const mine: Outside = o.qty > 0 ? { outside: o.qty >= all, qty: o.qty, vendor: o.vendor?.trim() || '', from: day(o.from), to: day(o.to), by: req.user.name || null, on: today, reason } : {};
        const outside: Record<string, Outside> = { ...before.outsideProcesses, [dto.section]: mine };
        Object.assign(next, { outsideProcesses: outside, printOutsidePlan: !!outside.printing?.outside, embroideryOutsidePlan: !!outside.embroidery?.outside });
        const title = `Work order for outside ${dto.section}`, open = { entityId: style.id, title: { startsWith: `${title}:` }, status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] as any } };
        await tx.task.updateMany({ where: open, data: { status: 'CANCELLED' } });
        if (o.qty > 0) { const role = CENTRAL_DESK[dto.section]; await tx.task.create({ data: { title: `${title}: ${style.order.jobNo} / ${style.styleNo}, ${Math.round(o.qty).toLocaleString('en-US')} pcs${mine.vendor ? `, ${mine.vendor}` : ''}`, module: 'PLANNING', entityType: 'STYLE', entityId: style.id, orderId: style.orderId, ownerRoleCode: role, ownerUserId: role === 'MERCH_BULK' ? style.order.merchandiserId || null : null, dueAt: new Date(mine.from!) } }); }
      }
      await tx.style.update({ where: { id: style.id }, data: { sourceMetadata: toPrismaJson({ ...sm, planning: next }) } });
      if (changed.length) { await syncTnaStep(tx, actorOf(req), style.id, next, approved); if (approved) await createSectionTasks(tx, style.order, style, next); }
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CAPACITY_MOVED', entityType: 'STYLE', entityId: style.id, before: toPrismaJson(before), after: toPrismaJson({ ...next, move: { section: dto.section, reason, from: was, start, end, outside: dto.outside || null } }) } });
      return { ok: true };
    }, { timeout: 30_000 });
  }

  @Get('capacity/heatmap')
  async capacityHeatmap(@Query('month') month: string | undefined, @Req() req: any) { this.ensurePlanningView(req); return this.heatmap(month); }

  @Get('ta/orders/:orderId/capacity-check')
  async capacityCheck(@Param('orderId') orderId: string, @Req() req: any) {
    this.ensurePlanning(req);
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { styles: true } });
    if (!order) throw new BadRequestException('Order not found');
    const res = await this.crowded(order.styles.map((s) => s.id));
    return { orderId, ok: !res.slots.length, ...res };
  }

  @Put('ta/orders/:orderId')
  async saveTa(@Param('orderId') orderId: string, @Body() dto: SaveTaPlanDto, @Req() req: any) {
    this.ensurePlanning(req);
    if (!dto.styles.length) throw new BadRequestException('At least one style plan is required');
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, include: { buyer: true, styles: { include: { purchaseOrders: true } } } });
    if (!order) throw new BadRequestException('Order not found');
    const styleMap = new Map(order.styles.map((s) => [s.id, s]));
    if (dto.styles.some((s) => !styleMap.has(s.styleId))) throw new BadRequestException('One or more styles do not belong to this Job');
    if (dto.approve) {
      for (const item of dto.styles) {
        if (!item.fileHandoverDate || !item.trimsInhouseDate || !item.sewingStartDate) {
          const style: any = styleMap.get(item.styleId);
          throw new BadRequestException(`${style?.styleNo || 'Style'}: File Handover, Trims In-house and Sewing Start dates are required before approval`);
        }
      }
      const unsigned = await this.prisma.merchStep.findMany({ where: { step: 'TNA', styleId: { in: dto.styles.map((s) => s.styleId) } } }), signed = new Set(unsigned.filter((s) => (s.data as any)?.signedCopy).map((s) => s.styleId));
      const missing = dto.styles.find((s) => { const p = ((styleMap.get(s.styleId)!.sourceMetadata || {}) as any).planning; return !dto.signedCopy && !signed.has(s.styleId) && !p?.signedCopyAt && p?.taStatus !== 'APPROVED'; });
      if (missing) throw new BadRequestException(`${styleMap.get(missing.styleId)!.styleNo}: the signed paper T&A must be received before approval`);
      // The dates on the screen are tested, not the ones saved before.
      const { slots } = await this.crowded(order.styles.map((s) => s.id), new Map(dto.styles.map((s) => [s.styleId, { ...((styleMap.get(s.styleId)!.sourceMetadata || {}) as any).planning, ...cleanPlan(s) }])));
      if (slots.length && !dto.capacityOverride) throw new ConflictException({ code: 'CAPACITY', message: 'These sections are over capacity', slots });
      if (slots.length && !dto.remarks?.trim()) throw new BadRequestException('Write why the capacity limit is passed');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    let status: 'APPROVED' | 'DRAFT' = 'APPROVED';
    let createdTasksCount = 0;

    await this.prisma.$transaction(async (tx) => {
      for (const input of dto.styles) {
        const current = await tx.style.findUnique({ where: { id: input.styleId } });
        if (!current) continue;
        const sm = (current.sourceMetadata || {}) as Record<string, any>;
        const before = sm.planning || {};
        const clean = cleanPlan(input);

        // Gap 3: Re-plan record & version check when modifying planned dates on an already APPROVED T&A
        const wasApproved = before.taStatus === 'APPROVED';
        const changedFields: string[] = [];
        if (wasApproved) {
          for (const field of TA_DATE_FIELDS) {
            const oldDate = dateOnly(before[field]);
            const newDate = dateOnly(clean[field] ?? before[field]);
            if (oldDate && newDate && oldDate !== newDate) {
              changedFields.push(field);
            }
          }
        }
        const effectiveReplanReason = (input.replanReason || dto.replanReason || '').trim();
        if (wasApproved && changedFields.length > 0 && !effectiveReplanReason) {
          throw new BadRequestException(`Style ${current.styleNo}: Re-plan reason is required when changing planned dates (${changedFields.join(', ')}) on an approved T&A.`);
        }

        // Actual dates, notes and vendors can be saved on an approved T&A. Only a changed planned date needs approval again.
        const styleStatus = dto.approve || (wasApproved && !changedFields.length) ? 'APPROVED' : 'DRAFT';
        if (styleStatus === 'DRAFT') status = 'DRAFT';
        const prevVersion = Number(before.taVersion || 1);
        const nextVersion = wasApproved && changedFields.length > 0 ? prevVersion + 1 : prevVersion;
        const baselinePlan = before.baselinePlan || (dto.approve || wasApproved ? TA_DATE_FIELDS.reduce((acc, f) => {
          if (before[f] || clean[f]) acc[f] = before[f] || clean[f];
          return acc;
        }, {} as Record<string, any>) : null);

        const replanHistory = Array.isArray(before.replanHistory) ? [...before.replanHistory] : [];
        if (wasApproved && changedFields.length > 0) {
          replanHistory.unshift({
            version: nextVersion,
            previousVersion: prevVersion,
            reason: effectiveReplanReason,
            changedFields,
            replannedAt: nowIso,
            replannedByUserId: req.user.id,
            replannedByName: req.user.name,
          });
        }

        const nextPlanning: Record<string, any> = {
          ...before,
          ...clean,
          taStatus: styleStatus,
          taVersion: nextVersion,
          baselinePlan,
          replanHistory,
          taPlanDate: before.taPlanDate || nowIso,
          taReviewedAt: nowIso,
          taLastUpdatedAt: nowIso,
          taLastUpdatedByUserId: req.user.id,
          taLastUpdatedByName: req.user.name,
          ...(dto.approve && !before.signedCopyAt && dto.signedCopy ? { signedCopyAt: nowIso, signedCopyByName: req.user.name } : {}),
          ...(dto.approve ? { taApprovedAt: nowIso, taApprovedByUserId: req.user.id, taApprovedByName: req.user.name, capacityOverride: Boolean(dto.capacityOverride) } : {}),
        };
        // A process that was switched off has no dates; a finish never lies before its start.
        for (const [key, fields] of Object.entries(PROCESS_FIELDS)) if (nextPlanning.applicableProcesses?.[key] === false) for (const f of fields) delete nextPlanning[f];
        for (const [a, b] of STEP_PAIRS) if (nextPlanning[a] && nextPlanning[b] && dateOnly(nextPlanning[b])! < dateOnly(nextPlanning[a])!) throw new BadRequestException(`${b.replace(/(Finishing)?End$/, '').replace(/^./, (c) => c.toUpperCase())}: the finish is before the start`);
        await tx.style.update({ where: { id: input.styleId }, data: { sourceMetadata: toPrismaJson({ ...sm, planning: nextPlanning }) } });
        if (dto.approve && dto.signedCopy) {
          const step = await tx.merchStep.findUnique({ where: { styleId_step: { styleId: input.styleId, step: 'TNA' } } }), data = stepDataOf(step ? [step] : [], 'TNA') as any;
          if (step && !data.signedCopy) await tx.merchStep.update({ where: { id: step.id }, data: { data: toJson({ ...data, signedCopy: { receivedById: req.user.id, receivedBy: req.user.name || null, receivedAt: nowIso, note: null } }) } });
        }
        await syncTnaStep(tx, actorOf(req), input.styleId, nextPlanning, styleStatus === 'APPROVED');
        await tx.auditLog.create({
          data: {
            userId: req.user.id,
            action: wasApproved && changedFields.length > 0 ? 'TA_PLAN_REPLANNED' : dto.approve ? 'TA_PLAN_APPROVED' : 'TA_PLAN_DRAFT_SAVED',
            entityType: 'STYLE',
            entityId: input.styleId,
            before: toPrismaJson(before),
            after: toPrismaJson(nextPlanning),
          },
        });

        // Gap 10: Auto-create section tasks on T&A approval
        if (dto.approve) {
          createdTasksCount += await createSectionTasks(tx, order, current, nextPlanning);
        }
      }
      const orderMeta = (order.sourceMetadata || {}) as Record<string, any>;
      await tx.order.update({ where: { id: orderId }, data: { sourceMetadata: toPrismaJson({ ...orderMeta, taPlan: { ...(orderMeta.taPlan || {}), status, remarks: dto.remarks?.trim() || '', updatedAt: nowIso, updatedByUserId: req.user.id, updatedByName: req.user.name, ...(dto.approve ? { approvedAt: nowIso, approvedByUserId: req.user.id, approvedByName: req.user.name, capacityOverride: Boolean(dto.capacityOverride) } : {}) } }) } });
      if (dto.approve) await tx.task.updateMany({ where: { orderId, module: 'T&A', status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } }, data: { status: 'COMPLETED', completedAt: now, blockedReason: null } });
    });
    if (dto.approve) await this.autoLoadGanttForOrder(orderId, req.user);
    return {
      ok: true,
      status,
      sectionTasksCreated: createdTasksCount,
      merchandisingDatesReleased: Boolean(dto.approve),
      ganttDraftAutoLoaded: Boolean(dto.approve),
      message: dto.approve
        ? `T&A approved and released. ${createdTasksCount} downstream section tasks created and sewing line plan draft auto-loaded.`
        : status === 'APPROVED' ? 'T&A saved.' : 'T&A draft saved. Merchandising will not see draft dates until approval.',
    };
  }

  @Get('control-tower')
  async controlTower(@Req() req: any) {
    this.ensurePlanningView(req);
    const orders = await this.prisma.order.findMany({
      include: { buyer: true, styles: { include: { purchaseOrders: true } } },
      orderBy: { createdAt: 'desc' },
    });
    const facts = await loadActuals(this.prisma);
    const riskList = orders.flatMap((order) =>
      order.styles.map((style) => {
        const sm = withProcesses((style.sourceMetadata || {}) as any, style.printEmbType);
        const cp = computeCriticalPathAndRisk({ ...style, sourceMetadata: sm }, undefined, facts.get(style.id)?.actuals, facts.get(style.id)?.shares);
        const p = sm.planning || {};
        return {
          orderId: order.id,
          styleId: style.id,
          jobNo: order.jobNo,
          styleNo: style.styleNo,
          buyer: order.buyer?.name || 'Buyer',
          quantity: style.quantity,
          orderQty: style.quantity,
          ccd: cp.ccdDate,
          plannedExFactoryDate: dateOnly(p.exFactoryDate),
          bottleneckActivity: cp.failedActivities[0]?.label || cp.delayedActivities[0]?.label || '',
          taStatus: p.taStatus || 'DRAFT',
          taVersion: Number(p.taVersion || 1),
          ccdDate: cp.ccdDate,
          projectedExFactoryDate: cp.projectedExFactoryDate,
          projectedShipmentDate: cp.projectedShipmentDate,
          ccdSlipDays: cp.ccdSlipDays,
          riskLevel: cp.riskLevel,
          delayedCount: cp.delayedActivities.length,
          failedCount: cp.failedActivities.length,
          criticalActivities: cp.criticalPath.map((c) => c.label),
          topDelayReason: cp.delayedActivities.find((d) => d.delayReason)?.delayReason || '',
        };
      }),
    );
    return { riskList: riskList.filter((r) => r.riskLevel !== 'ON_TRACK'), onTrack: riskList.filter((r) => r.riskLevel === 'ON_TRACK').length, ...(await planningFollowUp(this.prisma)) };
  }

  @Get('gantt')
  async gantt(@Req() req: any, @Query('from') from?: string, @Query('to') to?: string, @Query('factory') factory?: string, @Query('q') q?: string) {
    this.ensurePlanningView(req);
    const [facts, floor, holidays] = await Promise.all([loadActuals(this.prisma), this.prisma.productionEntry.groupBy({ by: ['styleId', 'process'], _sum: { qty: true } }), this.holidays()]);
    const made = new Map(floor.map((f) => [`${f.styleId}|${f.process}`, f._sum.qty || 0]));
    const styles = await this.prisma.style.findMany({
      where: { sourceMetadata: { not: Prisma.DbNull } },
      select: {
        printEmbType: true, imageUrl: true, id: true, styleNo: true, itemDescription: true, quantity: true, sourceMetadata: true,
        order: { select: { id: true, jobNo: true, merchandiserId: true, buyer: { select: { name: true, code: true } } } },
        purchaseOrders: { select: { ccd: true, shipmentDate: true } },
        planningItemDesc: true, layPlan: { select: { data: true } }, breakdowns: { select: { color: true, qty: true } },
        merchSteps: { where: { step: { in: AHEAD_STEPS } }, select: { step: true, status: true, data: true } },
      },
      orderBy: { id: 'asc' },
    });
    const fromDate = from ? new Date(`${from}T00:00:00.000Z`) : null;
    const toDate = to ? new Date(`${to}T23:59:59.999Z`) : null;
    const search = String(q || '').trim().toLowerCase(), more = await statusFacts(this.prisma, styles);
    const rows: any[] = [];
    for (const style of styles) {
      const order = style.order;
      const sm = (style.sourceMetadata || {}) as any;
      const p = sm.planning || {};
      const g = sm.ganttPlan || null;
      // A job that holds a line is always shown, also when its T&A is not approved (yet, or any more): it keeps others off the line.
      if (p.taStatus !== 'APPROVED' && !g?.fromLinePlan && !(g?.lineCode && g.startDate)) continue;
      const rowFactory = String(g?.factoryCode || 'NFL').toUpperCase();
      if (factory && factory !== 'ALL' && rowFactory !== String(factory).toUpperCase()) continue;
      if (search && !`${order.jobNo} ${style.styleNo} ${style.itemDescription || ''} ${order.buyer?.name || ''}`.toLowerCase().includes(search) && !order.jobNo.toLowerCase().includes(jobInSearch(search))) continue;
      if (fromDate || toDate) {
        const startValue = g?.startDate || p.sewingStartDate || p.cuttingStart || p.taPlanDate;
        const finishValue = g?.finishDate || p.sewingEnd || startValue;
        const start = startValue ? new Date(startValue) : null;
        const finish = finishValue ? new Date(finishValue) : start;
        if (start && finish && !Number.isNaN(start.getTime()) && !Number.isNaN(finish.getTime())) {
          if (fromDate && finish < fromDate) continue;
          if (toDate && start > toDate) continue;
        }
      }
      const colors = Array.from(new Set((style.breakdowns || []).map((b: any) => b.color).filter(Boolean)));
      const f = facts.get(style.id)!, qty = (p: string) => made.get(`${style.id}|${p}`) || 0, need = needsOf(style), old = sm.sectionData?.sewing || {};
      // How far the job is, from the entries of the departments.
      const ready = {
        fabricPct: f.fabricPct, trims: f.trims, cut: qty('CUT'), input: qty('INPUT'), sewn: qty('SEW'), print: need.print ? qty('PRINT_RECEIVE') : null, emb: need.emb ? qty('EMB_RECEIVE') : null, bulletin: sm.ieBulletin?.status || null,
      };
      const sectionData = { sewing: { ...old, productionQty: ready.sewn } }, plan = g && { ...g, actualQty: ready.sewn, /* the ship date or the plan may have changed since it was saved; a job that is sewn is no risk */ ...(g.finishDate && ready.sewn < style.quantity * 0.97 ? riskOf(firstCcd(style), new Date(g.finishDate)) : {}) }, follow = this.followOf(style, f.actuals, holidays);
      // The day on which each step before sewing has to be finished for this line plan.
      const due = Object.fromEntries(FOLLOW_STEPS.map((x) => [x.key, follow.steps.find((s) => s.key === x.key)?.end || dateOnly(p[x.end])]));
      const ie = sm.ieBulletin || {}, item = ie.itemGroup ? { itemGroup: String(ie.itemGroup), subItem: String(ie.subItem || '') } : classify(style.planningItemDesc, style.itemDescription);
      rows.push({ orderId: order.id, styleId: style.id, jobNo: order.jobNo, buyer: order.buyer?.name, buyerCode: order.buyer?.code, styleNo: style.styleNo, itemDescription: style.itemDescription, itemImageUrl: style.imageUrl || sm.itemImageUrl || null, orderQty: style.quantity, ccd: firstCcd(style), colors, presentStatus: presentStatus({ ...more(style.id), fabric: f.fabricPct === null ? undefined : f.fabricPct > 0, orderQty: style.quantity, cutNeed: cutNeed(style), made: Object.fromEntries(PROCESSES.map((x) => [x, qty(x)])), needs: need, text: sm.merchandisingFollowUp?.presentStatus, steps: ahead(style.merchSteps, order.jobNo, sm.merchandisingFollowUp?.presentStatus) }).join(' + '), sectionData, ready, merchandiserId: order.merchandiserId, ieBulletin: sm.ieBulletin || {}, shortBalance: sm.shortBalance || null, ganttPlan: plan, sewingStart: dateOnly(p.sewingStartDate), taApproved: p.taStatus === 'APPROVED', follow, due, ...item });
    }
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.flatMap((x) => x.merchandiserId || []))] as string[] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    return rows.map(({ merchandiserId, ...x }) => ({ ...x, merchandiser: people.get(merchandiserId) || null }));
  }

  @Get('gantt/find')
  async ganttFind(@Req() req: any, @Query('q') q?: string) {
    this.ensurePlanningView(req);
    const search = String(q || '').trim();
    if (!search) return null;
    const rows = await this.gantt(req, undefined, undefined, undefined, search);
    return rows[0] || null;
  }

  @Post('gantt/generate')
  async ganttGenerate(@Req() req: any) {
    this.ensurePlanning(req);
    const orders = await this.prisma.order.findMany({ include: { styles: true } });
    let eligible = 0;
    for (const order of orders) {
      const hasApproved = order.styles.some((s) => ((s.sourceMetadata || {}) as any).planning?.taStatus === 'APPROVED');
      if (!hasApproved) continue;
      eligible += 1;
      await this.autoLoadGanttForOrder(order.id, req.user);
    }
    return { ok: true, eligibleOrders: eligible, message: 'Approved T&A Jobs are loaded into the sewing line plan as planning drafts.' };
  }

  /** Days of the factory, and those of single floors with their floor. */
  async holidays() {
    const p = (await this.capacityPolicies()) as any;
    return [...p.holidays, ...(p.floorDays || [])] as HolidayEntry[];
  }

  /** Opens a Sunday or a holiday as a working day, for the factory or one sewing floor, or closes it again. Plans that run over the day keep their number of working days, so they end earlier or later; no other job moves. */
  @Post('days')
  async setDays(@Body() dto: WorkDayDto, @Req() req: any) {
    this.ensurePlanning(req);
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10), dates = [...new Set(dto.dates)].sort(), floor = dto.floor || undefined;
    if (!dates.length || dates[0] < today) throw new BadRequestException('Choose a day that is still to come');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gantt'))`;
      // read after the lock: of two people at once the second adds to the first
      const policies: any = await this.capacityPolicies(), places = await sewingPlaces(this.prisma);
      if (floor && ![...places.by.values()].some((l) => `${l.factory}|${l.floor}` === floor)) throw new BadRequestException('Choose the sewing floor');
      const next = workDayChange({ holidays: policies.holidays, floorDays: policies.floorDays || [] }, dates, dto.work, floor, dto.hours), was: HolidayEntry[] = [...policies.holidays, ...(policies.floorDays || [])], now: HolidayEntry[] = [...next.holidays, ...next.floorDays];
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CAPACITY_POLICIES_UPDATED', entityType: 'SYSTEM_SETTING', entityId: 'CAPACITY_POLICIES', before: toPrismaJson({ policies }), after: toPrismaJson({ policies: { ...policies, ...next } }) } });
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM (SELECT id, "sourceMetadata"->'ganttPlan' AS g FROM "Style") s WHERE left(g->>'startDate', 10) <= ${dates.at(-1)!} AND left(g->>'finishDate', 10) >= ${dates[0]} AND coalesce(g->>'locked', '') <> 'true' AND upper(coalesce(g->>'planningStatus', '')) NOT IN ('COMPLETED', 'CANCELLED')`;
      let moved = 0;
      for (const s of await tx.style.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: { purchaseOrders: true } })) {
        const sm = s.sourceMetadata as any, g = sm.ganttPlan, at = places.find(String(g.factoryCode || 'NFL').toUpperCase(), g.lineCode), key = at && `${String(g.factoryCode || 'NFL').toUpperCase()}|${at.floor}`, hours = hoursOf(g), before = holidaysOn(was, key, hours), after = holidaysOn(now, key, hours), skip = g.skipSunday ?? true;
        const start = openDay(new Date(g.startDate), after, skip), finish = addWorkingDays(start, workingDays(new Date(g.startDate), new Date(g.finishDate), before, skip), after, skip);
        if (dateOnly(start) === dateOnly(g.startDate) && dateOnly(finish) === dateOnly(g.finishDate)) continue;
        const plan = { ...g, startDate: iso(start), finishDate: iso(finish), ...riskOf(firstCcd(s), finish) }; moved += 1;
        await tx.style.update({ where: { id: s.id }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: plan }) } });
        await tx.auditLog.create({ data: { userId: req.user.id, action: 'GANTT_DAY_CHANGED', entityType: 'STYLE', entityId: s.id, before: toPrismaJson(g), after: toPrismaJson(plan) } });
      }
      return { ok: true, moved };
    }, { timeout: 60_000 });
  }

  /** The most machines a sewing floor can run on one day. A plan that needs more is refused from now on. */
  @Post('floor-limit')
  async setFloorLimit(@Body() dto: FloorLimitDto, @Req() req: any) {
    this.ensurePlanning(req);
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gantt'))`;
      if (![...(await sewingPlaces(this.prisma)).by.values()].some((l) => `${l.factory}|${l.floor}` === dto.floor)) throw new BadRequestException('Choose the sewing floor');
      const policies: any = await this.capacityPolicies(), floorMachines = { ...policies.floorMachines, [dto.floor]: dto.machines };
      await tx.auditLog.create({ data: { userId: req.user.id, action: 'CAPACITY_POLICIES_UPDATED', entityType: 'SYSTEM_SETTING', entityId: 'CAPACITY_POLICIES', before: toPrismaJson({ policies }), after: toPrismaJson({ policies: { ...policies, floorMachines } }) } });
      return { ok: true };
    });
  }

  async floorLimits() { return ((await this.capacityPolicies()) as any).floorMachines as Record<string, number> || {}; }
  /** Every plan that keeps machines of a sewing floor busy from today on. */
  async floorPlans(db: Prisma.TransactionClient = this.prisma): Promise<FloorJob[]> {
    const [rows, places, off] = await Promise.all([db.$queryRaw<{ id: string; g: any; machines: string | null }[]>`SELECT id, jsonb_build_object('factoryCode', g->'factoryCode', 'lineCode', g->'lineCode', 'splitPlan', g->'splitPlan', 'lineDates', g->'lineDates', 'startDate', g->'startDate', 'finishDate', g->'finishDate', 'planningStatus', g->'planningStatus') AS g, COALESCE(ie, g->>'machineQty') AS machines
      FROM (SELECT id, "sourceMetadata"->'ganttPlan' AS g, "sourceMetadata"->'ieBulletin'->>'machineQty' AS ie FROM "Style") s WHERE left(g->>'finishDate', 10) >= ${factoryToday()} AND g->>'lineCode' IS NOT NULL`, sewingPlaces(this.prisma), cancelledStyles(this.prisma)]);
    return rows.filter((r) => !off.has(r.id)).flatMap((r) => floorJobs(r.id, r.g, Number(r.machines) || 0, places.find));
  }
  /** Why these plans do not fit on their floors; '' when they do. */
  async floorRefusal(changes: { styleId: string; plan: any; machines: number }[], db: Prisma.TransactionClient = this.prisma) {
    const limits = await this.floorLimits(); if (!Object.values(limits).some((n) => n > 0)) return '';
    const before = await this.floorPlans(db), ids = new Set(changes.map((c) => c.styleId)), places = await sewingPlaces(this.prisma);
    return floorOver(before, [...before.filter((j) => !ids.has(j.id)), ...changes.flatMap((c) => floorJobs(c.styleId, c.plan, c.machines, places.find))], ids, limits, factoryToday());
  }

  /** Dates of the steps before sewing when the line plan and the T&A start on different days. */
  private followOf(style: { printEmbType?: string | null; sourceMetadata?: any }, actuals: Actuals | undefined, holidays: HolidayEntry[]) {
    const sm = (style.sourceMetadata || {}) as any, need = needsOf(style), undecided = !style.printEmbType, a = actuals || {};
    const of = (key: string, needed = true) => (a[key]?.done || !(needed || undecided) ? ('DONE' as const) : a[key]?.start ? ('RUNNING' as const) : undefined);
    return followDates(sm.planning, sm.ganttPlan?.startDate, { fabric: of('dyeing'), trims: of('trims'), cutting: of('cutting'), printing: of('printing', need.print), embroidery: of('embroidery', need.emb) }, holidays);
  }

  @Put('gantt/styles/:styleId')
  async ganttUpdate(@Param('styleId') styleId: string, @Body() dto: GanttUpdateDto, @Req() req: any) {
    this.ensurePlanning(req);
    const holidays = await this.holidays(), facts = await loadActuals(this.prisma, [styleId]);
    return this.prisma.$transaction(async (tx) => {
      const { plan, pushed } = await this.applyGantt(tx, styleId, dto, req.user, holidays);
      return { ...plan, pushedPlans: pushed.length, pushedIds: pushed, follow: (await this.ganttResult(tx, [styleId], facts, holidays))[0].follow };
    }, { timeout: 30_000 });
  }

  /** Bars from the line plan sheet last until the next cell of the sheet; this gives them the days their pieces need. A plan that Planning changed stays as it is. */
  @Post('gantt/fit')
  async ganttFit(@Req() req: any) { this.ensurePlanning(req); return { changed: await this.fitSheetPlans(req.user.id) }; }
  async fitSheetPlans(userId: string) {
    const holidays = await this.holidays(), places = await sewingPlaces(this.prisma), today = factoryToday();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gantt'))`;
      const styles = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM (SELECT id, "sourceMetadata"->'ganttPlan' AS g FROM "Style") s WHERE g->>'fromLinePlan' = 'true' AND g->'sheetFinish' IS NULL AND g->'reviewedAt' IS NULL AND left(g->>'finishDate', 10) >= ${today}`;
      const jobs = await tx.style.findMany({ where: { id: { in: styles.map((s) => s.id) } }, select: { id: true, quantity: true, sourceMetadata: true, purchaseOrders: { select: { ccd: true, shipmentDate: true } } } }), made = new Map((await tx.productionEntry.groupBy({ by: ['styleId'], where: { process: 'SEW', styleId: { in: jobs.map((s) => s.id) } }, _sum: { qty: true } })).map((m) => [m.styleId, m._sum.qty || 0]));
      let changed = 0;
      for (const s of jobs) {
        const sm = s.sourceMetadata as any, hours = hoursOf(sm.ganttPlan), plan = fitPlan(sm.ganttPlan, { qty: s.quantity, sewn: made.get(s.id) || 0, ie: sm.ieBulletin, ccd: firstCcd(s) }, (factory, line) => { const at = places.find(factory, line); return holidaysOn(holidays, at && `${factory}|${at.floor}`, hours); }, today);
        if (plan) { changed++; await tx.style.update({ where: { id: s.id }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: plan }) } }); }
      }
      if (changed) await tx.auditLog.create({ data: { userId, action: 'GANTT_PLANS_FITTED', entityType: 'LINE_PLAN', entityId: 'SHEET', after: toPrismaJson({ jobs: changed }) } });
      return changed;
    }, { timeout: 120_000 });
  }

  /** Tries changes on the saved plan. Without `keep` everything is calculated for real and then taken back, so a trial shows exactly what keeping it would save. */
  @Post('gantt/what-if')
  async ganttWhatIf(@Body() dto: GanttWhatIfDto, @Req() req: any) {
    this.ensurePlanning(req);
    const holidays = await this.holidays(), facts = await loadActuals(this.prisma);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const touched = new Set<string>();
        for (const { styleId, ...change } of dto.changes) { touched.add(styleId); for (const id of (await this.applyGantt(tx, styleId, change, req.user, holidays)).pushed) touched.add(id); }
        const result = { kept: Boolean(dto.keep), plans: await this.ganttResult(tx, [...touched], facts, holidays) };
        if (!dto.keep) throw new TrialDone(result);
        return result;
      }, { timeout: 60_000 });
    } catch (e) {
      if (e instanceof TrialDone) return e.result;
      throw e;
    }
  }

  private async ganttResult(tx: Prisma.TransactionClient, styleIds: string[], facts: Map<string, { actuals: Actuals }>, holidays: HolidayEntry[]) {
    const styles = await tx.style.findMany({ where: { id: { in: styleIds } } });
    return styles.map((s) => ({ styleId: s.id, ganttPlan: ((s.sourceMetadata || {}) as any).ganttPlan, follow: this.followOf(s, facts.get(s.id)?.actuals, holidays) }));
  }

  /** One change of the line plan, with the plans it pushes. Works inside the transaction of the caller. */
  private async applyGantt(tx: Prisma.TransactionClient, styleId: string, dto: GanttUpdateDto, user: any, days: HolidayEntry[]): Promise<{ plan: any; pushed: string[] }> {
    // One change at a time: a plan another planner saves meanwhile would otherwise overlap unnoticed.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('gantt'))`;
    const style = await tx.style.findUnique({ where: { id: styleId }, include: { order: true, purchaseOrders: true } });
    if (!style) throw new BadRequestException('Style not found');
    const sm = (style.sourceMetadata || {}) as any;
    const before = sm.ganttPlan || {};
    if (!before.lineCode && (!dto.lineCode || !dto.startDate)) throw new BadRequestException('Choose the line and the sewing start');
    if (!before.lineCode && sm.planning?.taStatus !== 'APPROVED' && !before.fromLinePlan) throw new BadRequestException('Approve the T&A of this job first');
    const ie = sm.ieBulletin || {};
    const sectionSewing = sm.sectionData?.sewing || {};
    if (before.locked && dto.locked !== false) throw new BadRequestException('This approved / frozen plan is locked. Unlock it before changing line, date or capacity inputs.');
    const effectiveFactory = String(dto.factoryCode ?? before.factoryCode ?? 'NFL').toUpperCase();
    const effectiveLine = String(dto.lineCode ?? before.lineCode ?? '').toUpperCase();
    // A Sunday can be open on one floor only: the days are those of the line's floor.
    const places = await sewingPlaces(tx as any), daysAt = (factory: string, line: string, hours: number) => { const at = places.find(factory, line); return holidaysOn(days, at && `${factory}|${at.floor}`, hours); };
    // A plan from the factory's line plan sheet keeps the hours of the sheet.
    const isShifting = !before.fromLinePlan && effectiveFactory === 'NFL' && NFL_SHIFTING_LINES.has(effectiveLine);
    const workingHours = isShifting ? 16 : Number(dto.workingHours ?? before.workingHours ?? 8);
    const overtimeHours = isShifting ? 0 : Number(dto.overtimeHours ?? before.overtimeHours ?? 0);
    const totalHours = Math.max(1, workingHours + overtimeHours), holidays = daysAt(effectiveFactory, effectiveLine, totalHours);
    const smv = Number(ie.smv ?? dto.smv ?? before.smv ?? 0);
    const manpower = Number(ie.manpower ?? dto.manpower ?? before.manpower ?? sectionSewing.manpower ?? 0);
    const efficiencyPct = Number(ie.achievableEfficiencyPct ?? ie.achievableEfficiency ?? dto.efficiencyPct ?? before.efficiencyPct ?? sectionSewing.efficiencyPct ?? 65);
    const learningEfficiencyPct = Number(dto.learningEfficiencyPct ?? before.learningEfficiencyPct ?? Math.max(35, efficiencyPct - 10));
    const machineQty = Number(ie.machineQty ?? dto.machineQty ?? before.machineQty ?? sectionSewing.machineQty ?? 0);
    const changeoverMinutes = Number(dto.changeoverMinutes ?? before.changeoverMinutes ?? 0);
    // Sewn pieces are counted from the entries of the sewing floor.
    const actualQty = Math.max(0, (await tx.productionEntry.aggregate({ where: { styleId, process: 'SEW' }, _sum: { qty: true } }))._sum.qty || 0);
    const remainingQty = Math.max(0, Number(style.quantity || 0) - actualQty);
    const startDate = dto.startDate ? new Date(dto.startDate) : before.startDate ? new Date(before.startDate) : new Date();
    const standardTarget = Number(ie.dailyTarget || before.standardTarget || before.baseDailyTarget || before.dailyTarget || 1400);
    // The day target at full efficiency. The first days of a new style are lower: see planning.curve.ts.
    let dailyTarget = standardTarget;
    const targetPerHour = Number(dto.targetPerHour ?? before.targetPerHour ?? 0), learningDays = Number(dto.learningDays ?? before.learningDays ?? LEARNING_DAYS);
    if (smv > 0 && manpower > 0) dailyTarget = Math.max(1, Math.round((manpower * totalHours * 60 * (efficiencyPct / 100)) / smv));
    else if (targetPerHour > 0) dailyTarget = Math.max(1, Math.round(targetPerHour * totalHours * (efficiencyPct / 100)));
    // The target already carries the hours of the plan: only other hours change it.
    else if (dto.workingHours || dto.overtimeHours) dailyTarget = Math.max(1, Math.round(before.dailyTarget ? (Number(before.dailyTarget) * totalHours) / Math.max(1, Number(before.workingHours || 8) + Number(before.overtimeHours || 0)) : (1400 * totalHours) / 8));
    const changeoverDays = changeoverMinutes > 0 ? changeoverMinutes / Math.max(60, totalHours * 60) : 0;
    const splitPlan = dto.splitPlanJson !== undefined ? (() => { try { return JSON.parse(dto.splitPlanJson || '[]'); } catch { return []; } })() : before.splitPlan || [];
    // A job that is being sewn is forecast from today with the pieces that are left, so its bar follows the real output.
    const skipSunday = dto.skipSunday ?? before.skipSunday ?? true, today = new Date(`${dateOnly(new Date(Date.now() + 6 * 3600_000))}T00:00:00.000Z`), running = actualQty > 0 && startDate < today;
    const worked = running ? workingDays(startDate, addDays(today, -1), holidays, skipSunday) : 0, restFrom = running ? today : startDate;
    // Two jobs on one line at the same time only when Planning says so: each gets half of the line.
    const here = (dto.lineCode ?? before.lineCode) === before.lineCode && effectiveFactory === String(before.factoryCode || 'NFL').toUpperCase() && dateOnly(startDate) === dateOnly(before.startDate);
    const sharePct = dto.onOverlap === 'ALLOW' ? 50 : here ? before.sharePct : undefined, slower = (before.sharePct || 100) / (sharePct || 100);
    const dayTargets = sewingDays(runningPace({ qty: remainingQty * largestShare(splitPlan), fullTarget: (dailyTarget * (sharePct || 100)) / 100, startPct: learningEfficiencyPct, fullPct: efficiencyPct, learningDays, changeoverDays }, worked));
    const requiredDays = dayTargets.length, autoFinish = !remainingQty && before.finishDate ? new Date(before.finishDate) : addWorkingDays(restFrom, requiredDays, holidays, skipSunday);
    const finishDate = dto.keepWorkingDays && before.startDate && before.finishDate
      ? addWorkingDays(startDate, Math.ceil(workingDays(new Date(before.startDate), new Date(before.finishDate), daysAt(String(before.factoryCode || 'NFL').toUpperCase(), String(before.lineCode || ''), hoursOf(before))) * slower), holidays)
      : dto.finishDate ? new Date(dto.finishDate) : autoFinish;
    if (finishDate < startDate) throw new BadRequestException('Finish date is before the start date');
    const lineCode = dto.lineCode ?? before.lineCode;
    const moved = lineCode !== before.lineCode || effectiveFactory !== String(before.factoryCode || 'NFL').toUpperCase() || dateOnly(startDate) !== dateOnly(before.startDate) || dateOnly(finishDate) !== dateOnly(before.finishDate);
    const push: Array<{ styleId: string; newStart: Date; newFinish: Date; /** the line it shares, as in lineDates */ key?: string }> = [], shared: typeof push = [];
    // A job split over several lines is in the way on each of them.
    const linesOf = (factory: string, line: string, split: any[]) => [...new Map([{ factory, line }, ...split.map((x: any) => ({ factory: String(x.factoryCode || factory).toUpperCase(), line: String(x.lineCode || '') }))].filter((x) => x.line).map((x) => [`${x.factory}|${x.line.toUpperCase()}`, x] as const))];
    const linesBefore = new Set(linesOf(String(before.factoryCode || 'NFL').toUpperCase(), String(before.lineCode || ''), before.splitPlan || []).map(([key]) => key));
    const linesNow = linesOf(effectiveFactory, String(lineCode || ''), splitPlan);
    // The same start and an earlier finish takes no day from another job.
    const shorter = here && !!before.finishDate && finishDate <= new Date(before.finishDate);
    if (((moved && !shorter) || linesNow.some(([key]) => !linesBefore.has(key))) && (dto.onOverlap !== 'ALLOW' || linesNow.length)) {
      const onLines: Array<{ key: string; line: string; others: LinePlan[] }> = [];
      for (const [key, x] of linesNow) onLines.push({ key, line: x.line, others: await this.plansOnLine(x.factory, x.line, styleId, tx) });
      const clashes = onLines.map((x) => ({ ...x, clash: overlappingPlans(x.others, iso(startDate), iso(finishDate)) })).filter((x) => x.clash.length);
      if (dto.onOverlap === 'ALLOW') {
        for (const { key, o } of clashes.flatMap((x) => x.clash.map((o) => ({ key: x.key, o })))) if (!o.locked && !shared.some((x) => x.styleId === o.styleId)) {
          const from = [o.startDate.slice(0, 10), iso(startDate).slice(0, 10)].sort()[1], to = [o.finishDate.slice(0, 10), iso(finishDate).slice(0, 10)].sort()[0];
          shared.push({ styleId: o.styleId, key, newStart: new Date(o.startDate), newFinish: addWorkingDays(new Date(o.finishDate), workingDays(new Date(from), new Date(to), holidays) + 1, holidays) });
        }
      } else if (clashes.length && dto.onOverlap !== 'PUSH') {
        const all = [...new Map(clashes.flatMap((x) => x.clash).map((c) => [c.styleId, c] as const)).values()];
        throw new ConflictException({ code: 'GANTT_OVERLAP', message: `Line ${clashes.map((x) => x.line).join(', ')} is already planned on these days`, clashes: all.slice(0, 20).map((c) => ({ jobNo: c.jobNo, startDate: dateOnly(c.startDate), finishDate: dateOnly(c.finishDate) })), total: all.length });
      }
      if (dto.onOverlap !== 'ALLOW') for (const { line, others } of clashes) {
        const res = pushLaterPlans(others, iso(startDate), iso(finishDate), holidays);
        if (res.blockedBy) throw new BadRequestException(`Job ${res.blockedBy.jobNo} ${res.blockedBy.locked ? 'is locked' : 'is already running'} on line ${line} until ${dateOnly(res.blockedBy.finishDate)}. Start after that date.`);
        // Moving a job that also sews on another line could put it on top of a plan there.
        const twoLines = res.moved.find((m) => m.split);
        if (twoLines) throw new BadRequestException(`Job ${twoLines.jobNo} on line ${line} also sews on another line. Move that job first.`);
        push.push(...res.moved);
      }
    }
    // Lines of their own dates move by as many days as the job; new lines or a new length give them all the same dates.
    const stays = dateOnly(startDate) === dateOnly(before.startDate) && dateOnly(finishDate) === dateOnly(before.finishDate) && lineCode === before.lineCode, codes = (l: any[]) => l.map((x) => `${x.factoryCode || effectiveFactory}|${x.lineCode}|${x.pct}`).join();
    const by = before.startDate ? Math.round((dayOnlyUtc(startDate).getTime() - dayOnlyUtc(new Date(before.startDate)).getTime()) / 864e5) : 0, keyBefore = `${before.factoryCode || 'NFL'}|${before.lineCode}`.toUpperCase();
    const lineDates = before.lineDates && codes(splitPlan) === codes(before.splitPlan || []) && (stays || dto.keepWorkingDays) ? Object.fromEntries(Object.entries(before.lineDates as Record<string, [string, string]>).map(([k, [a, b]]) => [k === keyBefore ? `${effectiveFactory}|${lineCode}`.toUpperCase() : k, [a, b].map((d) => dateOnly(by ? openDay(addDays(new Date(d), by), holidays) : d))])) : undefined;
    const next = {
      ...before, lineDates,
      ...(dto.lineId ? { lineId: dto.lineId } : {}), ...(dto.lineCode ? { lineCode: dto.lineCode } : {}), ...(dto.factoryCode ? { factoryCode: dto.factoryCode } : {}), ...(dto.floorCode ? { floorCode: dto.floorCode } : {}),
      workingHours, overtimeHours, totalHours, smv: smv || undefined, manpower: manpower || undefined, efficiencyPct, learningEfficiencyPct, achievementPct: dto.achievementPct ?? before.achievementPct ?? sectionSewing.achievementPct ?? 0, machineQty, machineRequirements: ie.machineRequirements || before.machineRequirements || [], standardTarget, changeoverMinutes, actualQty, remainingQty,
      dailyTarget, dayTargets, dayTargetsFrom: dateOnly(restFrom), learningDays, targetPerHour: targetPerHour || undefined, requiredDays, preStartDate: dto.preStartDate ? new Date(dto.preStartDate).toISOString() : before.preStartDate, startDate: startDate.toISOString(), finishDate: finishDate.toISOString(), autoCalculatedFinishDate: autoFinish.toISOString(), plannerManualOverride: true,
      ieInputStatus: (smv > 0 && manpower > 0 && machineQty > 0) ? 'READY' : 'PENDING_IE_OR_PLANNER_INPUT',
      skipSunday: dto.skipSunday ?? before.skipSunday ?? true, locked: dto.locked ?? before.locked ?? false, shiftProfile: isShifting ? 'A+B' : (dto.shiftProfile ?? before.shiftProfile ?? 'GENERAL'), planningStatus: dto.planningStatus ?? before.planningStatus ?? 'PLANNED', splitPlan, sharePct,
      baselineStartDate: before.baselineStartDate || (before.status === 'APPROVED' ? before.startDate : undefined), baselineFinishDate: before.baselineFinishDate || (before.status === 'APPROVED' ? before.finishDate : undefined),
      ...(dto.remark !== undefined ? { remark: dto.remark } : {}), ...(dto.delayReason !== undefined ? { delayReason: dto.delayReason || undefined } : {}), status: dto.status || 'REVIEWED', reviewedAt: new Date().toISOString(), reviewedByUserId: user.id, reviewedByName: user.name,
    };
    const ccd = firstCcd(style);
    const finish = next.finishDate ? new Date(next.finishDate) : null;
    const bufferDays = ccd && finish ? Math.floor((ccd.getTime() - finish.getTime()) / 86400000) : null;
    next.bufferDays = bufferDays;
    next.risk = bufferDays === null ? 'UNKNOWN' : bufferDays < 0 ? 'CRITICAL' : bufferDays <= 2 ? 'RISK' : 'ON_TRACK';
    // A job with its own dates on each line gets longer only on the line it shares.
    const later = (g: any, p: (typeof push)[number]) => { const own = p.key && g?.lineDates ? { ...g.lineDates, [p.key]: [dateOnly(p.newStart), dateOnly(p.newFinish)] } : undefined, days = own && (Object.values(own) as string[][]); return { ...g, lineDates: own, startDate: days ? iso(new Date(days.map((d) => d[0]).sort()[0])) : iso(p.newStart), finishDate: days ? iso(new Date(days.map((d) => d[1]).sort().pop()!)) : iso(p.newFinish) }; };
    const behind = [...push, ...shared], others = new Map((await tx.style.findMany({ where: { id: { in: behind.map((p) => p.styleId) } }, select: { id: true, sourceMetadata: true } })).map((s) => [s.id, s.sourceMetadata as any]));
    const over = await this.floorRefusal([{ styleId, plan: next, machines: machineQty }, ...behind.map((p) => { const m = others.get(p.styleId); return { styleId: p.styleId, plan: later(m?.ganttPlan, p), machines: machinesOfPlan(m) }; })], tx);
    if (over) throw new BadRequestException(over);
    await tx.style.update({ where: { id: styleId }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: next }) } });
    await tx.auditLog.create({ data: { userId: user.id, action: 'GANTT_PLAN_REVIEWED', entityType: 'STYLE', entityId: styleId, before: toPrismaJson(before), after: toPrismaJson(next) } });
    for (const p of behind) {
      const other = await tx.style.findUniqueOrThrow({ where: { id: p.styleId }, include: { purchaseOrders: true } });
      const om = (other.sourceMetadata || {}) as any, moved = later(om.ganttPlan, p);
      const plan = { ...moved, status: 'REVIEWED', ...riskOf(firstCcd(other), new Date(moved.finishDate)), pushedByStyleId: styleId, ...(shared.includes(p) ? { sharePct: 50 } : {}), reviewedAt: new Date().toISOString(), reviewedByUserId: user.id, reviewedByName: user.name };
      await tx.style.update({ where: { id: p.styleId }, data: { sourceMetadata: toPrismaJson({ ...om, ganttPlan: plan }) } });
      await tx.auditLog.create({ data: { userId: user.id, action: 'GANTT_PLAN_REVIEWED', entityType: 'STYLE', entityId: p.styleId, before: toPrismaJson(om.ganttPlan), after: toPrismaJson(plan) } });
    }
    return { plan: next, pushed: [...push, ...shared].map((p) => p.styleId) };
  }

  /** Dated plans on one line (by name, so plans imported under the T&A reference copy of the line are included). */
  /** Plans that still keep a line busy: a finished or cancelled one is in nobody's way. */
  async plansOnLine(factoryCode: string, lineCode: string, exceptStyleId: string, db: Prisma.TransactionClient = this.prisma): Promise<LinePlan[]> {
    const rows = await db.$queryRaw<Array<any>>`
      SELECT s.id AS "styleId", o."jobNo", COALESCE(g->'lineDates'->${`${factoryCode}|${lineCode}`.toUpperCase()}->>0, g->>'startDate') AS "startDate", COALESCE(g->'lineDates'->${`${factoryCode}|${lineCode}`.toUpperCase()}->>1, g->>'finishDate') AS "finishDate", (g->>'locked')::boolean AS locked,
        jsonb_array_length(CASE WHEN jsonb_typeof(g->'splitPlan') = 'array' THEN g->'splitPlan' ELSE '[]'::jsonb END) > 0 AS split
      FROM (SELECT id, "orderId", "sourceMetadata"->'ganttPlan' AS g FROM "Style") s JOIN "Order" o ON o.id = s."orderId"
      WHERE s.id <> ${exceptStyleId} AND upper(COALESCE(g->>'planningStatus', '')) NOT IN ('COMPLETED', 'CANCELLED') AND (
          (upper(g->>'lineCode') = ${String(lineCode).toUpperCase()} AND upper(COALESCE(g->>'factoryCode', 'NFL')) = ${factoryCode})
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g->'splitPlan') = 'array' THEN g->'splitPlan' ELSE '[]'::jsonb END) x
            WHERE upper(x->>'lineCode') = ${String(lineCode).toUpperCase()} AND upper(COALESCE(x->>'factoryCode', g->>'factoryCode', 'NFL')) = ${factoryCode}))
        AND g->>'startDate' IS NOT NULL AND g->>'finishDate' IS NOT NULL`;
    return rows;
  }

  @Get('gantt/styles/:styleId/history')
  async ganttHistory(@Param('styleId') styleId: string, @Req() req: any) {
    this.ensurePlanning(req);
    const logs = await this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: styleId, action: { in: ['GANTT_PLAN_REVIEWED', 'GANTT_PLAN_APPROVED', 'GANTT_PLAN_UNDONE'] } }, orderBy: { createdAt: 'desc' }, take: 20 });
    return logs.map((x: any) => ({ id: x.id, action: x.action, createdAt: x.createdAt, userId: x.userId, before: x.before, after: x.after }));
  }

  @Post('gantt/styles/:styleId/undo')
  async ganttUndo(@Param('styleId') styleId: string, @Req() req: any) {
    this.ensurePlanning(req);
    const style = await this.prisma.style.findUnique({ where: { id: styleId } });
    if (!style) throw new BadRequestException('Style not found');
    const sm = (style.sourceMetadata || {}) as any;
    const current = sm.ganttPlan || {};
    if (current.locked) throw new BadRequestException('Unlock the plan before undo.');
    const latest = await this.prisma.auditLog.findFirst({ where: { entityType: 'STYLE', entityId: styleId, action: 'GANTT_PLAN_REVIEWED' }, orderBy: { createdAt: 'desc' } });
    const previous = latest?.before as any;
    if (!previous) throw new BadRequestException('No previous line plan is available to restore.');
    const over = previous.lineCode ? await this.floorRefusal([{ styleId, plan: previous, machines: machinesOfPlan(sm) }]) : '';
    if (over) throw new BadRequestException(`The old place is taken. ${over}`);
    // The jobs this change moved go back too, as long as nobody changed them since.
    const moved = await this.prisma.auditLog.findMany({ where: { entityType: 'STYLE', entityId: { not: styleId }, action: 'GANTT_PLAN_REVIEWED', createdAt: { gte: latest!.createdAt, lte: new Date(latest!.createdAt.getTime() + 30_000) }, after: { path: ['pushedByStyleId'], equals: styleId } } });
    const others: string[] = [];
    for (const m of moved) {
      const [s, last] = await Promise.all([this.prisma.style.findUnique({ where: { id: m.entityId! } }), this.prisma.auditLog.findFirst({ where: { entityType: 'STYLE', entityId: m.entityId, action: { startsWith: 'GANTT_PLAN_' } }, orderBy: { createdAt: 'desc' } })]);
      if (!s || last?.id !== m.id) continue;
      await this.prisma.style.update({ where: { id: s.id }, data: { sourceMetadata: toPrismaJson({ ...(s.sourceMetadata as any), ganttPlan: m.before }) } });
      await this.prisma.auditLog.create({ data: { userId: req.user.id, action: 'GANTT_PLAN_UNDONE', entityType: 'STYLE', entityId: s.id, before: toPrismaJson(m.after), after: toPrismaJson(m.before) } });
      others.push(s.id);
    }
    const restored = { ...previous, status: 'REVIEWED', undoneAt: new Date().toISOString(), undoneByUserId: req.user.id, undoneByName: req.user.name };
    await this.prisma.style.update({ where: { id: styleId }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: restored }) } });
    await this.prisma.auditLog.create({ data: { userId: req.user.id, action: 'GANTT_PLAN_UNDONE', entityType: 'STYLE', entityId: styleId, before: toPrismaJson(current), after: toPrismaJson(restored) } });
    return { ...restored, others };
  }

  @Post('gantt/approve')
  async ganttApprove(@Body() dto: GanttApproveDto, @Req() req: any) {
    this.ensurePlanning(req);
    const styles = await this.prisma.style.findMany({ where: dto.styleIds?.length ? { id: { in: dto.styleIds } } : undefined });
    const targetIds = new Set(styles.filter((style) => {
      const g = ((style.sourceMetadata || {}) as any).ganttPlan;
      return g && ['DRAFT', 'REVIEWED'].includes(g.status);
    }).map((style) => style.id));

    // A plan over the highest machines of its floor does not become the official plan.
    const limits = await this.floorLimits(), plans = Object.values(limits).some((n) => n > 0) ? await this.floorPlans() : [], over = floorOver(plans.filter((j) => !targetIds.has(j.id)), plans, targetIds, limits, factoryToday());
    if (over) throw new BadRequestException(over);

    let approved = 0;
    for (const style of styles) {
      const sm = (style.sourceMetadata || {}) as any;
      const g = sm.ganttPlan;
      if (!g || !['DRAFT', 'REVIEWED'].includes(g.status)) continue;
      const next = { ...g, status: 'APPROVED', approvedAt: new Date().toISOString(), approvedByUserId: req.user.id, approvedByName: req.user.name, baselineVersion: Number(g.baselineVersion || 0) + 1, baselineStartDate: g.baselineStartDate || g.startDate, baselineFinishDate: g.baselineFinishDate || g.finishDate };
      await this.prisma.style.update({ where: { id: style.id }, data: { sourceMetadata: toPrismaJson({ ...sm, ganttPlan: next }) } });
      approved += 1;
      await this.prisma.auditLog.create({ data: { userId: req.user.id, action: 'GANTT_PLAN_APPROVED', entityType: 'STYLE', entityId: style.id, before: toPrismaJson(g), after: toPrismaJson(next) } });
    }
    return {
      ok: true,
      approved,
      message: `${approved} line plan item(s) approved as the current official line plan.`,
    };
  }
}
