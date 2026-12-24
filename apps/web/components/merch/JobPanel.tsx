'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
import { merchandiserLines } from '../../lib/trims-common-items';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, Tabs, Text } from '../fabric/kit';
import { Badge, Button } from '../ui';
import { CostSheetForm, useCostSheet } from './CostSheet';
import './merch.css';

export const LAB_DIP: StatusMap = { NOT_STARTED: ['Not started', null], SUBMITTED: ['Submitted', 'blue'], APPROVED: ['Approved', 'green'], REJECTED: ['Rejected', 'red'], ALL_APPROVED: ['Approved', 'green'] };
export const PACKING: StatusMap = { NOT_STARTED: ['Not started', null], PREPARED: ['Prepared', 'amber'], SENT_TO_BUYER: ['Sent to buyer', 'green'] };
const PRINT = ['None', 'Print', 'Embroidery', 'Print + Embroidery'];
type Tab = 'job' | 'colour' | 'labdip' | 'trims' | 'cost';
type Trim = { id?: string; name: string; spec: string; unit: string; perPc: string; wastePct: string; requiredQty?: number; orderStatus?: string; receivedQty?: number };

export function JobPanel({ styleId, onClose, onChanged, onWorkflow }: { styleId: string; onClose: () => void; onChanged: (text: string) => void; onWorkflow: () => void }) {
  const [d, setD] = useState<any>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('job');
  const load = useCallback(async () => { try { const x = await api(`/merch/bulk/jobs/${styleId}`); if (!x?.steps) throw new Error('The ERP server is not connected'); setD(x); setError(''); } catch (e: any) { setError(e.message); } }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const saved = async (t: string) => { onChanged(t); await load(); };
  if (!d) return <SidePanel title="Job" onClose={onClose}><div className="fl-wide"><LoadError error={error} retry={load} /></div></SidePanel>;
  const props = { d, can: !!d.can?.EDIT, saved, onClose, onWorkflow, title: `${displayJobNo(d.style.order.jobNo, d.style.order.buyer?.name)} · ${d.style.styleNo}`, tabs: <div className="fl-wide"><Tabs value={tab} onChange={setTab} items={[['job', 'Job'], ['colour', 'Colour and size'], ['labdip', 'Lab dip'], ['trims', 'Trims'], ['cost', 'Cost sheet']]} /></div> };
  if (tab === 'colour') return <Colours key={d.style.breakdowns.length} {...props} />;
  if (tab === 'labdip') return <LabDips {...props} />;
  if (tab === 'trims') return <Trims key={(d.style.trimsChecklist?.lines || []).map((l: any) => `${l.id}${l.orderStatus}`).join() + (d.trimsStore?.status || '')} {...props} />;
  if (tab === 'cost') return <Cost {...props} />;
  return <Job key={d.style.quantity} {...props} />;
}
type P = { d: any; can: boolean; saved: (t: string) => Promise<void>; onClose: () => void; onWorkflow: () => void; title: string; tabs: React.ReactNode };

function Job({ d, can, saved, onClose, onWorkflow, title, tabs }: P) {
  const s = d.style, po = s.purchaseOrders || [];
  const [f, setF] = useState({ fob: String(s.fob ?? s.sourceMetadata?.fobPrice ?? s.sourceMetadata?.pricePerItem ?? ''), printEmbType: s.printEmbType || 'None', packingListStatus: s.packingListStatus || 'NOT_STARTED', qty: String(s.quantity), reason: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), revised = N(f.qty) !== s.quantity;
  const save = async () => {
    if (revised) await post(`/orders/styles/${s.id}/quantity`, { newQuantity: N(f.qty), reason: f.reason }, 'PATCH');
    await post(`/merch/bulk/jobs/${s.id}/fields`, { ...(f.fob ? { fob: N(f.fob) } : {}), printEmbType: f.printEmbType, packingListStatus: f.packingListStatus }, 'PATCH');
    await saved('Job saved');
  };
  return (
    <SidePanel title={title} onClose={onClose} onSave={can ? save : undefined} extra={<><Button type="button" onClick={onWorkflow}>Workflow</Button><Link className="nos-btn nos-btn-secondary" href={`/jobs/${encodeURIComponent(s.order.jobNo)}`}>Job 360</Link></>}>
      {tabs}
      <Facts rows={[['Buyer', s.order.buyer?.name], ['Item', s.planningItemDesc || s.itemDescription], ['Stage', d.stage], ['Line', d.line ? `${d.line.name}, ${fmtDate(d.line.start)}` : ''], ['CCD', po.map((p: any) => fmtDate(p.ccd || p.shipmentDate)).filter(Boolean)[0]], ['Order value', N(f.fob) ? `$${fmtNum(Math.round(N(f.fob) * N(f.qty)))}` : ''], ['Cost sheet FOB', d.costSheet?.fob ? `$${Number(d.costSheet.fob).toFixed(2)}` : '']]} />
      <Field label="Order qty, pcs"><Num required min={1} step={1} value={f.qty} disabled={!can} onText={set('qty')} /></Field>
      <Field label="FOB, $ per pc"><Num value={f.fob} disabled={!can} onText={set('fob')} /></Field>
      {revised && <Field label="Reason for the new quantity" wide><Text required maxLength={300} value={f.reason} onText={set('reason')} /></Field>}
      <Field label="Print / embroidery"><Pick value={f.printEmbType} disabled={!can} onText={set('printEmbType')} options={PRINT} /></Field>
      <Field label="Packing list"><Pick value={f.packingListStatus} disabled={!can} onText={set('packingListStatus')} options={Object.entries(PACKING).map(([k, v]) => [k, v[0]])} /></Field>
      {po.length > 0 && <div className="fl-wide fl-scroll"><h3 className="fb-h">Purchase orders</h3><table className="mj-table"><thead><tr><th>PO</th><th>Country</th><th className="n">Pcs</th><th className="n">CCD</th></tr></thead><tbody>{po.map((p: any) => <tr key={p.id}><td>{p.poNumber}</td><td>{p.country || p.market || ''}</td><td className="n">{fmtNum(p.totalQty)}</td><td className="n">{fmtDate(p.ccd || p.shipmentDate)}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}

/** Colour rows × size columns. A block copied from Excel can be pasted in any cell. */
function Colours({ d, can, saved, onClose, title, tabs }: P) {
  const s = d.style;
  const [sizes, setSizes] = useState<string[]>(() => { const x = [...new Set<string>(s.breakdowns.map((b: any) => b.size))]; return x.length ? x : ['XS', 'S', 'M', 'L', 'XL']; });
  const [rows, setRows] = useState<{ color: string; code: string; qty: string[] }[]>(() => {
    const colors = [...new Set<string>(s.breakdowns.map((b: any) => b.color))];
    const list = colors.map((color) => { const own = s.breakdowns.filter((b: any) => b.color === color); return { color, code: own[0]?.colorCode || '', qty: sizes.map((z) => String(own.find((b: any) => b.size === z)?.qty || '')) }; });
    return list.length ? list : [{ color: '', code: '', qty: sizes.map(() => '') }];
  });
  const rowTotal = (r: { qty: string[] }) => r.qty.reduce((a, q) => a + N(q), 0), total = rows.reduce((a, r) => a + rowTotal(r), 0), left = s.quantity - total;
  const paste = (e: React.ClipboardEvent, row: number, col: number) => {
    const block = e.clipboardData.getData('text').replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    if (block.length < 2 && block[0].length < 2) return;
    e.preventDefault();
    // col -1 = colour, -2 = code is left out of pasted blocks; sizes follow the colour name
    const next = rows.map((r) => ({ ...r, qty: [...r.qty] }));
    block.forEach((cells, i) => {
      const r = (next[row + i] ||= { color: '', code: '', qty: sizes.map(() => '') });
      cells.forEach((c, j) => { const k = col + j, t = c.trim(); if (k === -1) r.color = t; else if (k < sizes.length) r.qty[k] = t.replace(/,/g, ''); });
    });
    setRows(next);
  };
  const save = async () => { await post(`/merch/bulk/jobs/${s.id}/breakdown`, { rows: rows.flatMap((r) => r.qty.map((q, i) => ({ color: r.color, colorCode: r.code, size: sizes[i], qty: N(q) }))) }, 'PUT'); await saved('Colour and size saved'); };
  const edit = (i: number, c: Partial<{ color: string; code: string; qty: string[] }>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...c } : r)));
  return (
    <SidePanel title={title} onClose={onClose} onSave={can ? save : undefined} disabled={left !== 0}>
      {tabs}
      <div className="fl-wide mj-wide fl-scroll">
        <table className="mj-table">
          <thead><tr><th>Colour</th><th>Code</th>{sizes.map((z, i) => <th key={i}><Text aria-label={`Size ${i + 1}`} value={z} disabled={!can} onText={(v) => setSizes(sizes.map((x, j) => (j === i ? v.toUpperCase() : x)))} /></th>)}<th className="n">Total</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}><td><Text aria-label="Colour" maxLength={80} value={r.color} disabled={!can} onPaste={(e) => paste(e, i, -1)} onText={(color) => edit(i, { color })} /></td><td><Text aria-label="Colour code" maxLength={40} value={r.code} disabled={!can} onText={(code) => edit(i, { code })} /></td>{sizes.map((_, k) => <td key={k}><Num aria-label={`${r.color} ${sizes[k]}`} step={1} value={r.qty[k] ?? ''} disabled={!can} onPaste={(e) => paste(e, i, k)} onText={(v) => { const qty = [...r.qty]; qty[k] = v; edit(i, { qty }); }} /></td>)}<td className="n">{fmtNum(rowTotal(r))}</td></tr>)}</tbody>
          <tfoot><tr><td colSpan={2}>Total</td>{sizes.map((_, k) => <td key={k} className="n">{fmtNum(rows.reduce((a, r) => a + N(r.qty[k]), 0))}</td>)}<td className="n">{fmtNum(total)}</td></tr></tfoot>
        </table>
        {left !== 0 && <p className="mj-bad">{left > 0 ? `${fmtNum(left)} pcs left of ${fmtNum(s.quantity)}` : `${fmtNum(-left)} pcs over ${fmtNum(s.quantity)}`}</p>}
        {can && <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><Button type="button" size="sm" onClick={() => setRows([...rows, { color: '', code: '', qty: sizes.map(() => '') }])}>+ Colour</Button><Button type="button" size="sm" onClick={() => { setSizes([...sizes, '']); setRows(rows.map((r) => ({ ...r, qty: [...r.qty, ''] }))); }}>+ Size</Button></div>}
      </div>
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
  const [lines, setLines] = useState<Trim[]>(() => (cl?.lines.length ? cl.lines.map((l: any) => ({ ...l, spec: l.spec || '', perPc: String(Number(l.perPc)), wastePct: String(Number(l.wastePct)) })) : merchandiserLines(s.order.buyer?.name || '')));
  // The store may have changed the list of common items of this buyer.
  useEffect(() => {
    if (cl?.lines.length) return;
    const first = lines;
    api('/trims/buyer-items').then((saved) => { if (Array.isArray(saved)) setLines((now) => (now === first ? merchandiserLines(s.order.buyer?.name || '', saved) : now)); }).catch(() => undefined);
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
