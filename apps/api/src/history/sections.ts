/** Which changes and imports belong to a section of the menu (the ids of apps/web/lib/navigation.ts). `types`: kinds of record; `actions`: beginnings of what was done to a job. */
export type SectionHistory = { types?: string[]; actions?: string[]; stores?: 'GREIGE' | 'FINISHED'; dyeing?: string[]; imports?: string[]; /** entries of these steps that were reversed */ steps?: string[]; /** only these roles may read it */ roles?: string[] };
const SAMPLE = ['SAMPLE_ROOM', 'SAMPLE_SCHEDULE', 'SAMPLE_SHEET', 'SAMPLE_STYLE', 'SAMPLE_FOLLOW', 'SAMPLE_FABRIC', 'SAMPLE_WORK_ORDER'];
export const SECTIONS: Record<string, SectionHistory> = {
  merchandising: { types: ['ORDER', 'BUYER', 'WORK_ORDER', 'SAMPLE_SHEET', 'SAMPLE_STYLE', 'SAMPLE_FOLLOW', 'SAMPLE_WORK_ORDER', 'QUOTA_LINE', 'QUOTA_TARGET', 'QUOTA_ALIAS'], actions: ['MERCH_', 'ORDER_', 'GARMENT_PARTS', 'STYLE_PICTURES', 'TRACK_', 'COST_SHEET'] },
  'sample-room': { types: [...SAMPLE, 'SETTING'], imports: ['SAMPLE_SCHEDULE', 'SAMPLE_PRODUCTION', 'SAMPLE_FABRIC'] },
  cad: { actions: ['MERCH_STEP_CAD', 'CAD_', 'LAY_PLAN'] },
  technical: { actions: ['MERCH_STEP_', 'MERCH_PP', 'MERCH_SIZE_SET', 'MERCH_PRE_PRODUCTION', 'TECH'] },
  'central-planning': { types: ['PLANNING', 'LINE_PLAN', 'PRODUCTION_LOT', 'CUTTING_PLAN', 'SYSTEM_SETTING'], actions: ['GANTT_', 'CAPACITY_', 'PLANNING_', 'TA_', 'SECTION_PLAN', 'MERCH_TNA'] },
  'yarn-store': { types: ['YARN', 'YARN_COUNT', 'YARN_ISSUE', 'YARN_LOT', 'YARN_PO', 'YARN_RECEIPT', 'YARN_REQUISITION', 'YARN_RETURN'], imports: ['YARN'] },
  'greige-store': { stores: 'GREIGE' },
  'finished-fabric': { stores: 'FINISHED' },
  knitting: { types: ['KNIT', 'KNIT_JOB', 'KNIT_LINE', 'KNIT_MACHINE', 'KNIT_SHEET'], imports: ['KNIT_PROGRAM', 'SAMPLE_FABRIC'] },
  dyeing: { dyeing: ['ent', 'hold', 'plan', 'edit', 'wos', 'rowWo', 'batches', 'rev', 'rep', 'rft', 'shadeOv', 'set', 'mc'], types: ['SAMPLE_FABRIC'], imports: ['DYEING', 'SAMPLE_FABRIC'] },
  'dyeing-lab': { dyeing: ['labdip'], actions: ['MERCH_LAB_DIP'] },
  'testing-lab': { dyeing: ['tests'] },
  'fabric-quality': { dyeing: ['fqc', 'cond'] },
  cutting: { types: ['CUTTING_PLAN'], actions: ['LAY_PLAN', 'EXTRA_CUT'], steps: ['CUT', 'INPUT'] },
  printing: { actions: ['SECTION_PLAN', 'GARMENT_PARTS'], steps: ['PRINT_SEND', 'PRINT_RECEIVE'] },
  embroidery: { actions: ['SECTION_PLAN', 'GARMENT_PARTS'], steps: ['EMB_SEND', 'EMB_RECEIVE'] },
  sewing: { types: ['CartonMove', 'LINE_PLAN', 'LINE'], steps: ['SEW', 'FINISH', 'PACK', 'SHIP'], imports: ['CARTON_PLAN'] },
  quality: { types: ['QUALITY'], actions: ['QUALITY_'], imports: ['QUALITY'] },
  'floor-entry': { actions: ['QUALITY_'], steps: ['CUT', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP'] },
  ie: { types: ['IE', 'IE_BULLETIN', 'IE_OPERATION', 'KAIZEN', 'LINE'], actions: ['IE_', 'PLANNING_RECORD_'], imports: ['IE_EXCEL', 'SMV_BANK', 'CM_CHART'] },
  'mis-it': { types: ['BREAKDOWN', 'MACHINE_TYPE', 'FACTORY', 'MACHINE_PLAN'], imports: ['MACHINES'] },
  'hr-compliance': { types: ['HR_DAY', 'COMPLIANCE'], imports: ['HR_ATTENDANCE'], roles: ['HR', 'MANAGEMENT'] },
  'data-import': { types: ['FACTORY_FILES'], imports: ['FACTORY'], roles: ['PLANNING', 'MANAGEMENT', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD', 'IE'] },
};

const MONEY = /price|fob|cost|\bcm\b|cmPer|salary|wage|amount|profit|password|email/i;
/** Prices, wages and passwords are for the management only. */
export function withoutMoney(v: any): any {
  if (Array.isArray(v)) return v.map(withoutMoney); if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !MONEY.test(k)).map(([k, x]) => [k, withoutMoney(x)]));
}
