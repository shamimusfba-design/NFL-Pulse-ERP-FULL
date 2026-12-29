/** Which tasks close by themselves, pure rules. */
import { APPROVAL_TITLE, CHECKLIST_TITLE, OLD_TNA_TITLE, RELEASE_TITLE, STEP_TASK_TITLE } from '../merch/merch.rules';
import type { Actuals } from '../planning-records/actuals.rules';

export type TaskKind = { title: string; module: string; entityType: string; flowKey?: string | null };
const STARTS = [...Object.values(STEP_TASK_TITLE).map((t) => `${t}:`), 'Returned by Planning (', 'Accept trims list', 'Trims list sent back', 'Review / approve T&A', ...Object.values(APPROVAL_TITLE).map((t) => `${t}:`), `${CHECKLIST_TITLE}:`, `${RELEASE_TITLE}:`, `${OLD_TNA_TITLE}:`];
const MERCH = ['MERCH_BULK', 'MERCH_SAMPLE'];
/** A merchandiser of both sides does the work of both, the head of all. */
export const workRoles = (roles: string[]) => [...new Set([...roles, ...(roles.some((r) => ['MERCH_BOTH', 'MERCH_HEAD'].includes(r)) ? [...MERCH, 'MERCH_BOTH'] : [])])];
export type Owned = { ownerUserId: string | null; ownerRoleCode: string | null };
/** The work on this user's own list. A job's merchandising work is only on the list of its merchandiser, and of the head. */
export const isOwn = (a: { id: string; roles: string[] }, t: Owned) => t.ownerUserId === a.id || (!!t.ownerRoleCode && workRoles(a.roles).includes(t.ownerRoleCode) && (!t.ownerUserId || !t.ownerRoleCode.startsWith('MERCH_') || a.roles.includes('MERCH_HEAD')));
/** The dated tasks of an approved T&A: what the floor and the stores must have done. */
const SECTION: [start: string, done: (a: Actuals) => boolean][] = [
  ['Complete Knitting for ', (a) => !!a.knitting?.done], ['Complete Dyeing & Finishing for ', (a) => !!a.dyeing?.done], ['Ensure Trims In-house for ', (a) => !!a.trims?.done],
  ['Complete File Handover', (a) => !!a.file?.done], ['Complete Test Cutting', (a) => !!a.testCutting?.done], ['Start & Complete Bulk Cutting for ', (a) => !!a.cutting?.done],
  ['Complete Printing for ', (a) => !!a.printing?.done], ['Complete Embroidery for ', (a) => !!a.embroidery?.done], ['Start Sewing Line Loading for ', (a) => !!(a.sewing?.start || a.sewing?.done)],
  ['Complete Packing & Final Inspection for ', (a) => !!a.exFactory?.done || (!!a.finishing?.done && !!a.final?.done)],
];
const sectionOf = (t: TaskKind) => (t.entityType === 'STYLE' && !t.flowKey ? SECTION.find(([start]) => t.title.startsWith(start)) : undefined);
export const SECTION_TITLES = SECTION.map(([start]) => start);
/** The entries of the departments say that this dated task is done. */
export const sectionDone = (t: TaskKind, a: Actuals) => !!sectionOf(t)?.[1](a);
/** Saving the work closes such a task, so closing it by hand needs a reason. */
export const closesItself = (t: TaskKind) => !!t.flowKey || !!sectionOf(t) || ['CAD', 'IE', 'SAMPLE', 'CUTTING_FABRIC', 'ACCOUNTS'].includes(t.module) || ['KNIT_JOB', 'YARN_REQUISITION'].includes(t.entityType) || STARTS.some((s) => t.title.startsWith(s));
