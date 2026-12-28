import type { Track } from '../../lib/sample-track';
import type { StatusMap } from '../fabric/kit';

export type Sheet = {
  id: string; sheetNo: string; kind: string; round: number; status: string; returnReason: string | null; requiredDate: string | null; plannedDelivery: string | null; tna: Record<string, { s?: string; e?: string }> | null;
  fabric: string[][] | null; instructions: string | null; qty: number; colors: { color: string; qty: number }[]; sentAt: string | null; sentQty: number | null; sentRef: string | null; result: string | null; resultAt: string | null; comments: string | null;
  makeStage: string; sewnQty: number; sewnOn: string | null; place: string | null; delayReason: string | null; makeNote: string | null; track: Track | null; labDipStatus: string; trimsStatus: string; yarnReqStatus: string; costingStatus: string; fob: number | null;
};
export type JobFile = { id: string; kind: string; name: string; size: number };
export type SampleRow = {
  id: string; buyerId: string; buyer: string; subBrand: string | null; styleNo: string; styleName: string | null; season: string | null; rounds: string[]; techPackDate: string | null; requiredDate: string | null; designer: string | null; designDoneAt: string | null;
  decision: string | null; decisionQty: number | null; decisionNote: string | null; decidedAt: string | null; styleId: string | null; jobNo: string | null; orderQty: number | null; ppWaived: string | null; merchandiserId: string | null; merchandiser: string | null; back: string | null;
  stage: string; kind: string | null; state: string | null; next: string; dueDate: string | null; sheets: Sheet[]; files: JobFile[];
  can: { merch: boolean; make: boolean; plan: boolean; room: boolean; file: boolean };
};

export const STAGE: StatusMap = {
  DESIGN: ['Design', 'blue'], PROTO: ['Proto', 'blue'], SALESMAN: ['SMS', 'blue'], DECISION: ['Buyer decision', 'amber'], WAITING_PO: ['Waiting for PO', 'amber'], FIT_SAMPLE: ['Fit sample', 'blue'], PP_SAMPLE: ['PP sample', 'blue'], APPROVED: ['PP approved', 'green'], DROPPED: ['Dropped', 'red'],
};
export const OPEN_STAGES = ['DESIGN', 'PROTO', 'SALESMAN', 'DECISION', 'WAITING_PO', 'FIT_SAMPLE', 'PP_SAMPLE'];
export const STATE: StatusMap = {
  TO_ORDER: ['To order', 'amber'], PLANNING: ['With Planning', 'amber'], RETURNED: ['Returned', 'red'], MAKING: ['In sample room', 'blue'], WITH_BUYER: ['With buyer', 'amber'], REVISE: ['Remake', 'red'], APPROVED: ['Approved', 'green'],
};
/** What is taken back, in the words of the button's question. */
export const BACK: Record<string, string> = { DECISION: "Buyer's decision", RESULT: "Buyer's answer", SENT: 'Sent to buyer', DATES: 'Approved dates', ORDER: 'Sample order', DESIGN: 'Design done' };
export const LAB_DIP: StatusMap = { NOT_STARTED: ['Not started', null], SUBMITTED: ['With buyer', 'blue'], APPROVED: ['Approved', 'green'], REJECTED: ['Rejected', 'red'], NOT_NEEDED: ['Not needed', null] };
export const TRIMS: StatusMap = { NOT_STARTED: ['Not started', null], ORDERED: ['Ordered', 'blue'], PARTLY_IN_HOUSE: ['Partial in-house', 'amber'], IN_HOUSE: ['In-house', 'green'], NOT_NEEDED: ['Not needed', null] };
export const YARN: StatusMap = { NOT_STARTED: ['Not started', null], SENT_TO_PURCHASE: ['Requested', 'blue'], IN_HOUSE: ['In-house', 'green'], NOT_NEEDED: ['Not needed', null] };
export const KIND: Record<string, string> = { Proto: 'Proto', SMS: 'SMS', Fit: 'Fit', PP: 'PP' };
/** The samples a style starts with: Bestseller styles are sampled before the order, every other buyer gets the fit sample after it. Same rule: apps/api/src/merch/sample-tracking.rules.ts. */
export const defaultRounds = (buyer: string | undefined) => (['ONLY', 'ONL', 'ONLYSONS', 'ONS', 'NAMEIT', 'NMT'].includes(String(buyer || '').toUpperCase().replace(/^(BS|GBX|UTG)\s*-\s*/, '').replace(/[^A-Z0-9]/g, '')) ? ['Proto', 'SMS'] : ['Fit']);
/** Papers the buyer has approved: page Merchandising > Submit Docs, and Job 360. */
export const APPROVED_KIND: [string, string][] = [['MMC', 'MMC'], ['ARTWORK', 'Artwork'], ['PP_COMMENTS', 'PP comments'], ['APPROVED_OTHER', 'Other document']];
export const FILE_KIND: [string, string][] = [['TECH_PACK', 'Tech pack'], ['ARTWORK', 'Artwork'], ['MEASUREMENT', 'Measurement sheet'], ['BUYER_COMMENTS', 'Buyer comments'], ['SIZE_SET', 'Size set report'], ['PATTERN', 'Pattern'], ['MARKER', 'Marker'], ['OTHER', 'Other']];
/** Reports that the sections add to a job in Job 360 and on their own forms. */
export const REPORT_KIND: [string, string][] = [['TEST_REPORT', 'Test report'], ['LAB_DIP_REPORT', 'Lab dip report'], ['FABRIC_REPORT', 'Fabric report'], ['INSPECTION_REPORT', 'Inspection report'], ['PP_MEETING_REPORT', 'PP meeting report'], ['TRIMS_REPORT', 'Trims check report']];
export const TNA = ['Knitting', 'Dyeing', 'AOP', 'Cutting', 'Print', 'Embroidery', 'Sewing'];
export const newestSheet = (d: SampleRow) => (d.kind ? d.sheets.filter((s) => s.kind.split(' + ').includes(d.kind!)).sort((a, b) => b.round - a.round)[0] || null : null);
