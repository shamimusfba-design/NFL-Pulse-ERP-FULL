'use client';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import React, { useMemo, useState } from 'react';
import { By, Entry, entryRows, EntryRow, Flow, flowKey, kgOf, Line, onTimePct, PROCESS_NAME, Report, reportOf, Rules } from '../../lib/dyeing';
import { batchNo, PARTS } from '../../lib/dye-lots';
import { DyeingBook, readDyeingFile } from '../../lib/dyeing-import';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { showPct } from '../../lib/quality';
import { sum } from '../../lib/yarn';
import { Facts, Field, kg, N, Num, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { Button, DataGrid, Figures, GridColumn, useCross } from '../ui';
import { CorrectPanel, KgChart } from '../yarnknit/shared';
import { BatchSizes, SlotSummary } from './program';

type Row = Record<string, any>;
export const ENTRY_NAME: Record<string, string> = { dye: 'Dyed in-house', drcv: 'Received from subcontract', psend: 'Sent to process', prcv: 'Received from process', offer: 'Sent to QC', dlv: 'Delivered to finished store', grcv: 'Greige received', giss: 'Greige to NFL dyeing', gsub: 'Greige to subcontract' };
const STATE: StatusMap = { SAVED: ['Saved', 'green'], REVERSED: ['Reversed', 'red'], REPORT: ['In the report', 'blue'] };
const col = (key: string, header: string, width: number, value?: (r: any) => any): GridColumn<any> => ({ key, header, width, value: value || ((r) => r[key] || '') });
const num = (key: string, header: string, width = 100): GridColumn<any> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => r[key], render: (r) => fmtNum(r[key] || 0) });
const day = (key: string, header: string): GridColumn<any> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(r[key]) : '') });
const ENTRY_COLS = [col('buyer', 'Buyer', 110, (r) => r.line.buyer), col('job', 'Job', 120, (r) => displayJobNo(r.line.job)), day('d', 'Date'), col('t', 'Entry', 190, (r) => ENTRY_NAME[r.t] || r.t), col('colour', 'Colour', 150, (r) => r.line.colour), col('fabric', 'Fabric', 160, (r) => r.line.f || ''), { ...num('q', 'Quantity'), value: (r: any) => (r.state === 'REVERSED' ? 0 : N(r.q)), render: (r: any) => fmtNum(Math.round(N(r.q))) } as GridColumn<any>, col('b', 'Batch', 130, (r) => batchNo(r.b)), num('body', 'Body', 85), num('lrib', 'Lycra rib', 85), num('sj', 'Single jersey', 105), col('place', 'Factory', 120, (r) => r.f || (r.k ? PROCESS_NAME[r.k] : '')), col('ch', 'Challan', 100), col('nm', 'Entered by', 130, (r) => r.nm || r.by || ''), { key: 'state', header: 'Status', width: 110, value: (r: any) => statusText(STATE, r.state), render: (r: any) => <Status map={STATE} value={r.state} /> } as GridColumn<any>, col('reason', 'Reason', 180, (r) => r.x?.rs || '')];
export function Entries({ lines, ent, rev, from, to, onOpen }: { lines: Line[]; ent: Record<string, Entry[]>; rev: Record<string, Entry[]>; from: string; to: string; onOpen: (e: EntryRow) => void }) {
  const [kind, setKind] = useState(''), rows = useMemo(() => entryRows(lines, ent, rev, from, to), [lines, ent, rev, from, to]), list = useMemo(() => rows.filter((r) => !kind || r.t === kind), [rows, kind]), x = useCross<EntryRow>(), seen = x.rows(rows), of = (...t: string[]) => sum(seen.filter((r) => t.includes(r.t) && r.state !== 'REVERSED'), (r) => N(r.q));
  const columns = useMemo(() => (kind ? ENTRY_COLS : ENTRY_COLS.map((c) => (['q', 'body', 'lrib', 'sj'].includes(c.key) ? { ...c, total: false } : c))), [kind]); // kg of different steps are not added up
  return <>
    <Tools><Tabs value={kind} onChange={setKind} items={[['', 'All'], ...Object.keys(ENTRY_NAME).filter((k) => rows.some((r) => r.t === k)).map((k) => [k, ENTRY_NAME[k], rows.filter((r) => r.t === k).length] as [string, string, number])]} /></Tools>
    <DataGrid storageKey="dyeing-entries" exportName="dyeing-entries" {...x.table(list)} columns={columns} rowKey={(r) => r.key} emptyText="No entry in this period" onRowClick={onOpen} top={<Figures items={[['Dyed', of('dye', 'drcv'), 'kg'], ['Sent to QC', of('offer'), 'kg', 'mid'], ['Delivered', of('dlv'), 'kg', 'done']]} />} />
  </>;
}
export function EntryDetail({ entry: e, can, onClose, onDone }: { entry: EntryRow; can: boolean; onClose: () => void; onDone: (t: string) => Promise<void> }) {
  // Entries that came from the greige store are taken back there.
  return <CorrectPanel title={`${jobWithBuyer(e.line.job, e.line.buyer)} · ${e.line.colour}`} path={`/dyeing/entries/${e.id}/reverse`} fixed={!can || !e.id || e.state !== 'SAVED'} note={e.x?.rs} onClose={onClose} onDone={onDone} rows={[['Entry', ENTRY_NAME[e.t]], ['Date', fmtDate(e.d)], ['Quantity', `${kg(e.q)} kg`], ...PARTS.map((p) => [p.name, e[p.id] ? `${kg(e[p.id])} kg` : ''] as [string, string]), ['Batch', batchNo(e.b)], ['Factory', e.f], ['Process', e.k && PROCESS_NAME[e.k]], ['Challan', e.ch], ['Entered by', e.nm || e.by], ['Status', statusText(STATE, e.state)], ['Reversed by', e.state === 'REVERSED' ? e.x?.by : ''], ['Whole batch', e.bid && e.state === 'SAVED' ? 'All jobs of the batch are reversed together' : '']]} />;
}

const BY: [By, string][] = [['date', 'Day'], ['factory', 'Factory'], ['buyer', 'Buyer'], ['job', 'Job'], ['shade', 'Shade'], ['merch', 'Merchandiser']];
const FLOW_QUICK: Quick<Flow>[] = [{ key: 'dyed', label: 'Dyed', tone: null, card: true, test: (r) => r.kind === 'dyed' }, { key: 'delivered', label: 'Delivered', tone: null, card: true, test: (r) => r.kind === 'delivered' }];
type Of = By | 'slot' | 'size';
export function DyeReport({ flow, lines, from, to }: { flow: Flow[]; lines: Line[]; from: string; to: string }) {
  const [of, setOf] = useState<Of>('date'), by: By = of === 'slot' || of === 'size' ? 'date' : of, x = useCross<Flow>(FLOW_QUICK, Object.fromEntries(BY.map(([k]) => [k, { of: (r: Flow) => flowKey(r, k), name: (id: string) => (k === 'date' ? fmtDate(id) : id) }]))), seen = x.rows(flow, 'cards'), list = reportOf(x.rows(flow, by), by), onTime = onTimePct(seen), pick = x.chart(by);
  const chart = by === 'date' ? [...list].reverse() : [...list].sort((a, b) => b.dyed - a.dyed).filter((r, i) => i < 10 || r.id === pick.picked);
  const columns = [by === 'date' ? day('date', 'Date') : col('name', BY.find(([k]) => k === by)![1], 180), num('dyed', 'Dyed'), num('offered', 'Sent to QC', 120), num('delivered', 'Delivered'), { key: 'onTime', header: 'In time %', width: 100, value: (r: Report) => (r.onTime === null ? '' : showPct(r.onTime)) } as GridColumn<any>];
  return <>
    <Tools><Tabs<Of> value={of} onChange={setOf} items={[...BY, ['slot', 'Slot'], ['size', 'Batch size']]} /></Tools>
    {of === 'slot' ? <SlotSummary lines={lines} /> : of === 'size' ? <BatchSizes lines={lines} from={from} to={to} /> : <>
      <DataGrid key={by} storageKey={`dyeing-report-${by}`} exportName={`dyeing-by-${by}`} rows={list} columns={columns} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={pick.picked || undefined} onRowClick={(r) => pick.onPick(r.id)} emptyText="Nothing in this period" top={<Figures {...x.cards} items={[['Dyed', kgOf(seen, 'dyed'), 'kg', '', 'dyed'], ['Delivered', kgOf(seen, 'delivered'), 'kg', 'done', 'delivered'], ['In time', showPct(onTime), '', onTime !== null && onTime < 70 ? 'balance' : 'done']]} />} />
      {chart.length > 0 && by !== 'job' && <KgChart title={`By ${BY.find(([k]) => k === by)![1].toLowerCase()} (kg)`} rows={chart} x="id" {...pick} name={by === 'date' ? (v) => fmtDay(v) : undefined} bars={[['dyed', 'Dyed', '#2563eb'], ['delivered', 'Delivered', '#16a34a']]} />}
    </>}
  </>;
}

type P = { onClose: () => void; onDone: (t: string) => Promise<void> };
export function ImportPanel({ last, today, onClose, onDone }: P & { last?: Row; today: string }) {
  const [book, setBook] = useState<DyeingBook | null>(null), [file, setFile] = useState(''), [date, setDate] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const pick = async (f?: File) => { setBook(null); setError(''); if (!f) return; setBusy(true); try { const b = await readDyeingFile(f); setBook(b); setFile(f.name); setDate(b.date || today); } catch (e: any) { setError(e.message || 'The file could not be read'); } finally { setBusy(false); } };
  const save = async () => { const r = await post('/dyeing/import', { date, file, lines: book!.lines }); return onDone(`Report of ${fmtDate(date)}: ${fmtNum(r.updated)} updated, ${fmtNum(r.added)} new${r.removed ? `, ${fmtNum(r.removed)} removed` : ''}`); };
  return <SidePanel title="Import Finish Fabric report" onClose={onClose} disabled={!book || !date} saveLabel={book ? `Save ${fmtNum(book.lines.length)} lines` : 'Save'} onSave={save}>
    <Field label="Excel file" wide><input className="fl-input" type="file" accept=".xlsx,.xls,.xlsm" onChange={(e) => pick(e.target.files?.[0])} /></Field>
    {busy && <p className="fl-wide">Reading the file…</p>}{error && <p className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)' }}>{error}</p>}
    {book && <><Field label="Report date"><Text type="date" required max={today} value={date} onText={setDate} /></Field><Facts rows={[['Months', book.months.map((m) => `${m.slice(5)}.${m.slice(2, 4)}`).join(', ')], ['Lines', fmtNum(book.lines.length)], ['Required', `${kg(sum(book.lines, (l: Row) => N(l.rb) + N(l.rl) + N(l.rs) || N(l.rt)))} kg`], ['Dyed', `${kg(sum(book.lines, (l: Row) => N(l.dt)))} kg`], ['Delivered', `${kg(sum(book.lines, (l: Row) => N(l.vt)))} kg`]]} /></>}
    {last?.date && <><h3 className="fb-h fl-wide">Last import</h3><Facts rows={[['File', last.file], ['Report date', fmtDate(last.date)], ['By', last.by], ['Updated', fmtNum(last.updated)], ['New', fmtNum(last.added)], ['Removed', last.removed ? fmtNum(last.removed) : ''], ['Not in the report', last.missing ? fmtNum(last.missing) : ''], ['Entries in the report', last.inReport ? fmtNum(last.inReport) : '']]} /></>}
  </SidePanel>;
}

type M = { id: string; cap: string; brand: string; off?: boolean; old: boolean };
const RULES: [keyof Rules, string, number][] = [['maxl', 'Safe load %', 85], ['cyc', 'Batches a day', 2], ['minf', 'Lowest load %', 60], ['days', 'Days to plan', 7], ['win', 'T&A days together', 7]];
/** Machines, their capacity, and the rules of Auto plan. */
export function CapacityPanel({ machines, rules, canRules, save, onClose, onDone }: P & { machines: Row[]; rules: Rules; canRules: boolean; save: (f: (s: Row) => Row) => Promise<void> }) {
  const [ms, setMs] = useState<M[]>(() => machines.map((m) => ({ id: m.id, cap: String(m.cap), brand: m.brand || '', off: m.off, old: true }))), [r, setR] = useState<Record<string, string>>(() => Object.fromEntries(RULES.map(([k, , v]) => [k, String(rules[k] ?? v)])));
  const put = (i: number, v: Partial<M>) => setMs((x) => x.map((m, k) => (k === i ? { ...m, ...v } : m)));
  const submit = async () => {
    const mc = ms.filter((m) => m.id.trim()).map((m) => ({ id: m.id.trim(), cap: N(m.cap), brand: m.brand.trim(), ...(m.off ? { off: true } : {}) }));
    await save((s) => ({ mc, ...(canRules ? { set: { ...s.set, ...Object.fromEntries(RULES.map(([k]) => [k, N(r[k])])) } } : {}) })); return onDone('Capacity saved');
  };
  return <SidePanel title="Dyeing machines" onClose={onClose} onSave={submit}>
    {canRules && RULES.map(([k, label]) => <Field key={k} label={label}><Num required value={r[k]} onText={(v) => setR({ ...r, [k]: v })} /></Field>)}
    <div className="fl-f fl-wide">Machine, brand, kg a batch<div className="fb-lines dy-machines">{ms.map((m, i) => <div key={i} className={m.off ? 'is-off' : ''}><Text aria-label="Machine" readOnly={m.old} required value={m.id} maxLength={20} onText={(id) => put(i, { id })} /><Text aria-label="Brand" value={m.brand} maxLength={40} onText={(brand) => put(i, { brand })} /><Num aria-label={`${m.id} kg a batch`} required value={m.cap} onText={(cap) => put(i, { cap })} /><Button type="button" size="sm" variant="quiet" onClick={() => (m.old ? put(i, { off: !m.off }) : setMs(ms.filter((_, k) => k !== i)))}>{!m.old ? 'Remove' : m.off ? 'Use' : 'Stop'}</Button></div>)}</div></div>
    <Button type="button" onClick={() => setMs([...ms, { id: '', cap: '', brand: '', old: false }])}>+ Machine</Button>
  </SidePanel>;
}
