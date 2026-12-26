'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
import { merchandiserLines } from '../../lib/trims-common-items';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { cellProblem, cellTotal, emptyCells, PoField, PoForm, poProblems, poTotal, toCells, toRows } from '../../lib/order-entry';
import { Facts, Field, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, Tabs, Text } from '../fabric/kit';
import { Badge, Button } from '../ui';
import { CostSheetForm, useCostSheet } from './CostSheet';
import { Pictures as PictureSet, storePictures } from '../../lib/pictures';
import { withSheet } from '../../lib/po-sheet';
import Pictures from './Pictures';
import { PoTable, SizeTable } from './OrderParts';
import { PoSheetView, sheetViews } from './PoSheet';
import type { SheetStyle } from '../../lib/po-review';
import './merch.css';

export const LAB_DIP: StatusMap = { NOT_STARTED: ['Not started', null], SUBMITTED: ['Submitted', 'blue'], APPROVED: ['Approved', 'green'], REJECTED: ['Rejected', 'red'], ALL_APPROVED: ['Approved', 'green'] };
export const PACKING: StatusMap = { NOT_STARTED: ['Not started', null], PREPARED: ['Prepared', 'amber'], SENT_TO_BUYER: ['Sent to buyer', 'green'] };
/** Empty for a job that came from the factory's reports without a picture. */
export const PICTURE: StatusMap = { FRONT_DUE: ['Front due', 'amber'], BACK_DUE: ['Back due', 'amber'], ADDED: ['Added', 'green'] };
const PRINT = ['None', 'Print', 'Embroidery', 'Print + Embroidery'];
type Tab = 'job' | 'po' | 'sheet' | 'colour' | 'labdip' | 'trims' | 'cost';
type Trim = { id?: string; name: string; spec: string; unit: string; perPc: string; wastePct: string; requiredQty?: number; orderStatus?: string; receivedQty?: number };

export function JobPanel({ styleId, onClose, onChanged, onWorkflow }: { styleId: string; onClose: () => void; onChanged: (text: string) => void; onWorkflow: () => void }) {
  const [d, setD] = useState<any>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('job');
  const load = useCallback(async () => { try { const x = await api(`/merch/bulk/jobs/${styleId}`); if (!x?.steps) throw new Error('The ERP server is not connected'); setD(x); setError(''); } catch (e: any) { setError(e.message); } }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const saved = async (t: string) => { onChanged(t); await load(); };
  if (!d) return <SidePanel title="Job" onClose={onClose}><div className="fl-wide"><LoadError error={error} retry={load} /></div></SidePanel>;
  const sheets: SheetStyle[] = [{ styleNo: d.style.styleNo, sheet: d.style.sourceMetadata?.sheet, pos: (d.style.purchaseOrders || []).map((p: any) => ({ key: p.id, poNumber: p.poNumber, qty: p.totalQty, sheet: p.sourceMetadata?.sheet, deliveries: p.deliveries })) }];
  const props = { d, can: !!d.can?.EDIT, saved, onClose, onWorkflow, title: `${displayJobNo(d.style.order.jobNo, d.style.order.buyer?.name)} · ${d.style.styleNo}`, tabs: <div className="fl-wide"><Tabs value={tab} onChange={setTab} items={[['job', 'Job'], ['po', 'POs'], ...(sheetViews(sheets).length ? [['sheet', 'Buyer sheet'] as [Tab, string]] : []), ['colour', 'Colour and size'], ['labdip', 'Lab dip'], ['trims', 'Trims'], ['cost', 'Cost sheet']]} /></div> };
  const pos = (d.style.purchaseOrders || []).map((p: any) => `${p.id}${p.totalQty}${p.ccd}`).join();
  if (tab === 'po') return <Pos key={pos} {...props} />;
  if (tab === 'sheet') return <SidePanel title={props.title} onClose={onClose}>{props.tabs}<div className="fl-wide mj-wide"><PoSheetView styles={sheets} /></div></SidePanel>;
  if (tab === 'colour') return <Colours key={pos} {...props} />;
  if (tab === 'labdip') return <LabDips {...props} />;
  if (tab === 'trims') return <Trims key={(d.style.trimsChecklist?.lines || []).map((l: any) => `${l.id}${l.orderStatus}`).join() + (d.trimsStore?.status || '')} {...props} />;
  if (tab === 'cost') return <Cost {...props} />;
  return <Job key={d.style.quantity} {...props} onPos={() => setTab('po')} />;
}
type P = { d: any; can: boolean; saved: (t: string) => Promise<void>; onClose: () => void; onWorkflow: () => void; title: string; tabs: React.ReactNode };

function Job({ d, can, saved, onClose, onWorkflow, title, tabs, onPos }: P & { onPos: () => void }) {
  const s = d.style, po = s.purchaseOrders || [];
  const [f, setF] = useState({ fob: String(s.fob ?? s.sourceMetadata?.fobPrice ?? s.sourceMetadata?.pricePerItem ?? ''), printEmbType: s.printEmbType || 'None', packingListStatus: s.packingListStatus || 'NOT_STARTED', qty: String(s.quantity), reason: '' });
  const first: PictureSet = { front: s.imageUrl || undefined, back: s.backImageUrl || undefined, backPrint: !!s.backPrint }, [pics, setPics] = useState(first);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), revised = N(f.qty) !== s.quantity;
  const save = async () => {
    if (revised) await post(`/orders/styles/${s.id}/quantity`, { newQuantity: N(f.qty), reason: f.reason }, 'PATCH');
    await post(`/merch/bulk/jobs/${s.id}/fields`, { ...(f.fob ? { fob: N(f.fob) } : {}), printEmbType: f.printEmbType, packingListStatus: f.packingListStatus }, 'PATCH');
    if (pics.front !== first.front || pics.back !== first.back || !!pics.backPrint !== first.backPrint) { const p = await storePictures(pics); setPics(p); await post(`/orders/styles/${s.id}/pictures`, { front: p.front || null, back: p.back || null, backPrint: !!p.backPrint }, 'PATCH'); }
    await saved('Job saved');
  };
  return (
    <SidePanel title={title} onClose={onClose} onSave={can ? save : undefined} extra={<><Button type="button" onClick={onWorkflow}>Workflow</Button><Link className="nos-btn nos-btn-secondary" href={`/jobs/${encodeURIComponent(s.order.jobNo)}`}>Job 360</Link></>}>
      {tabs}
      <Facts rows={[['Buyer', s.order.buyer?.name], ['Item', s.planningItemDesc || s.itemDescription], ['Stage', d.stage], ['Line', d.line ? `${d.line.name}, ${fmtDate(d.line.start)}` : ''], ['CCD', po.map((p: any) => fmtDate(p.ccd || p.shipmentDate)).filter(Boolean)[0]], ['Order value', N(f.fob) ? `$${fmtNum(Math.round(N(f.fob) * N(f.qty)))}` : ''], ['Cost sheet FOB', d.costSheet?.fob ? `$${Number(d.costSheet.fob).toFixed(2)}` : '']]} />
      <div className="fl-wide"><Pictures value={pics} onChange={setPics} disabled={!can} /></div>
      {/* With POs the quantity is their sum, so it is changed there. */}
      {po.length ? <Field label="Order qty, pcs"><span className="mj-qty"><b>{fmtNum(s.quantity)}</b>{can && <Button type="button" size="sm" onClick={onPos}>Change POs</Button>}</span></Field> : <Field label="Order qty, pcs"><Num required min={1} step={1} value={f.qty} disabled={!can} onText={set('qty')} /></Field>}
      <Field label="FOB, $ per pc"><Num value={f.fob} disabled={!can} onText={set('fob')} /></Field>
      {revised && <Field label="Reason for the new quantity" wide><Text required maxLength={300} value={f.reason} onText={set('reason')} /></Field>}
      <Field label="Print / embroidery"><Pick value={f.printEmbType} disabled={!can} onText={set('printEmbType')} options={PRINT} /></Field>
      <Field label="Packing list"><Pick value={f.packingListStatus} disabled={!can} onText={set('packingListStatus')} options={Object.entries(PACKING).map(([k, v]) => [k, v[0]])} /></Field>
      {po.length > 0 && <div className="fl-wide fl-scroll"><h3 className="fb-h">Purchase orders</h3><table className="mj-table"><thead><tr><th>PO</th><th>Destination</th><th className="n">Pcs</th><th className="n">CCD</th></tr></thead><tbody>{po.map((p: any) => <tr key={p.id}><td>{p.poNumber}</td><td>{p.destination || p.market || ''}</td><td className="n">{fmtNum(p.totalQty)}</td><td className="n">{fmtDate(p.ccd || p.shipmentDate)}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}

const day = (v: unknown) => (v ? String(v).slice(0, 10) : '');
const WHAT: Record<string, string> = { ADDED: 'added', REMOVED: 'cancelled', NUMBER: 'number', QTY: 'pcs', CCD: 'CCD', DESTINATION: 'destination' };
type PoRow = Pick<PoForm, PoField> & { key: string; id?: string };
let extra = 0;
/** The buyer adds, changes or cancels a PO. The order quantity follows the list. */
function Pos({ d, can, saved, onClose, title, tabs }: P) {
  const s = d.style, start: PoRow[] = s.purchaseOrders.map((p: any) => ({ key: p.id, id: p.id, poNumber: p.poNumber, qty: String(p.totalQty), ccd: day(p.ccd || p.shipmentDate), destination: p.destination || p.market || '' }));
  const blank = (): PoRow => ({ key: `n${++extra}`, poNumber: '', qty: '', ccd: '', destination: '' });
  const [pos, setPos] = useState<PoRow[]>(start.length ? start : [blank()]), [reason, setReason] = useState('');
  const text = (l: PoRow[]) => l.map((p) => [p.id, p.poNumber.trim(), N(p.qty), p.ccd, p.destination.trim()].join('|')).join('\n'), changed = text(pos) !== text(start), total = poTotal(pos), wrong = changed ? poProblems(pos) : [];
  const history: { at: string; by: string | null; reason: string; changes: { po: string; what: string; from: any; to: any }[] }[] = [...(s.sourceMetadata?.poHistory || [])].reverse(), show = (what: string, v: any) => (v === null ? '—' : what === 'CCD' ? fmtDate(v) : typeof v === 'number' ? fmtNum(v) : v);
  const save = async () => { await post(`/orders/styles/${s.id}/pos`, { reason, pos: pos.map((p) => { const old = s.purchaseOrders.find((o: any) => o.id === p.id); return { ...(p.id ? { id: p.id } : {}), poNumber: p.poNumber.trim(), totalQty: N(p.qty), ccd: p.ccd, destination: old && !old.destination && p.destination === old.market ? '' : p.destination.trim() }; }) }, 'PUT'); await saved('POs saved'); };
  return (
    <SidePanel title={title} onClose={onClose} onSave={can ? save : undefined} disabled={!changed || wrong.length > 0}>
      {tabs}
      <div className="fl-wide mj-wide"><PoTable pos={pos} onChange={setPos} blank={blank} can={can} />
        {wrong.length > 0 ? <p className="mj-bad">{wrong.slice(0, 3).join(' · ')}</p> : changed && total !== s.quantity && <p className="mj-warn">Order qty {fmtNum(s.quantity)} → {fmtNum(total)} pcs</p>}</div>
      {changed && start.length > 0 && <Field label="Reason" wide><Text required maxLength={300} value={reason} onText={setReason} /></Field>}
      {history.length > 0 && <div className="fl-wide fl-scroll"><h3 className="fb-h">Changes</h3><table className="mj-table"><thead><tr><th>Date</th><th>PO</th><th>Change</th><th>Reason</th></tr></thead><tbody>{history.flatMap((h, i) => h.changes.map((c, k) => <tr key={`${i}-${k}`}><td>{fmtDate(h.at)}</td><td>{c.po}</td><td>{WHAT[c.what] || c.what}: {show(c.what, c.from)} → {show(c.what, c.to)}</td><td>{h.reason}{h.by ? ` · ${h.by}` : ''}</td></tr>))}</tbody></table></div>}
    </SidePanel>
  );
}

/** Colour × size of the job, or of one of its POs. */
function Colours({ d, can, saved, onClose, title, tabs }: P) {
  const s = d.style, pos: any[] = s.purchaseOrders || [], [po, setPo] = useState(''), one = pos.find((p) => p.id === po), of = one ? one.totalQty : s.quantity;
  const rowsOf = (id: string) => { const l = id ? pos.find((p) => p.id === id).breakdowns : s.breakdowns; return l.length || !s.breakdowns.length ? toCells(l) : emptyCells(toCells(s.breakdowns).sizes); }, [cells, setCells] = useState(() => rowsOf(''));
  const wrong = cellProblem(cells);
  const save = async () => { await post(`/merch/bulk/jobs/${s.id}/breakdown`, { rows: toRows(cells).map((r) => ({ ...r, colorCode: r.colorCode || '' })), ...(po ? { poId: po } : {}) }, 'PUT'); await saved('Colour and size saved'); };
  return (
    <SidePanel title={title} onClose={onClose} onSave={can ? save : undefined} disabled={cellTotal(cells) !== of || Boolean(wrong)}>
      {tabs}
      {pos.length > 1 && <Field label="For"><Pick value={po} onText={(v) => { setPo(v); setCells(rowsOf(v)); }} empty={`Whole job, ${fmtNum(s.quantity)} pcs`} options={pos.map((p) => [p.id, `${p.poNumber}, ${fmtNum(p.totalQty)} pcs${p.breakdowns.length ? ' ✓' : ''}`])} /></Field>}
      <div className="fl-wide mj-wide"><SizeTable key={po} cells={cells} onChange={setCells} can={can} of={of} />{wrong && <p className="mj-bad">{wrong}</p>}{!cellTotal(cells) && <p>{fmtNum(of)} pcs to divide</p>}</div>
    </SidePanel>
  );
}

function LabDips({ d, can, saved, onClose, title, tabs }: P) {
  const s = d.style, colors = [...new Set<string>(s.breakdowns.map((b: any) => b.color))], [error, setError] = useState('');
  const send = async (color: string, status: string) => { try { await post(`/merch/bulk/jobs/${s.id}/lab-dips/${encodeURIComponent(color)}`, { status }, 'PATCH'); setError(''); await saved('Lab dip saved'); } catch (e: any) { setError(e.message); } };
  return (
    <SidePanel title={title} onClose={onClose}>
      {tabs}
      <div className="fl-wide">
        {error && <p className="mj-bad">{error}</p>}
        {colors.length ? <table className="mj-table"><thead><tr><th>Colour</th><th className="n">Pcs</th><th className="n">Sent</th><th>Status</th></tr></thead><tbody>{colors.map((c) => {
          const l = s.labDips.find((x: any) => x.color === c), st = l?.status || 'NOT_STARTED';
          return <tr key={c}><td>{c}</td><td className="n">{fmtNum(s.breakdowns.filter((b: any) => b.color === c).reduce((a: number, b: any) => a + b.qty, 0))}</td><td className="n">{l?.rounds || 0}</td><td>{can ? <Pick aria-label={`Lab dip ${c}`} value={st} onText={(v) => send(c, v)} options={['NOT_STARTED', 'SUBMITTED', 'APPROVED', 'REJECTED'].map((k) => [k, LAB_DIP[k][0]])} /> : <Status map={LAB_DIP} value={st} />}</td></tr>;
        })}</tbody></table> : <p>No colours in this job</p>}
      </div>
    </SidePanel>
  );
}

function Trims({ d, can, saved, onClose, title, tabs }: P) {
  const s = d.style, cl = s.trimsChecklist, store = d.trimsStore, sentBack = store?.status === 'REVIEW_REQUESTED', ordered = !sentBack && !!cl?.lines.some((l: any) => l.orderStatus === 'ORDERED'), ready = cl?.status === 'READY';
  const [edit, setEdit] = useState(!cl || !ready || sentBack), [error, setError] = useState('');
  const [lines, setLines] = useState<Trim[]>(() => (cl?.lines.length ? cl.lines.map((l: any) => ({ ...l, spec: l.spec || '', perPc: String(Number(l.perPc)), wastePct: String(Number(l.wastePct)) })) : withSheet(merchandiserLines(s.order.buyer?.name || ''), s.sourceMetadata?.sheet)));
  // The store may have changed the list of common items of this buyer.
  useEffect(() => {
    if (cl?.lines.length) return;
    const first = lines;
    api('/trims/buyer-items').then((saved) => { if (Array.isArray(saved)) setLines((now) => (now === first ? withSheet(merchandiserLines(s.order.buyer?.name || '', saved), s.sourceMetadata?.sheet) : now)); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = (i: number, c: Partial<Trim>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...c } : l)));
  const base = `/merch/bulk/jobs/${s.id}/checklist`;
  const save = async () => { await post(base, { lines: lines.filter((l) => l.name.trim()).map((l) => ({ id: l.id, name: l.name, spec: l.spec, unit: l.unit, perPc: N(l.perPc), wastePct: N(l.wastePct) })) }, 'PUT'); await post(`${base}/ready`); await saved('Trims list saved'); };
  const run = async (label: string, path: string, body: unknown, method: string) => { try { await post(path, body, method); setError(''); await saved(label); } catch (e: any) { setError(e.message); } };
  const editing = can && edit && !ordered;
  return (
    <SidePanel title={title} onClose={onClose} onSave={editing ? save : undefined} extra={!editing && can && <>{!ordered && <Button type="button" onClick={() => setEdit(true)}>Edit list</Button>}{cl?.lines.some((l: any) => l.orderStatus !== 'ORDERED') && <Button type="button" variant="primary" onClick={() => run('Trims ordered', `${base}/order-all`, {}, 'POST')}>Mark all ordered</Button>}</>}>
      {tabs}
      <div className="fl-wide mj-wide fl-scroll">
        {error && <p className="mj-bad">{error}</p>}
        {store && <p className={sentBack ? 'mj-bad' : undefined}>{sentBack ? `Sent back by the store: ${store.note || ''}` : `Store: ${store.status === 'ACCEPTED' ? 'accepted' : 'not accepted yet'} · ${fmtNum(store.inHouse)} of ${fmtNum(store.items)} items in-house`}</p>}
        <table className="mj-table">
          <thead><tr><th>Item</th><th>Details</th><th>Unit</th><th className="n">Per pc</th><th className="n">Extra %</th><th className="n">Required</th>{!editing && <><th className="n">Received</th><th>Order</th></>}{editing && <th />}</tr></thead>
          <tbody>{lines.map((l, i) => editing ? <tr key={i}>
            <td><Text aria-label="Item" maxLength={120} value={l.name} onText={(name) => set(i, { name })} /></td><td><Text aria-label="Details" maxLength={200} value={l.spec} onText={(spec) => set(i, { spec })} /></td><td><Pick aria-label="Unit" value={l.unit} onText={(unit) => set(i, { unit })} options={[...new Set(['pcs', 'm', 'yds', 'cone', 'kg', 'set', l.unit])]} /></td><td><Num aria-label="Per piece" value={l.perPc} onText={(perPc) => set(i, { perPc })} /></td><td><Num aria-label="Extra %" value={l.wastePct} onText={(wastePct) => set(i, { wastePct })} /></td><td className="n">{fmtNum(Math.ceil(s.quantity * N(l.perPc) * (1 + N(l.wastePct) / 100)))}</td><td><Button type="button" size="sm" variant="quiet" aria-label={`Remove ${l.name}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>✕</Button></td>
          </tr> : <tr key={l.id || i}><td>{l.name}</td><td>{l.spec}</td><td>{l.unit}</td><td className="n">{N(l.perPc)}</td><td className="n">{N(l.wastePct)}</td><td className="n">{fmtNum(N(l.requiredQty))}</td><td className="n">{N(l.receivedQty) ? fmtNum(N(l.receivedQty)) : ''}</td><td>{can && ready && !N(l.receivedQty) ? <Button type="button" size="sm" variant={l.orderStatus === 'ORDERED' ? 'quiet' : 'secondary'} onClick={() => run('Saved', `/merch/bulk/checklist-lines/${l.id}/order`, { status: l.orderStatus === 'ORDERED' ? 'NOT_ORDERED' : 'ORDERED' }, 'PATCH')}>{l.orderStatus === 'ORDERED' ? 'Ordered ✓' : 'Mark ordered'}</Button> : l.orderStatus === 'ORDERED' ? <Badge tone="done">Ordered</Badge> : <Badge tone="quiet">Not ordered</Badge>}</td></tr>)}</tbody>
        </table>
        {editing && <div style={{ marginTop: 8 }}><Button type="button" size="sm" onClick={() => setLines([...lines, { name: '', spec: '', unit: 'pcs', perPc: '1', wastePct: '3' }])}>+ Item</Button></div>}
      </div>
    </SidePanel>
  );
}

function Cost({ d, can, saved, onClose, title, tabs }: P) {
  const start = useMemo(() => (d.stepData?.CAD?.parts || []).map((p: any) => ({ d: [p.part, p.fabric, p.gsm && `${p.gsm} GSM`].filter(Boolean).join(' '), cons: String(p.consKgDz || '') })), [d]);
  const sheet = useCostSheet(d.style.id, start);
  return (
    <SidePanel title={title} onClose={onClose} onSave={can && sheet.v ? async () => { await sheet.save(true); await saved('Cost sheet submitted'); } : undefined} saveLabel="Submit"
      extra={can && <Button type="button" onClick={() => sheet.save(false).then(() => saved('Draft saved'))}>Save draft</Button>}>
      {tabs}
      <CostSheetForm sheet={sheet} can={can} />
    </SidePanel>
  );
}
