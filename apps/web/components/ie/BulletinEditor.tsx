'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { api } from '../../lib/api';
import { CUT, changeoverOf, difference, figures, findBulletins, Head, ITEMS, LibraryRow, missing, newLine, Sheet, toOperations, toSheet } from '../../lib/bulletin';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { BankOperation, Bulletin, findOperations, isMachine, Operation, Rule } from '../../lib/ie';
import { Field, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { PAPERS, PrintView } from '../print/PrintView';
import { todayDhaka } from '../production/floor';
import { Alert, Button, useUnsaved } from '../ui';
import BulletinSheet, { FormLists, fromBank } from './BulletinSheet';
import './bulletin.css';

/** One bulletin of the library as the server keeps it. */
export type LibraryDoc = LibraryRow & { data: { operations: Operation[]; efficiency: number | null; hours: number | null; changeover: number | null; fabric: string; line: string; preparedBy: string; remarks: string; date: string | null; orderQty: number | null } };
const s = (v: unknown) => (v ? String(v) : '');
export const headOfJob = (r: Bulletin): Head => ({ jobNo: r.jobNo, styleNo: r.styleNo, buyer: r.buyer, garment: r.garment || r.item || '', itemGroup: r.itemGroup, subItem: r.subItem, fabric: r.fabric, orderQty: r.orderQty, line: r.bulletinLine || r.line || '', efficiency: s(r.efficiency) || '80', changeover: s(r.changeover), preparedBy: r.preparedBy, date: r.date || todayDhaka(), hours: s(r.hours) || '8', remarks: r.remarks || '' });
export const headOfDoc = (d: LibraryDoc): Head => ({ jobNo: d.jobNo, styleNo: d.styleNo, buyer: d.buyer, garment: d.garment, itemGroup: d.itemGroup, subItem: d.subItem, fabric: d.data.fabric, orderQty: d.data.orderQty, line: d.data.line, efficiency: s(d.data.efficiency) || '80', changeover: s(d.data.changeover), preparedBy: d.data.preparedBy, date: d.data.date || todayDhaka(), hours: s(d.data.hours) || '8', remarks: d.data.remarks || '' });
export const EMPTY_HEAD: Head = { jobNo: '', styleNo: '', buyer: '', garment: '', itemGroup: '', subItem: '', fabric: '', orderQty: null, line: '', efficiency: '80', changeover: '', preparedBy: '', date: todayDhaka(), hours: '8', remarks: '' };

/** "48231", or "Standard 7 men" for a model bulletin of the CM chart. */
export const nameOf = (r: { jobNo: string; buyer: string; variant: string }) => [r.jobNo && displayJobNo(r.jobNo), r.variant].filter(Boolean).join(' · ');
/** A bulletin chosen on the page around the form, for this item and sub item. */
export type Picked = { row: LibraryRow; want: { itemGroup: string; subItem: string } };
/** The bulletin form of one job, or of a bulletin that is only in the library. */
export default function BulletinEditor({ job, doc, library, me, canWrite, onClose, onDone, back = 'Bulletins', top, picked }: { back?: string; /** shown above the form; the item and sub item are then chosen there */ top?: React.ReactNode; picked?: Picked | null; job?: Bulletin; doc?: LibraryDoc; library: LibraryRow[]; me: string; canWrite: boolean; onClose: () => void; onDone: (text: string) => void }) {
  const [start] = useState(() => ({ head: job ? headOfJob(job) : doc ? headOfDoc(doc) : EMPTY_HEAD, sheet: toSheet(job?.operations || doc?.data.operations || []) }));
  const [head, setHead] = useState<Head>({ ...start.head, preparedBy: start.head.preparedBy || (canWrite && !start.sheet.table.length ? me : '') }), [sheet, setSheet] = useState<Sheet>(start.sheet), [sample, setSample] = useState(!!job?.sampleCollected), [cut, setCut] = useState(String(CUT));
  const [bank, setBank] = useState<BankOperation[]>([]), [rules, setRules] = useState<Rule[]>([]), [search, setSearch] = useState(canWrite && !top && !start.sheet.table.length), [print, setPrint] = useState(false), [copied, setCopied] = useState<{ from: string; before: Sheet; head: Head; operations: Operation[] } | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const { leave, watch, ask } = useUnsaved(onClose, canWrite);
  useEffect(() => { api('/ie-bulletins/changeover').then((r) => Array.isArray(r) && setRules(r)).catch(() => {}); if (canWrite) api('/ie-smv-bank').then((r) => Array.isArray(r) && setBank(r)).catch(() => {}); }, [canWrite]);
  const f = useMemo(() => figures(sheet, N(head.efficiency), N(head.hours) || 8), [sheet, head.efficiency, head.hours]), changeover = changeoverOf(head, f.smv, rules), open = missing(head, sheet, f, typeof doc?.standard === 'string'), diff = copied && difference(copied.operations, toOperations(sheet));
  const set = (k: keyof Head, v: string) => setHead((h) => ({ ...h, [k]: k === 'orderQty' ? (v ? Number(v) : null) : v, ...(k === 'itemGroup' ? { subItem: '' } : {}) }));
  const add = (o: BankOperation) => setSheet((x) => {
    const row = newLine(fromBank(o, N(cut))); if (o.part === 'HAND') return { ...x, manual: [...x.manual.filter((l) => l.operation.trim()), row] };
    // Sewing goes before iron and inspection, hand work after them.
    const rows = x.table.filter((l) => l.operation.trim()), at = isMachine(row.machineType) ? rows.findIndex((l) => l.machineType.trim() && !isMachine(l.machineType)) : -1; return { ...x, table: at < 0 ? [...rows, row] : [...rows.slice(0, at), row, ...rows.slice(at)] };
  });
  const byCode = (part: 'table' | 'manual', code: string) => { const c = code.trim().toUpperCase(), o = bank.find((b) => (part === 'manual' ? b.code === `H${c}` : b.code === c)); return o ? fromBank(o, N(cut)) : null; };
  async function copy(r: LibraryRow, want?: Picked['want']) {
    const d: LibraryDoc = await api(`/ie-bulletins/library/${r.id}`); setCopied({ from: nameOf(d), before: sheet, head, operations: d.data.operations }); setSheet(toSheet(d.data.operations));
    setHead((h) => ({ ...h, itemGroup: want?.itemGroup || d.itemGroup, subItem: want ? want.subItem : d.subItem, garment: h.garment || d.garment, fabric: h.fabric || (job ? '' : d.data.fabric), efficiency: s(d.data.efficiency) || h.efficiency, changeover: '' })); setSearch(false);
  }
  useEffect(() => { if (picked) copy(picked.row, picked.want).catch((e) => setError(e.message)); }, [picked]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(release: boolean) {
    setBusy(true); setError('');
    const body = { smv: f.smv, operator: f.split.operator, helper: f.split.helper, finishingManpower: f.split.finishing, efficiency: N(head.efficiency), hours: N(head.hours) || 8, machineQty: Math.max(1, f.machineQty), machines: f.machines.map((m) => ({ machineType: m.type, qty: m.qty })), operations: toOperations(sheet), dailyTarget: f.dayTarget || undefined, sampleCollected: sample, remarks: head.remarks, garment: head.garment, itemGroup: head.itemGroup, subItem: head.subItem, fabric: head.fabric, line: head.line, changeover: changeover ?? undefined, preparedBy: head.preparedBy, release };
    try {
      if (job) { const r = await post(`/ie-bulletins/${job.styleId}`, body, 'PUT'); onDone(release ? `Bulletin released, revision ${r.revision}` : 'Draft saved'); }
      else { const r = await post('/ie-bulletins/library', { ...body, id: doc?.id, variant: doc?.variant || undefined, jobNo: head.jobNo, styleNo: head.styleNo, buyer: head.buyer, orderQty: head.orderQty || undefined }); onDone(r.status === 'RELEASED' ? `Bulletin released, revision ${r.revision}` : 'Bulletin saved in the library'); }
    } catch (e: any) { setError(e.message); setBusy(false); }
  }
  const excel = async () => { const { writeBulletin } = await import('../../lib/bulletin-xlsx'); writeBulletin(head, sheet, changeover); };
  const subs = [...new Set(library.filter((r) => !head.itemGroup || r.itemGroup === head.itemGroup).map((r) => r.subItem).filter(Boolean))].sort(), buyers = [...new Set(library.map((r) => r.buyer).filter(Boolean))].sort();
  const form = (edit: boolean) => <BulletinSheet head={head} sheet={sheet} f={f} changeover={changeover} edit={edit ? { head: set, rows: (part, rows) => setSheet((x) => ({ ...x, [part]: rows })), bundle: (bundle) => setSheet((x) => ({ ...x, bundle })), byCode, free: !job } : undefined} />;
  return <div className="fl-page ie-edit" {...watch}>
    <div className="ie-edit-bar">
      <Button type="button" variant="quiet" onClick={leave}><ArrowLeft size={16} />{back}</Button><h2>{job ? jobWithBuyer(job.jobNo, job.buyer) : doc ? nameOf(doc) : 'New bulletin'}</h2>
      <span className="spacer" />{ask || <>{canWrite && <Button type="button" onClick={() => setSearch(true)}>Start from</Button>}<Button type="button" disabled={!sheet.table.length} onClick={() => setPrint(true)}><Printer size={15} />Print</Button><Button type="button" disabled={!sheet.table.length} onClick={excel}>Excel</Button>
        {canWrite && job && job.status !== 'RELEASED' && <Button data-enter="save" type="button" disabled={busy || !f.smv || !f.split.operator} onClick={() => save(false)}>Save draft</Button>}{canWrite && <Button type="button" variant="primary" disabled={busy || !!open.length} onClick={() => save(true)}>{busy ? 'Saving…' : !job ? 'Save' : job.status === 'RELEASED' ? `Release revision ${(job.revision || 1) + 1}` : 'Release'}</Button>}</>}
    </div>
    {error && <Alert tone="danger">{error}</Alert>}
    {top}
    {canWrite && <div className="ie-edit-set">
      {!top && <><Field label="Item"><Pick value={head.itemGroup} empty="Not chosen" onText={(v) => set('itemGroup', v)} options={[...new Set([...ITEMS, head.itemGroup].filter(Boolean))]} /></Field><Field label="Sub item"><Text list="ie-form-subs" maxLength={80} value={head.subItem} onText={(v) => set('subItem', v)} /></Field></>}
      <Field label="Hours a day"><Num min={1} max={16} step={0.5} value={head.hours} onText={(v) => set('hours', v)} /></Field><Field label="Day target"><output>{fmtNum(f.dayTarget)} pcs</output></Field>
      {job && <Field label="Ship date"><output>{job.ccd ? fmtDate(job.ccd) : ''}</output></Field>}{job?.line && <Field label="Line plan"><output>{job.line}{job.start ? ` from ${fmtDate(job.start)}` : ''}</output></Field>}
      {job && <label className="ie-edit-check"><input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} />Physical sample collected</label>}
    </div>}
    {canWrite && <div className="ie-edit-add"><BankSearch bank={bank} cut={N(cut)} onPick={add} /><Field label="Reduce data bank SMV by %"><Num max={50} step={0.5} value={cut} onText={setCut} /></Field></div>}
    {copied && diff && <div className="ie-edit-copy"><span>From <b>{copied.from}</b></span>{([['added', diff.added], ['left out', diff.removed], ['other SMV', diff.changed]] as const).map(([k, l]) => (l.length ? <span key={k} title={l.join('\n')}><b>{l.length}</b> {k}</span> : null))}<Button type="button" size="sm" variant="quiet" onClick={() => { setSheet(copied.before); setHead(copied.head); setCopied(null); }}>Undo copy</Button></div>}
    {f.flow.slowest && f.perHour > 0 && <div className="ie-edit-flow">{f.flow.below.length ? <><span>Below {f.perHour} pcs/hour</span>{f.flow.below.slice(0, 8).map((x, i) => <span key={i} className="is-low"><b>{x.name}</b> {x.pcs} pcs, {x.people} of {x.needed} people</span>)}{f.flow.below.length > 8 && <span>{f.flow.below.length - 8} more</span>}</> : <span>Line balance: every process passes {f.perHour} pcs/hour, slowest <b>{f.flow.slowest.name}</b> {f.flow.slowest.pcs} pcs</span>}</div>}
    {canWrite && open.length > 0 && sheet.table.some((l) => l.operation.trim()) && <div className="ie-edit-open">Required: {open.join(', ')}</div>}
    <article className="ie-form" data-no-export>{form(canWrite)}</article>
    <FormLists buyers={buyers} /><datalist id="ie-form-subs">{subs.map((v) => <option key={v} value={v} />)}</datalist>
    {search && <StartFrom rows={library.filter((r) => r.id !== doc?.id)} first={{ buyer: head.buyer, itemGroup: head.itemGroup, jobNo: head.jobNo }} onPick={copy} onClose={() => setSearch(false)} />}
    {print && <PrintView title="Operation bulletin" papers={[PAPERS.A4]} remember="bulletin" onClose={() => setPrint(false)}>{() => <article className="nf-sheet ie-form is-print" style={{ '--row': `${Math.max(2.2, Math.min(4.4, 158 / (sheet.table.length + sheet.manual.length + f.summary.length + 6)))}mm` } as React.CSSProperties}>{form(false)}</article>}</PrintView>}
  </div>;
}

/** Buyer, then item, then sub item: what is left is the list of bulletins to copy. */
function StartFrom({ rows, first, onPick, onClose }: { rows: LibraryRow[]; first: { buyer: string; itemGroup: string; jobNo: string }; onPick: (r: LibraryRow) => Promise<void>; onClose: () => void }) {
  const [f, setF] = useState(() => { const buyer = rows.some((r) => r.buyer === first.buyer) ? first.buyer : ''; return { buyer, itemGroup: rows.some((r) => (!buyer || r.buyer === buyer) && r.itemGroup === first.itemGroup) ? first.itemGroup : '', subItem: '', q: '' }; }), found = findBulletins(rows, f), [error, setError] = useState('');
  const own = rows.filter((r) => first.jobNo && r.jobNo && r.jobNo.replace(/\D.*$/, '') === first.jobNo.replace(/\D.*$/, '')), shown = [...own, ...found.rows.filter((r) => !own.includes(r))].slice(0, 60), opt = (l: [string, number][]): [string, string][] => l.map(([v, n]) => [v, `${v} (${n})`]);
  return <SidePanel title="Start from an earlier bulletin" onClose={onClose}>
    <Field label="Buyer"><Pick value={f.buyer} empty="All buyers" onText={(buyer) => setF({ ...f, buyer, itemGroup: '', subItem: '' })} options={opt(found.buyers)} /></Field><Field label="Item"><Pick value={f.itemGroup} empty="All items" onText={(itemGroup) => setF({ ...f, itemGroup, subItem: '' })} options={opt(found.items)} /></Field>
    <Field label="Sub item"><Pick value={f.subItem} empty="All sub items" onText={(subItem) => setF({ ...f, subItem })} options={opt(found.subItems)} /></Field><Field label="Search"><Text type="search" placeholder="Job, style or words" value={f.q} onText={(q) => setF({ ...f, q })} /></Field>
    {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    <div className="fl-wide ie-start">{shown.map((r) => <button key={r.id} type="button" onClick={() => onPick(r).catch((e) => setError(e.message))}><span><b>{nameOf(r)}</b> {r.styleNo}{own.includes(r) && <em>This job</em>}<small>{[r.buyer, r.itemGroup, r.subItem].filter(Boolean).join(' · ')}</small><small>{r.garment}</small></span><span className="n"><b>{r.smv.toFixed(2)}</b><small>{r.processes} processes</small><small>{r.manpower} people</small></span></button>)}{!shown.length && <span className="ie-none">No bulletin found</span>}</div>
  </SidePanel>;
}

/** Finds an operation of the SMV data bank by code or by words and puts it on the form. */
function BankSearch({ bank, cut, onPick }: { bank: BankOperation[]; cut: number; onPick: (o: BankOperation) => void }) {
  const [q, setQ] = useState(''), found = findOperations(bank, q), pick = (o: BankOperation) => { onPick(o); setQ(''); };
  return <div className="ie-bank"><Field label="Add process from SMV data bank"><Text type="search" placeholder="Code or name" value={q} onText={setQ} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) pick(found[0]); } }} /></Field>
    {q.trim() && <div className="ie-bank-list">{found.length ? found.map((o) => <button key={o.id} type="button" onClick={() => pick(o)}><b>{o.code}</b><span>{o.operation}<small>{[o.part === 'HAND' ? 'Manual' : o.machineType, o.fabric, o.item, o.stitchLength].filter(Boolean).join(' · ')}</small></span><b>{Math.round(o.smv * (100 - cut) * 10) / 1000}</b></button>) : <span className="ie-none">No operation found</span>}</div>}</div>;
}
