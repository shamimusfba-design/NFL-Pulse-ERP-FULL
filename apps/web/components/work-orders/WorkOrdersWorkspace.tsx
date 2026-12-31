'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '../../lib/api';
import { jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { filterQuality, QualityFilter, startFilter } from '../../lib/quality';
import { amountOf, DELIVERY, Kind, KIND, KINDS, Line, orderQty, PAYMENTS, Sheet, SheetJob, TERMS, totals, unitOf } from '../../lib/work-sheet';
import { Field, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { type StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import '../merch/merch.css';
import './work-orders.css';

type Row = { id: string; no: string; kind: Kind; status: string; revision: number; supplier: string; buyer: string; jobNo: string; styleNo: string; merchandiser: string | null; ccd: string | null; items: string; lines: number; qty: number | null; unit: string; amount: number; currency: 'BDT' | 'USD'; issueDate: string; closeDate: string; by: string };
type Supplier = Partial<{ [K in 'supplier' | 'address' | 'contact' | 'payment' | 'delivery' | 'currency' | 'per']: Sheet[K] }>;
type Data = { makes: Kind[]; suppliers: Partial<Record<Kind, Supplier[]>>; rows: Row[] };
type Saved = { id: string; no: string; kind: Kind; status: string; revision: number; updatedAt: string; can: boolean; cancelReason: string | null; sheet: Sheet };
type Prefill = { jobs: SheetJob[]; supplier: string; lines: (Line & { pick: boolean; on: string })[] };
/** A line while it is being typed: numbers stay text, `pick` says whether it goes on the sheet. */
type Edit = Omit<Line, 'qty' | 'extra' | 'finish' | 'rolls' | 'price'> & Record<'qty' | 'extra' | 'finish' | 'rolls' | 'price', string> & { pick: boolean; on: string };
type Start = { kind: Kind; styles?: string; dyeing?: string };

const STATUS: StatusMap = { DRAFT: ['Draft', 'amber'], ISSUED: ['Issued', 'green'], CANCELLED: ['Cancelled', null] }, SIGN = { USD: '$', BDT: '৳' };
const asKind = (v: string | null) => (KINDS.includes(v as Kind) ? (v as Kind) : null), money = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 }), t = (v: number) => (v ? String(v) : '');
const toEdit = (l: Line & { pick?: boolean; on?: string }): Edit => ({ ...l, qty: t(l.qty), extra: t(l.extra), finish: t(l.finish), rolls: t(l.rolls), price: t(l.price), pick: l.pick ?? true, on: l.on || '' });
const toLine = ({ pick: _pick, on: _on, ...l }: Edit): Line => ({ ...l, qty: N(l.qty), extra: N(l.extra), finish: N(l.finish), rolls: N(l.rolls), price: N(l.price) });
const COLUMNS: GridColumn<Row>[] = [
  { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 130, value: (r) => r.jobNo }, { key: 'no', header: 'Work order', width: 130, value: (r) => `${r.no}${r.revision ? ` R${r.revision}` : ''}` }, { key: 'kind', header: 'Type', width: 140, value: (r) => KIND[r.kind].name },
  { key: 'supplier', header: 'Supplier', width: 180, value: (r) => r.supplier }, { key: 'items', header: 'Items', width: 220, value: (r) => r.items }, { key: 'qty', header: 'Quantity', width: 105, numeric: true, value: (r) => r.qty, render: (r) => (r.qty === null ? `${r.lines} items` : `${fmtNum(r.qty)} ${r.unit}`) },
  { key: 'amount', header: 'Amount', width: 110, numeric: true, value: (r) => r.amount, render: (r) => (r.amount ? `${SIGN[r.currency]} ${money(r.amount)}` : '') }, { key: 'issueDate', header: 'Date', width: 100, value: (r) => fmtDate(r.issueDate) }, { key: 'closeDate', header: 'Delivery by', width: 105, value: (r) => fmtDate(r.closeDate) },
  { key: 'status', header: 'Status', width: 110, value: (r) => statusText(STATUS, r.status), render: (r) => <Status map={STATUS} value={r.status} /> }, { key: 'by', header: 'Made by', width: 130, value: (r) => r.by },
];

/** Work order sheets for suppliers. ?new=TRIMS&styles=… opens a new one for a job, ?new=DYEING&from=… one of the dyeing desk, ?kind=… one type. */
export default function WorkOrdersWorkspace() { const kind = useSearchParams().get('kind'); return <Shell title="Work Orders"><ToastProvider><Workspace key={kind} /></ToastProvider></Shell>; }

function Workspace() {
  const { show: toast } = useToast(), { data, ready, error, load } = useLists({ d: '/work-orders' }), d: Data | undefined = data.d;
  const [tab, setTab] = useState<Kind | 'ALL'>('ALL'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<Start | string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search), start = asKind(q.get('new')); setTab(asKind(q.get('kind')) || start || 'ALL');
    if (start) { setOpen({ kind: start, styles: q.get('styles') || undefined, dyeing: q.get('from') || undefined }); window.history.replaceState(null, '', window.location.pathname); } else if (q.get('id')) setOpen(q.get('id'));
  }, []);
  const found = useMemo(() => filterQuality(d?.rows || [], filter), [d, filter]), close = useCallback(() => setOpen(null), []);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const of = (k: Kind | 'ALL') => (k === 'ALL' ? found : found.filter((r) => r.kind === k)), canNew = tab === 'ALL' ? d.makes.length > 0 : d.makes.includes(tab);
  const done = (id: string, text: string) => { toast(text); load(); setOpen(id); };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs<Kind | 'ALL'> value={tab} onChange={setTab} items={[['ALL', 'All', found.length], ...KINDS.map((k): [Kind, string, number] => [k, KIND[k].name, of(k).length])]} /><span className="spacer" />{canNew && <Button variant="primary" onClick={() => setOpen({ kind: tab === 'ALL' ? d.makes[0] : tab })}>+ Work order</Button>}</Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint="Job, style or buyer"><Selects pool={d.rows} filter={filter} setFilter={setFilter} extra={[]} /></FilterBar>
      <DataGrid storageKey="work-orders" exportName="work-orders" rows={of(tab)} columns={COLUMNS} rowKey={(r) => r.id} onRowClick={(r) => setOpen(r.id)} emptyText="No work orders" />
      {typeof open === 'string' ? <Existing key={open} id={open} d={d} onClose={close} onDone={done} /> : open && <Editor key={`${open.kind}|${open.styles}|${open.dyeing}`} d={d} start={open} onKind={(kind) => setOpen({ ...open, kind })} onClose={close} onDone={done} />}
    </div>
  );
}

function Existing({ id, d, onClose, onDone }: { id: string; d: Data; onClose: () => void; onDone: (id: string, text: string) => void }) {
  const [r, setR] = useState<Saved | null>(null), [error, setError] = useState('');
  const load = useCallback(() => { api(`/work-orders/${id}`).then(setR).catch((e) => setError(e.message)); }, [id]); useEffect(load, [load]);
  if (!r) return error ? <SidePanel title="Work order" onClose={onClose}><p className="mj-bad fl-wide">{error}</p></SidePanel> : null;
  return <Editor key={r.updatedAt} d={d} saved={r} start={{ kind: r.kind }} onClose={onClose} onDone={(x, text) => { load(); onDone(x, text); }} />;
}

function Editor({ d, start, saved, onKind, onClose, onDone }: { d: Data; start: Start; saved?: Saved; onKind?: (k: Kind) => void; onClose: () => void; onDone: (id: string, text: string) => void }) {
  const kind = start.kind, k = KIND[kind], s0 = saved?.sheet, can = saved ? saved.can && saved.status === 'DRAFT' : d.makes.includes(kind), known = d.suppliers[kind] || [];
  const [f, setF] = useState(() => ({ supplier: s0?.supplier || '', address: s0?.address || '', contact: s0?.contact || '', payment: s0?.payment || '', delivery: s0?.delivery ?? DELIVERY, currency: s0?.currency || ('BDT' as Sheet['currency']), per: s0?.per || ('pcs' as Sheet['per']), issueDate: s0?.issueDate || todayDhaka(), closeDate: s0?.closeDate || '', item: s0?.item || '', notes: s0?.notes || '', terms: (s0?.terms || TERMS[kind]).join('\n') }));
  const [jobs, setJobs] = useState<SheetJob[]>(s0?.jobs || []), [lines, setLines] = useState<Edit[]>(() => (s0?.lines || []).map(toEdit)), [adding, setAdding] = useState(!saved && !start.styles && !start.dyeing), [reason, setReason] = useState<string | null>(null), [ask, setAsk] = useState<'cancel' | 'revise'>('cancel'), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v })), change = (i: number, c: Partial<Edit>) => setLines((all) => all.map((l, x) => (x === i ? { ...l, ...c } : l)));
  /** A supplier that had a work order before brings its address and terms along. */
  const supplier = useCallback((v: string) => { const was = known.find((x) => x.supplier?.toLowerCase() === v.trim().toLowerCase()); setF((x) => ({ ...x, ...(was || {}), supplier: was?.supplier || v })); }, [known]);
  const same = (a: Edit, b: Edit) => (a.checklistLineId || b.checklistLineId ? a.checklistLineId === b.checklistLineId : [a.styleId, a.item, a.colour, a.size, a.part].join('|') === [b.styleId, b.item, b.colour, b.size, b.part].join('|'));
  const add = useCallback(async (path: string) => {
    try {
      const p: Prefill = await api(path); setError(''); setAdding(false);
      setJobs((now) => [...now, ...p.jobs.filter((j) => !now.some((x) => x.styleId === j.styleId))]);
      setLines((now) => [...now, ...p.lines.map(toEdit).filter((l) => !now.some((x) => same(x, l)))]);
      if (p.supplier) setF((x) => { if (x.supplier) return x; const was = known.find((y) => y.supplier?.toLowerCase() === p.supplier.toLowerCase()); return { ...x, ...(was || {}), supplier: p.supplier }; });
    } catch (e: any) { setError(e.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (saved) return; if (start.dyeing) add(`/work-orders/dyeing/${encodeURIComponent(start.dyeing)}`); else if (start.styles) add(`/work-orders/prefill?kind=${kind}&styles=${encodeURIComponent(start.styles)}`); }, [add, kind, saved, start.dyeing, start.styles]);

  const picked = lines.filter((l) => l.pick), sum = totals(kind, { lines: picked.map(toLine), per: f.per }), body = () => ({ kind, ...f, terms: f.terms.split('\n'), seen: saved?.updatedAt, lines: picked.map(toLine) });
  const store = async () => { const r = await post(saved ? `/work-orders/${saved.id}` : '/work-orders', body(), saved ? 'PUT' : 'POST'); return r as { id: string; no: string }; };
  const run = async (work: () => Promise<void>) => { if (busy) return; setBusy(true); setError(''); try { await work(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const issue = () => run(async () => { const r = await store(); try { await post(`/work-orders/${r.id}/issue`); } catch (e: any) { if (saved) throw e; onDone(r.id, `${r.no} saved as draft: ${e.message}`); return; } onDone(r.id, `${r.no} issued`); });
  // A new sheet is saved as a draft first: the print page reads it from the server. The tab is opened at the click, or the browser blocks it.
  const print = () => run(async () => { const tab = window.open('', '_blank'); try { const r = await store(); if (tab) tab.location.href = `/print/work-order/${r.id}`; onDone(r.id, `${r.no} saved`); } catch (e) { tab?.close(); throw e; } });
  const act = (path: string, text: string, more = {}) => run(async () => { await post(`/work-orders/${saved!.id}/${path}`, more); onDone(saved!.id, `${saved!.no} ${text}`); });
  const blank = (): Edit => ({ ...toEdit({ styleId: jobs[jobs.length - 1].styleId, job: jobs[jobs.length - 1].job, item: '', colour: '', size: '', unit: kind === 'TRIMS' ? 'pcs' : '', count: '', width: '', part: '', qty: 0, extra: 0, finish: 0, rolls: 0, price: 0, remarks: '' }) });
  const printing = kind === 'PRINTING' || kind === 'EMBROIDERY', all = lines.length > 0 && picked.length === lines.length;
  return (
    <SidePanel title={saved ? `${saved.no}${saved.revision ? ` Rev ${saved.revision}` : ''}` : 'New work order'} onClose={onClose} saveLabel={reason === null ? 'Save draft' : ask === 'cancel' ? 'Cancel work order' : 'Revise'} tone={reason !== null && ask === 'cancel' ? 'danger' : 'primary'} disabled={busy}
      onSave={reason !== null ? async () => { await post(`/work-orders/${saved!.id}/${ask}`, { reason }); onDone(saved!.id, `${saved!.no} ${ask === 'cancel' ? 'cancelled' : 'opened for a change'}`); } : can ? async () => { const r = await store(); onDone(r.id, `${r.no} saved`); } : undefined}
      extra={reason !== null ? <Button type="button" onClick={() => setReason(null)}>Back</Button> : <>
        {saved && <a className="nos-btn nos-btn-primary" target="_blank" rel="noreferrer" href={`/print/work-order/${saved.id}`}>Print</a>}
        {!saved && can && <Button type="button" disabled={busy || !picked.length} onClick={print}>Save and print</Button>}
        {can && <Button type="button" disabled={busy || !picked.length} onClick={issue}>Save and issue</Button>}
        {saved?.can && saved.status === 'ISSUED' && <Button type="button" disabled={busy} onClick={() => { setAsk('revise'); setReason(''); }}>Revise</Button>}
        {saved?.can && saved.status !== 'CANCELLED' && <Button type="button" variant="quiet" onClick={() => { setAsk('cancel'); setReason(''); }}>Cancel work order</Button>}
      </>}>
      {error && <p className="mj-bad fl-wide">{error}</p>}
      {saved && <div className="fl-wide wo-jobs"><Status map={STATUS} value={saved.status} />{saved.cancelReason}</div>}
      {reason !== null && <Field label={ask === 'cancel' ? 'Why is it cancelled?' : 'What has to change?'} wide><Text autoFocus required maxLength={300} value={reason} onText={setReason} /></Field>}
      {!saved && d.makes.length > 1 && <Field label="Type"><Pick value={kind} onText={(v) => onKind?.(v as Kind)} options={d.makes.map((x): [string, string] => [x, KIND[x].name])} /></Field>}
      <Field label="Supplier"><Text required maxLength={120} list="wo-suppliers" value={f.supplier} disabled={!can} onText={supplier} /><datalist id="wo-suppliers">{known.map((x) => <option key={x.supplier} value={x.supplier} />)}</datalist></Field>
      <Field label="Contact person, phone"><Text maxLength={200} value={f.contact} disabled={!can} onText={set('contact')} /></Field>
      <Field label="Supplier address"><Text maxLength={400} value={f.address} disabled={!can} onText={set('address')} /></Field>
      <Field label="Date of issue"><Text type="date" required value={f.issueDate} disabled={!can} onText={set('issueDate')} /></Field>
      <Field label="Delivery by"><Text type="date" min={f.issueDate} value={f.closeDate} disabled={!can} onText={set('closeDate')} /></Field>
      <Field label="Payment"><Pick value={f.payment} empty="Not set" disabled={!can} onText={set('payment')} options={[...new Set([...PAYMENTS, ...(f.payment ? [f.payment] : [])])]} /></Field>
      <Field label="Currency"><Pick value={f.currency} disabled={!can} onText={set('currency')} options={[['BDT', 'Taka'], ['USD', 'US Dollar']]} /></Field>
      {printing && <Field label="Price for"><Pick value={f.per} disabled={!can} onText={set('per')} options={[['pcs', '1 piece'], ['dz', '1 dozen']]} /></Field>}
      <div className="fl-wide wo-jobs">{jobs.map((j) => <span key={j.styleId}><b>{jobWithBuyer(j.job, j.buyer)}</b> {j.style} · {fmtNum(j.qty)} pcs{can && <Button type="button" size="sm" variant="quiet" aria-label={`Remove job ${j.job}`} onClick={() => { setJobs(jobs.filter((x) => x !== j)); setLines(lines.filter((l) => l.styleId !== j.styleId)); }}>✕</Button>}</span>)}
        {can && jobs.length > 0 && <><Button type="button" size="sm" onClick={() => setAdding(!adding)}>+ Job</Button>{saved && <Button type="button" size="sm" onClick={() => add(`/work-orders/prefill?kind=${kind}&styles=${jobs.map((j) => j.styleId).join(',')}`)}>Other items of these jobs</Button>}</>}</div>
      {can && adding && <StylePicker value={null} onChange={(h: StyleHit | null) => h && add(`/work-orders/prefill?kind=${kind}&styles=${h.styleId}`)} />}
      <div className="fl-wide wo-lines fl-scroll">
        {lines.length > 0 && <table className="mj-table wo-table">
          <thead><tr><th>{can && <input type="checkbox" aria-label="All lines" checked={all} onChange={() => setLines(lines.map((l) => ({ ...l, pick: !all })))} />}</th>{jobs.length > 1 && <th>Job</th>}{k.columns.map(([c, n]) => <th key={c}>{n}</th>)}<th>Price {SIGN[f.currency]}</th><th>Amount</th><th>Remarks</th></tr></thead>
          <tbody>{lines.map((l, i) => <tr key={i} className={l.pick ? undefined : 'is-off'}>
            <td>{can ? <input type="checkbox" aria-label={`Line ${i + 1}`} checked={l.pick} onChange={() => change(i, { pick: !l.pick })} /> : i + 1}</td>
            {jobs.length > 1 && <td className="is-job">{can ? <Pick aria-label="Job" value={l.styleId} onText={(styleId) => change(i, { styleId, job: jobs.find((j) => j.styleId === styleId)!.job })} options={jobs.map((j): [string, string] => [j.styleId, jobWithBuyer(j.job, j.buyer)])} /> : jobWithBuyer(l.job, jobs.find((j) => j.styleId === l.styleId)?.buyer)}</td>}
            {k.columns.map(([c, n]) => c === 'order' ? <td key={c}><b>{fmtNum(orderQty(kind, toLine(l)))}</b></td>
              : c === 'unit' ? <td key={c}>{can ? <Pick aria-label={n} value={l.unit} onText={(unit) => change(i, { unit })} options={[...new Set(['pcs', 'cone', 'm', 'yds', 'kg', 'set', ...(l.unit ? [l.unit] : [])])]} /> : unitOf(kind, l)}</td>
              : c === 'qty' || c === 'extra' || c === 'rolls' || c === 'finish' ? <td key={c}>{can ? <Num aria-label={n} value={l[c]} onText={(v) => change(i, { [c]: v, ...(v && !l.pick && c === 'qty' ? { pick: true } : {}) })} /> : fmtNum(N(l[c]))}</td>
              : <td key={c} className={c === 'item' ? 'is-item' : 'is-text'}>{can ? <Text aria-label={n} maxLength={300} value={l[c]} onText={(v) => change(i, { [c]: v })} /> : l[c]}{c === k.columns[0][0] && l.on && <small>On {l.on}</small>}</td>)}
            <td>{can ? <Num aria-label="Price" value={l.price} onText={(price) => change(i, { price, ...(price ? { pick: true } : {}) })} /> : N(l.price) || ''}</td><td><b>{N(l.price) ? money(amountOf(kind, toLine(l), f.per)) : ''}</b></td><td className="is-text">{can ? <Text aria-label="Remarks" maxLength={200} value={l.remarks} onText={(remarks) => change(i, { remarks })} /> : l.remarks}</td>
          </tr>)}</tbody>
          <tfoot><tr><td colSpan={k.columns.length + 2 + (jobs.length > 1 ? 1 : 0)}>{picked.length} lines{sum.order !== null && sum.unit ? ` · ${fmtNum(sum.order)} ${sum.unit}` : ''}</td><td>{sum.amount ? `${SIGN[f.currency]} ${money(sum.amount)}` : ''}</td><td /></tr></tfoot>
        </table>}
        {can && jobs.length > 0 && <div style={{ marginTop: 8 }}><Button type="button" size="sm" onClick={() => setLines([...lines, blank()])}>+ Line</Button></div>}
      </div>
      <Field label="Special instructions" wide><textarea className="fl-input wo-notes" maxLength={1500} value={f.notes} disabled={!can} onChange={(e) => set('notes')(e.target.value)} /></Field>
      <details className="fl-wide wo-more"><summary>Delivery address, garment, terms and conditions</summary>
        <Field label="Delivery address"><Text maxLength={200} value={f.delivery} disabled={!can} onText={set('delivery')} /></Field><Field label="Garment description"><Text maxLength={200} value={f.item} disabled={!can} onText={set('item')} /></Field>
        <Field label="Terms, one on each line"><textarea className="fl-input wo-notes" value={f.terms} disabled={!can} onChange={(e) => set('terms')(e.target.value)} /></Field></details>
    </SidePanel>
  );
}
