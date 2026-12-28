'use client';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Act, actsOf, byExpected, cutRoom, lineFor, NO_ROOM, RoomData, RoomFilter, RoomRow, targetRows } from '../../lib/room';
import { Field, N, Num, SidePanel, Tabs, Text } from '../fabric/kit';
import { Button, DataGrid, FilterSelect } from '../ui';
import { DateInput } from '../ui/DateInput';
import { Bands, kindOf, pickColumns, RoomFilters, RoomPage, RoomProps, send } from './room';
import { RoomPanel } from './RoomPanel';
import { TargetSetting } from './TargetSetting';

const COLUMNS = pickColumns(['buyer', 'styleNo', 'picture', 'kind', 'color', 'qty', 'now', 'trims', 'expected', 'sewLeft', 'note'], ['merchandiser', 'finish', 'sentLeft', 'delayReason', 'brand', 'coll', 'dyeEnd', 'sewStart', 'sewEnd', 'workOrderNo']);
const DONE: [Act, string][] = [['fabric', 'Fabric ok'], ['comments', 'Comments ok'], ['pattern', 'Pattern ok'], ['cut', 'Cut ok'], ['printOut', 'Print send'], ['embOut', 'Emb. send'], ['printIn', 'Print ok'], ['embIn', 'Emb. ok']];

/** Daily Work: choose a status or a date, tick the samples, and plan or save them together. */
export default function SampleWork() { return <RoomPage title="Daily Work">{(p) => <Page {...p} />}</RoomPage>; }
function Page({ d, saved }: RoomProps) {
  const [tab, setTab] = useState(useSearchParams().get('tab') === 'target' ? 'target' : 'work'), [f, setF] = useState<RoomFilter>(NO_ROOM), [open, setOpen] = useState(''), [enter, setEnter] = useState<{ what: 'SEW' | 'DELIVER'; rows: RoomRow[] } | null>(null);
  const rows = useMemo(() => cutRoom(d.rows, f).sort(byExpected), [d.rows, f]), row = d.rows.find((r) => r.id === open), tabs = <Tabs value={tab} onChange={setTab} items={[['work', 'Work'], ['target', 'Target setting']]} />;
  return <>
    {tab === 'work' ? <>
      <Bands rows={d.rows} f={f} set={setF} />
      <RoomFilters d={d} f={f} set={setF} />
      <DataGrid storageKey="sample-daily-work" exportName="sample-daily-work" rows={rows} columns={COLUMNS} rowKey={(r) => r.id} frozenColumns={3} emptyText="No sample here" onRowClick={(r) => setOpen(r.id)} selectable={d.can.room} toolbarLeft={tabs}
        bulkActions={(picked) => <Bulk d={d} picked={picked} onSaved={saved} onEnter={(what, l) => setEnter({ what, rows: l })} />} />
    </> : <TargetSetting d={d} saved={saved} tabs={tabs} onOpen={setOpen} onEnter={(what, l) => setEnter({ what, rows: l })} />}
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setOpen} onClose={() => setOpen('')} onSaved={saved} />}
    {enter && <EntryPanel {...enter} d={d} onClose={() => setEnter(null)} onSaved={(t) => { setEnter(null); saved(t); }} />}
  </>;
}

/** The day, then one button per thing that the ticked samples can have next, with how many of them. */
function Bulk({ d, picked, onSaved, onEnter }: { d: RoomData; picked: RoomRow[]; onSaved: (t: string) => void; onEnter: (what: 'SEW' | 'DELIVER', rows: RoomRow[]) => void }) {
  const [day, setDay] = useState(d.today), [line, setLine] = useState(''), [busy, setBusy] = useState(false), acts = new Map(picked.map((r) => [r.id, actsOf(r)])), of = (a: Act) => picked.filter((r) => acts.get(r.id)!.includes(a)), planned = (w: 'CUT' | 'SEW') => picked.filter((r) => r.plan[w]);
  const go = async (work: () => Promise<string>) => { setBusy(true); try { onSaved(await work()); } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } }, keys = (l: RoomRow[]) => l.map((r) => r.key);
  // Pieces of the day's plan with the ticked ones in it, against the target of the lines they go to.
  const load = (w: 'CUT' | 'SEW', l: RoomRow[]) => { const at = targetRows(d, w, day), mine = new Set(l.map((r) => line || r.plan[w]?.line || lineFor(r.group))), on = at.filter((t) => mine.has(t.line)), left = (r: RoomRow) => r.qty - (w === 'SEW' ? r.sewn : 0), had = l.filter((r) => r.plan[w] && r.plan[w]!.day <= day && mine.has(r.plan[w]!.line)); const pcs = on.reduce((n, t) => n + t.plan, 0) + l.reduce((n, r) => n + left(r), 0) - had.reduce((n, r) => n + left(r), 0), target = on.reduce((n, t) => n + t.target, 0); return target ? `${fmtNum(pcs)} of ${fmtNum(target)} pcs` : `${fmtNum(pcs)} pcs`; };
  const plan = (w: 'CUT' | 'SEW', name: string) => { const l = of(w === 'CUT' ? 'planCut' : 'planSew'), out = planned(w); return <>{l.length > 0 && <Button size="sm" variant="primary" disabled={busy || !day || day < d.today} onClick={() => go(() => send('plan', { work: w, keys: keys(l), on: true, day, line: line || undefined }, `in the ${name.toLowerCase()} plan of ${fmtDate(day)}`))}>Day {name.toLowerCase()} plan ({fmtNum(l.length)}) · {load(w, l)}</Button>}{out.length > 0 && <Button size="sm" disabled={busy} onClick={() => go(() => send('plan', { work: w, keys: keys(out), on: false }, `taken out of the ${name.toLowerCase()} plan`))}>Out of {name.toLowerCase()} plan ({fmtNum(out.length)})</Button>}</>; };
  return <span className="sl-bulk">
    <DateInput className="fl-input" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value)} />
    {(of('planCut').length > 0 || of('planSew').length > 0) && <FilterSelect aria-label="Line" value={line} onChange={(e) => setLine(e.target.value)}><option value="">Line by sample type</option>{d.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</FilterSelect>}
    {plan('CUT', 'Cutting')}{plan('SEW', 'Sewing')}
    {of('sew').length > 0 && <Button size="sm" onClick={() => onEnter('SEW', of('sew'))}>Sewing qty ({fmtNum(of('sew').length)})</Button>}{of('deliver').length > 0 && <Button size="sm" onClick={() => onEnter('DELIVER', of('deliver'))}>Delivery qty ({fmtNum(of('deliver').length)})</Button>}
    {DONE.map(([a, name]) => { const l = of(a); return l.length > 0 && <Button key={a} size="sm" disabled={busy || !day || day > d.today} onClick={() => go(() => send('steps', { keys: keys(l), step: a, day }, `saved, ${name.toLowerCase()}`))}>{name} ({fmtNum(l.length)})</Button>; })}
  </span>;
}

/** Pieces of one day for many colours. */
function EntryPanel({ what, rows, d, onClose, onSaved }: { what: 'SEW' | 'DELIVER'; rows: RoomRow[]; d: RoomData; onClose: () => void; onSaved: (t: string) => void }) {
  const sew = what === 'SEW', [day, setDay] = useState(d.today), [qty, setQty] = useState<Record<string, string>>({}), left = (r: RoomRow) => (sew ? r.qty - r.sewn : r.sewn - r.sent), had = (r: RoomRow) => (sew ? d.made.find((m) => m.what === 'SEW' && m.key === r.key && m.day === day)?.qty : r.deliveries.find(([x]) => x === day)?.[1]) || 0;
  const typed = rows.filter((r) => qty[r.id] !== undefined && qty[r.id] !== '');
  return <SidePanel title={sew ? 'Sewing qty' : 'Delivery qty'} onClose={onClose} disabled={!typed.length || !day} onSave={async () => onSaved(await send('made', { what, day, rows: typed.map((r) => ({ key: r.key, qty: N(qty[r.id]) + had(r) })) }, sew ? 'sewing entries saved' : 'deliveries saved'))} extra={<Button type="button" onClick={() => setQty(Object.fromEntries(rows.map((r) => [r.id, String(left(r))])))}>Fill the balance</Button>}>
    <Field label="Day" wide><Text type="date" max={d.today} value={day} onText={setDay} /></Field>
    <table className="sr-rows fl-wide"><thead><tr><th>Style</th><th>Type</th><th>Colour</th><th>Balance</th><th>Pcs</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{r.styleNo}</td><td>{kindOf(r)}</td><td>{r.color}</td><td>{fmtNum(left(r))}</td><td><Num step={1} max={left(r)} aria-label={`${r.styleNo} ${r.color}, pcs`} value={qty[r.id] ?? ''} onText={(v) => setQty({ ...qty, [r.id]: v })} /></td></tr>)}</tbody></table>
  </SidePanel>;
}
