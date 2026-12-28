'use client';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, Material, MATERIALS, NO_SAMPLE_FILTER, NONE, NOW, SampleData, SampleFilter, sampleFiltered, SampleLine, SHOW_HIT, SHOW_START, statusTone, TODO } from '../../lib/sample-list';
import { Cell, stageCell, standing, TrackRow } from '../../lib/tracking';
import { LoadError, Pick, post, SidePanel, Status, statusText, StatusMap, Tabs, Text, useLists } from '../fabric/kit';
import { TaskCell } from '../merch/OrderTracking';
import { SAMPLE_VIEWS, ViewSwitch } from '../merch/parts';
import Shell from '../Shell';
import { Badge, Button, DataGrid, FilterRow, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { KIND, LAB_DIP, TRIMS, YARN } from './sample';
import { SampleHome } from './SampleHome';
import { SampleStyles, StyleCard } from './SampleStyles';
import { SampleTna, TnaPanel } from './SampleTna';
import { StylePanel } from './StylePanel';
import '../merch/merch.css';
import './sample.css';

const WORD: Record<Cell[0], string> = { done: 'Done', late: 'Late', run: 'Open', plan: 'Planned', na: 'Not needed' };
const days = (n: number) => `${fmtNum(n)} ${n === 1 ? 'day' : 'days'} late`;
/** A sample that is made again says which round it is. */
export const sampleName = (r: SampleLine) => `${KIND[r.kind] || r.kind}${r.round > 1 ? ` ${fmtNum(r.round)}` : ''}`;
/** The helpers of the order tracking read the same cells. */
const as = (r: SampleLine) => r as unknown as TrackRow;
export const MATERIAL_MAP: Record<'labDip' | 'trims' | 'yarn', StatusMap> = { labDip: LAB_DIP, trims: TRIMS, yarn: YARN };
const materialText = (r: SampleLine, k: 'labDip' | 'trims' | 'yarn') => statusText(MATERIAL_MAP[k], r[k]) || 'No update';

/** The columns every list of samples starts with. */
export function sampleColumns(today: string): Record<string, GridColumn<SampleLine>> {
  const list: GridColumn<SampleLine>[] = [
    { key: 'buyer', header: 'Buyer', width: 108, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 176, value: (r) => r.styleNo }, { key: 'kind', header: 'Sample type', width: 112, value: sampleName },
    { key: 'brand', header: 'Sub-brand', width: 140, value: (r) => r.brand }, { key: 'jobNo', header: 'Job', width: 108, value: (r) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '') }, { key: 'merchandiser', header: 'Merchandiser', width: 118, value: (r) => r.merchandiser || '' },
    { key: 'colours', header: 'Colours', width: 82, numeric: true, value: (r) => r.colours.length || null, render: (r) => <span title={r.colours.map((c) => `${c.color} ${fmtNum(c.qty)} pcs`).join('\n')}>{r.colours.length ? fmtNum(r.colours.length) : ''}</span> }, { key: 'qty', header: 'Qty', width: 76, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty || null }, { key: 'sent', header: 'Delivered', width: 88, numeric: true, total: true, unit: 'pcs', value: (r) => r.sent || null },
    { key: 'due', header: 'Due', width: 92, value: (r) => fmtDate(r.due), order: (r) => r.due || '9', render: (r) => <span className={r.delayed ? 'mj-bad' : undefined}>{fmtDate(r.due)}</span> },
    { key: 'status', header: 'Present status', width: 146, value: (r) => r.status, render: (r) => <Badge tone={statusTone(r)}>{r.status}</Badge> },
    ...MATERIALS.map(([k, header]): GridColumn<SampleLine> => ({ key: k, header, width: k === 'yarn' ? 124 : 112, value: (r) => materialText(r, k), render: (r) => (r[k] ? <Status map={MATERIAL_MAP[k]} value={r[k]} /> : <span className="ot-plan">No update</span>) })),
    { key: 'start', header: 'Started as', width: 112, value: (r) => (r.start ? SHOW_START[r.start] : '') }, { key: 'hit', header: 'Order', width: 124, value: (r) => (r.hit ? SHOW_HIT[r.hit] : ''), render: (r) => (r.hit ? <Badge tone={r.hit === 'ORDERED' ? 'done' : r.hit === 'DROPPED' ? 'balance' : 'quiet'}>{SHOW_HIT[r.hit]}</Badge> : '') },
    { key: 'delayReason', header: 'Delay reason', width: 130, value: (r) => r.delayReason || '' }, { key: 'received', header: 'Ordered', width: 92, value: (r) => fmtDate(r.received), order: (r) => r.received || '' }, { key: 'coll', header: 'Collection', width: 92, value: (r) => r.coll || '' },
  ];
  return Object.fromEntries(list.map((c) => [c.key, c]));
}
/** A merchandiser's own list leaves the merchandiser out: every line would say the same name. */
export const forView = <T,>(d: SampleData, columns: GridColumn<T>[]) => (d.view === 'own' ? columns.filter((c) => c.key !== 'merchandiser') : columns);
export const TYPE_QUICK: Quick<SampleLine>[] = [{ key: 'offer', label: 'Offer', tone: null, test: (r) => /offer/i.test(r.kind) }, { key: 'dev', label: 'Development', tone: null, test: (r) => /development|proto/i.test(r.kind) }, { key: 'sms', label: 'SMS', tone: null, test: (r) => r.group === 'SMS' }, { key: 'fit', label: 'Fit', tone: null, test: (r) => /\bfit\b/i.test(r.kind) }, { key: 'pp', label: 'PP', tone: null, test: (r) => r.group === 'PP' }];
/** Delayed first, then by the day they are due; finished samples last. */
export const byDue = (a: SampleLine, b: SampleLine) => Number(a.ended) - Number(b.ended) || (a.due || '9').localeCompare(b.due || '9') || a.styleNo.localeCompare(b.styleNo);

/** The Sample page: dashboard, styles, tracking and T&A of the same samples. The filter stays when the view changes. */
export default function SampleTracking() { return <Shell title="Sample"><ToastProvider><Page /></ToastProvider></Shell>; }

function Page() {
  const at = useSearchParams(), asked = at.get('view') || '', view = SAMPLE_VIEWS.some(([k]) => k === asked) ? asked : 'dashboard', { show: toast } = useToast(), [scope, setScope] = useState(''), { data, ready, error, load } = useLists({ t: `/merch/sample-tracking${scope}` }), d: SampleData | undefined = data.t?.styles ? data.t : undefined;
  const [filter, setFilter] = useState<SampleFilter>(() => ({ ...NO_SAMPLE_FILTER, q: at.get('q') || '' })), [open, setOpen] = useState<string | null>(null), [style, setStyle] = useState<string | null>(null), [own, setOwn] = useState<string | null>(null);
  const saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const row = open ? d.rows.find((r) => r.id === open) : null, styleRow = style ? d.styles.find((s) => s.key === style) : null, p = { d, filter, setFilter, onSaved: saved };
  return (
    <div className="fl-page">
      <div className="sl-views"><ViewSwitch value={view} items={SAMPLE_VIEWS} />{d.canTeam && <Tabs value={d.view === 'team' ? 'team' : 'own'} onChange={(v) => { setFilter(NO_SAMPLE_FILTER); setScope(v === 'own' ? '?scope=own' : ''); }} items={[['team', 'My team'], ['own', 'My samples']]} />}</div>
      <LoadError error={error} retry={load} />
      {view === 'dashboard' && <SampleHome {...p} onOpen={setOpen} />}
      {view === 'styles' && <SampleStyles {...p} onOpen={setStyle} onOwn={setOwn} />}
      {view === 'tracking' && <Tracking {...p} onOpen={setOpen} />}
      {view === 'tna' && <SampleTna {...p} onOpen={setOpen} />}
      {row && !style && !own && (view === 'tna' ? <TnaPanel key={row.id} row={row} d={d} onClose={() => setOpen(null)} onSaved={saved} /> : <SampleTrack key={row.id} row={row} d={d} onClose={() => setOpen(null)} onStyle={() => setStyle(row.styleKey)} onOwn={() => setOwn(row.sampleStyleId)} onSaved={saved} />)}
      {styleRow && !own && <StyleCard key={styleRow.key} row={styleRow} d={d} onClose={() => setStyle(null)} onOwn={() => setOwn(styleRow.sampleStyleId)} onSaved={saved} />}
      {own && <StylePanel key={own} id={own} onClose={() => { setOwn(null); load(); }} onChanged={saved} />}
    </div>
  );
}
export type ViewProps = { d: SampleData; filter: SampleFilter; setFilter: (f: SampleFilter) => void; onOpen: (id: string) => void; onSaved: (text: string) => void };

/** Search and one list per question. A list offers only what stands in the rows. */
export function SampleFilters({ d, filter: f, setFilter, short, materials }: Pick2 & { /** what this section has to know; without it all three */ materials?: Material[]; /** the lists the page already offers in another form stand here only while they are chosen */ short?: boolean }) {
  const set = (k: keyof SampleFilter) => (e: { target: { value: string } }) => setFilter({ ...f, [k]: e.target.value }), of = (g: (r: SampleLine) => string | null, order?: string[]) => [...new Set(d.rows.map(g).filter((v): v is string => !!v))].sort((a, b) => (order ? order.indexOf(a) - order.indexOf(b) : a.localeCompare(b)));
  const list = (k: keyof SampleFilter, name: string, all: string, options: (string | [string, string])[]) => options.length > 1 || f[k] ? <FilterSelect aria-label={name} value={f[k]} onChange={set(k)}><option value="">{all}</option>{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</FilterSelect> : null;
  return <FilterRow>
    <Text aria-label={d.view === 'own' ? 'Search style, colour or buyer' : 'Search style, colour, buyer or merchandiser'} placeholder={d.view === 'own' ? 'Style, colour or buyer' : 'Style, colour or merchandiser'} className={f.q ? 'is-on' : ''} value={f.q} onText={(q) => setFilter({ ...f, q })} />
    {list('buyer', 'Buyer', 'All buyers', of((r) => r.buyer))}{list('brand', 'Sub-brand', 'All sub-brands', of((r) => r.brand))}{d.view !== 'own' && list('merchandiser', 'Merchandiser', 'All merchandisers', of((r) => r.merchandiser))}
    {list('kind', 'Sample type', 'All samples', of((r) => r.kind).map((k) => [k, KIND[k] || k]))}{(!short || f.status) && list('status', 'Present status', 'Present status', of((r) => r.status, d.status))}
    {MATERIALS.filter(([k]) => !materials || materials.includes(k)).map(([k, name]) => <React.Fragment key={k}>{list(k, name, name, [[TODO, 'Not done'], ...Object.entries(MATERIAL_MAP[k]).map(([v, [l]]): [string, string] => [v, l]), [NONE, 'No update']])}</React.Fragment>)}
    {(!short || f.start) && list('start', 'Started as', 'Offer or development', [...Object.entries(SHOW_START), [NONE, 'Not set']])}{f.group && list('group', 'SMS or PP', 'SMS and PP', ['SMS', 'PP'])}{(!short || f.hit) && list('hit', 'Order', 'Order', of((r) => r.hit).map((v) => [v, SHOW_HIT[v]]))}
    {sampleFiltered(f) && <Button size="sm" variant="quiet" onClick={() => setFilter(NO_SAMPLE_FILTER)}>Clear</Button>}
  </FilterRow>;
}
type Pick2 = Pick3<ViewProps, 'd' | 'filter' | 'setFilter'>;
type Pick3<T, K extends keyof T> = { [P in K]: T[P] };

/** The four figures on top. A click shows only their samples; a second click shows all. */
export function NowTiles({ d, filter, setFilter }: Pick2) {
  const rows = cutSamples(d.rows, filter, d.today, ['now']);
  return <div className="fl-kpis sl-now" role="group" aria-label="Samples">{([['open', 'Open samples', 'fl-blue'], ['soon', 'Due in 7 days', 'fl-amber'], ['late', 'Delayed', 'fl-red'], ['done', 'Finished', 'fl-green']] as const).map(([k, name, tone]) => { const l = rows.filter((r) => NOW[k](r, d.today)); return (
    <button key={k} type="button" className={`fl-kpi ${tone}`} aria-pressed={filter.now === k} onClick={() => setFilter({ ...filter, now: filter.now === k ? '' : k })}><span>{name}</span><strong data-fx-count>{fmtNum(l.length)}</strong><small>{fmtNum(l.reduce((n, r) => n + r.qty, 0))} pcs</small></button>); })}</div>;
}

/** Every sample step by step. */
function Tracking({ d, filter, setFilter, onOpen, onSaved }: ViewProps) {
  const [wide, setWide] = useState<Set<number>>(new Set()), { tasks, today, sections, stages } = d, [mat, setMat] = useState({ labDip: '', trims: '', yarn: '' });
  const columns = useMemo((): GridColumn<SampleLine>[] => { const c = sampleColumns(today); return [
    c.buyer, c.styleNo, c.kind, c.qty, c.due, c.status, c.labDip, c.trims, c.yarn,
    { key: 'hold', header: 'Delayed step', width: 124, value: (r) => (r.hold >= 0 && !r.ended ? tasks[r.hold].name : ''), render: (r) => (r.hold >= 0 && !r.ended ? <Badge tone="balance">{tasks[r.hold].name}</Badge> : '') },
    ...stages.flatMap((stage, s): GridColumn<SampleLine>[] => (wide.has(s)
      ? tasks.flatMap((t, i) => (t.stage === s ? [{ key: t.key, header: t.name, band: stage, width: 112, value: (r: SampleLine) => WORD[r.cells[i][0]], order: (r: SampleLine) => r.cells[i][1] || '', render: (r: SampleLine) => <TaskCell c={r.cells[i]} /> }] : []))
      : [{ key: `stage${s}`, header: stage, width: 118, filterable: false, value: (r) => { const x = stageCell(as(r), tasks, s); return x.task >= 0 ? `${tasks[x.task].name}${x.late ? `, ${days(x.late)}` : ''}` : WORD[x.state]; }, order: (r) => { const x = stageCell(as(r), tasks, s); return ['late', 'run', 'plan', 'done', 'na'].indexOf(x.state) * 1000 - x.late; },
          render: (r) => { const x = stageCell(as(r), tasks, s); return x.state === 'done' ? <Check size={16} className="ot-done" aria-label="Done" /> : x.state === 'late' ? <span title={tasks[x.task].name}><Badge tone="balance">{days(x.late)}</Badge></span> : x.state === 'run' ? <span className="ot-run" title={`${tasks[x.task].name}, ${tasks[x.task].owner}`}>{tasks[x.task].name}</span> : <span className="ot-plan">{x.state === 'na' ? '–' : fmtDay(x.date)}</span>; } }])),
    c.merchandiser, ...[c.colours, c.brand, c.jobNo, c.delayReason, c.received, c.start].map((x) => ({ ...x, hiddenByDefault: true })),
    { key: 'ref', header: 'DHL no.', width: 120, hiddenByDefault: true, value: (r) => r.sentRef || '' }, { key: 'next', header: 'Next', width: 230, hiddenByDefault: true, value: (r) => r.next },
  ]; }, [stages, tasks, wide, today]);
  const rows = useMemo(() => cutSamples(d.rows, filter, today).sort(byDue), [d.rows, filter, today]);
  const mine = (r: SampleLine) => !r.ended && tasks.some((t, i) => sections.includes(t.owner) && ['run', 'late'].includes(r.cells[i][0])), other = (r: SampleLine) => !r.ended && r.hold >= 0 && !sections.includes(tasks[r.hold].owner);
  const quick: Quick<SampleLine>[] = [
    ...(sections.length ? [{ key: 'mine', label: 'My work due', tone: 'amber' as const, test: mine }, { key: 'other', label: 'Delayed at other sections', tone: 'red' as const, test: other }] : []),
    { key: 'order', label: 'To order', tone: 'amber', test: (r) => r.status === 'To order' }, { key: 'buyer', label: 'Comments due', tone: 'blue', test: (r) => r.status === 'Comments due' }, ...TYPE_QUICK.filter((q) => d.rows.some(q.test)),
  ];
  const flip = (s: number) => setWide((w) => { const n = new Set(w); if (n.has(s)) n.delete(s); else n.add(s); return n; }), every = wide.size === stages.length;
  const save = async (list: SampleLine[]) => { const ids = list.filter((r) => r.from === 'REPORT').map((r) => r.id); try { if (!ids.length) throw new Error('These samples are ordered in the ERP. Open them to change the status'); await post('/merch/sample-tracking/materials', { ids, ...Object.fromEntries(Object.entries(mat).filter(([, v]) => v)) }, 'PATCH'); setMat({ labDip: '', trims: '', yarn: '' }); onSaved(`${fmtNum(ids.length)} samples updated`); } catch (e: any) { onSaved(e.message); } };
  return <>
    <SampleFilters d={d} filter={filter} setFilter={setFilter} />
    <DataGrid storageKey="sample-tracking-2" exportName="sample-tracking" rows={rows} columns={forView(d, columns)} rowKey={(r) => r.id} frozenColumns={2} quick={quick} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here" top={<NowTiles d={d} filter={filter} setFilter={setFilter} />}
      selectable={d.can.merch} bulkActions={(list) => <span className="sl-bulk">{MATERIALS.map(([k, name]) => <Pick key={k} aria-label={name} value={mat[k]} onText={(v) => setMat({ ...mat, [k]: v })} empty={name} options={Object.entries(MATERIAL_MAP[k]).map(([v, [l]]): [string, string] => [v, l])} />)}<Button size="sm" variant="primary" disabled={!Object.values(mat).some(Boolean)} onClick={() => save(list)}>Save</Button></span>}
      toolbarLeft={<div className="fl-seg ot-stages" role="group" aria-label="Show the steps of a stage">{stages.map((n, s) => <button key={n} type="button" aria-pressed={wide.has(s)} onClick={() => flip(s)}>{n}</button>)}<button type="button" aria-pressed={every} onClick={() => setWide(new Set(every ? [] : stages.map((_, s) => s)))}>All steps</button></div>} />
  </>;
}

/** One sample: its colours, its materials, and every step stage by stage. */
function SampleTrack({ row, d, onClose, onStyle, onOwn, onSaved }: { row: SampleLine; d: SampleData; onClose: () => void; onStyle: () => void; onOwn: () => void; onSaved: (t: string) => void }) {
  const now = standing(as(row), d.tasks), edit = d.can.merch && row.from === 'REPORT', [m, setM] = useState({ labDip: row.labDip || '', trims: row.trims || '', yarn: row.yarn || '' }), changed = MATERIALS.filter(([k]) => m[k] !== (row[k] || '')), some = row.colours.some((c) => c.sent !== undefined);
  const save = async () => { await post('/merch/sample-tracking/materials', { ids: [row.id], ...Object.fromEntries(changed.map(([k]) => [k, m[k]])) }, 'PATCH'); onSaved(`${row.styleNo} saved`); onClose(); };
  const [dhl, setDhl] = useState(''), [busy, setBusy] = useState(false), courier = d.can.merch && !!row.track.handover && !row.sentAt && !row.ended, sent = async () => { setBusy(true); try { await post('/merch/sample-tracking/step', { ids: [row.id], step: 'send', day: d.today, note: dhl || undefined }); onSaved(`${row.styleNo} sent`); onClose(); } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } };
  return (
    <SidePanel title={`${row.styleNo} · ${sampleName(row)} sample`} onClose={onClose} onSave={edit ? save : undefined} disabled={!changed.length} extra={<><Button type="button" onClick={onStyle}>Style</Button>{row.sampleStyleId && d.view !== 'team' && <Button type="button" variant="primary" onClick={onOwn}>{row.sheetId ? 'Open sample' : 'Order sample'}</Button>}</>}>
      <div className="fl-wide ot-job">
        <p className="ot-now"><Badge tone={statusTone(row)}>{row.status}</Badge> {row.ended ? '' : now.tone === 'late' ? `${now.what}, ${days(now.late)} at ${now.who}` : now.tone === 'run' ? `${now.what} open at ${now.who}` : ''}</p>
        <p className="ot-facts">{[row.buyer, row.brand, row.jobNo ? displayJobNo(row.jobNo, row.buyer) : '', row.styleName, row.due ? `Due ${fmtDate(row.due)}` : '', row.merchandiser, row.sheetNo, row.coll ? `Collection ${row.coll}` : '', row.finish, row.delayReason, row.note].filter(Boolean).join(' · ')}</p>
        {courier && <p className="sl-bulk" data-enter-area><Text aria-label="DHL no." placeholder="DHL no." maxLength={60} value={dhl} onText={setDhl} /><Button type="button" size="sm" variant="primary" data-enter="save" disabled={busy} onClick={sent}>Sent to buyer</Button></p>}
        {row.returnReason && <p className="ot-facts"><Badge tone="balance">Returned by Sample Planning</Badge> {row.returnReason}</p>}
        <Colours row={row} sent={some} />
        <div className="sl-mat">{MATERIALS.map(([k, name]) => <label key={k} className="fl-f">{name}{edit ? <Pick value={m[k]} onText={(v) => setM({ ...m, [k]: v })} empty="No update" options={Object.entries(MATERIAL_MAP[k]).map(([v, [l]]): [string, string] => [v, l])} /> : <span>{row[k] ? <Status map={MATERIAL_MAP[k]} value={row[k]} /> : 'No update'}</span>}</label>)}</div>
        {d.stages.map((stage, s) => { const c = stageCell(as(row), d.tasks, s); if (c.state === 'na') return null; return (
          <details key={stage} className={`ot-stage is-${c.state}`} open={c.state !== 'done'}>
            <summary><i aria-hidden="true" />{stage}<small>{fmtNum(c.done)} of {fmtNum(c.of)} done</small></summary>
            <ul>{d.tasks.map((t, i) => { const cell = row.cells[i]; if (t.stage !== s || cell[0] === 'na') return null; return (
              <li key={t.key} className={d.sections.includes(t.owner) ? 'is-mine' : undefined}><span>{t.name}</span><small>{t.owner}</small><em>{cell[0] !== 'plan' && fmtDay(cell[1])}</em><b><TaskCell c={cell} /></b></li>); })}</ul>
          </details>); })}
        {(row.sentAt || row.result) && <p className="ot-facts">{[row.sentAt ? `Sent ${fmtDate(row.sentAt)}` : '', row.sentRef ? `DHL ${row.sentRef}` : '', row.result === 'APPROVED' ? 'Approved by the buyer' : row.result === 'REVISE' ? 'To remake' : ''].filter(Boolean).join(' · ')}</p>}
        {row.comments && <p className="ot-now">{row.comments}</p>}
        {row.next && <p className="ot-facts">Next: {row.next}</p>}
      </div>
    </SidePanel>
  );
}
/** A sample has several colours, each with its own quantity. */
export function Colours({ row, sent }: { row: SampleLine; sent?: boolean }) {
  if (!row.colours.length) return null;
  return <table className="sl-colours"><thead><tr><th>Colour</th><th>Qty</th>{sent && <><th>Sewn</th><th>Delivered</th><th>Status</th></>}</tr></thead><tbody>
    {row.colours.map((c, i) => <tr key={i}><td>{c.color}</td><td>{fmtNum(c.qty)}</td>{sent && <><td>{fmtNum(c.sewn || 0)}</td><td>{fmtNum(c.sent || 0)}</td><td>{c.status}</td></>}</tr>)}
    {row.colours.length > 1 && <tr className="is-sum"><td>{fmtNum(row.colours.length)} colours</td><td>{fmtNum(row.qty)}</td>{sent && <><td>{fmtNum(row.sewn)}</td><td>{fmtNum(row.sent)}</td><td /></>}</tr>}
  </tbody></table>;
}
