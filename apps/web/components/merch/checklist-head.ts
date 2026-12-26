import type { BomHead } from '../../lib/checklist';
import { displayJobNo } from '../../lib/display';
import { fmtDate } from '../../lib/format';

const uniq = (l: unknown[]) => [...new Set(l.map((x) => String(x ?? '').trim()).filter(Boolean))];
/** The head of the checklist, from the job itself: nothing of it is typed again. */
export function headOf(d: any): BomHead {
  const s = d.style, pos: any[] = s.purchaseOrders ?? [], parts: any[] = d.stepData?.CAD?.parts?.length ? d.stepData.CAD.parts : s.sourceMetadata?.sheet?.fabrics ?? [];
  const nos = uniq(pos.map((p) => p.poNumber));
  return {
    buyer: s.order.buyer?.name || '', job: displayJobNo(s.order.jobNo, s.order.buyer?.name), style: s.styleNo || '', styleName: s.itemDescription || '', garment: s.planningItemDesc && s.planningItemDesc !== s.itemDescription ? s.planningItemDesc : '',
    po: nos.length > 6 ? `${nos.slice(0, 6).join(', ')} +${nos.length - 6}` : nos.join(', '), fabric: uniq(parts.map((p) => [p.fabric, p.comp || p.composition, p.gsm && `${p.gsm} GSM`].filter(Boolean).join(' '))).join('; ').slice(0, 300),
    print: s.printEmbType && s.printEmbType !== 'None' ? [s.printEmbType, s.printEmbDesc].filter(Boolean).join(', ') : '', ship: fmtDate(pos.map((p) => p.ccd || p.shipmentDate).filter(Boolean).sort()[0]) || '',
    merchandiser: d.merchandiser || '', updated: String(s.trimsChecklist?.updatedAt || new Date().toISOString()).slice(0, 10),
  };
}
