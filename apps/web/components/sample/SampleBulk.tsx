'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Act, actsOf, cutLoads, cutRateOf, isPlanned, lineFor, planDay, plannable, planPcs, RoomData, RoomRow, samplesIn, targetRows } from '../../lib/room';
import { Field, N, Num, SidePanel, Text } from '../fabric/kit';
import { Button, FilterSelect } from '../ui';
import { DateInput } from '../ui/DateInput';
import { kindOf, send } from './room';

const DONE: [Act, string][] = [['fabric', 'Fabric ok'], ['comments', 'Comments ok'], ['pattern', 'Pattern ok'], ['cut', 'Cut ok'], ['printOut', 'Print send'], ['embOut', 'Emb. send'], ['printIn', 'Print ok'], ['embIn', 'Emb. ok']];

/** The day, then one button per thing that the ticked samples can have next, with how many of them. */
export function SampleBulk({ d, picked, onSaved, plan: only, start }: { d: RoomData; picked: RoomRow[]; onSaved: (t: string) => void; /** only the plan of this work */ plan?: 'CUT' | 'SEW'; start?: string }) {
  const [enter, setEnter] = useState<{ what: 'SEW' | 'DELIVER'; rows: RoomRow[] } | null>(null), [day, setDay] = useState(start || d.today), [line, setLine] = useState(''), [busy, setBusy] = useState(false), acts = new Map(picked.map((r) => [r.id, actsOf(r)])), of = (a: Act) => picked.filter((r) => acts.get(r.id)!.includes(a)), planned = (w: 'CUT' | 'SEW') => picked.filter((r) => r.plan[w]);
  const go = async (work: () => Promise<string>) => { setBusy(true); try { onSaved(await work()); } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } }, keys = (l: RoomRow[]) => l.map((r) => r.key);
  // Pieces of the day's sewing plan with the ticked ones in it, against the target of the lines they go to.
  const load = (l: RoomRow[]) => { const mine = new Set(l.map((r) => line || r.plan.SEW?.line || lineFor(r.group))), on = targetRows(d, day).filter((t) => mine.has(t.line)), left = (r: RoomRow) => r.qty - r.sewn, had = l.filter((r) => planDay(r, 'SEW', d.today) === day && mine.has(r.plan.SEW!.line)), pcs = on.reduce((n, t) => n + t.plan, 0) + l.reduce((n, r) => n + left(r), 0) - had.reduce((n, r) => n + left(r), 0), target = on.reduce((n, t) => n + t.target, 0); return target ? `${fmtNum(pcs)} of ${fmtNum(target)} pcs` : `${fmtNum(pcs)} pcs`; };
  const cuts = (l: RoomRow[]) => { const mine = new Set(l.map((r) => r.id)), t = cutLoads(d, day, [...d.rows.filter((r) => !mine.has(r.id) && isPlanned(d, r, 'CUT', day)), ...l], (r) => (line && mine.has(r.id) ? line : cutRateOf(r))), can = t.reduce((n, x) => n + x.can, 0); return `${fmtNum(samplesIn(l))} styles, ${fmtNum(l.reduce((n, r) => n + planPcs(r, 'CUT'), 0))} pcs${can ? `, load ${fmtNum((t.reduce((n, x) => n + x.used, 0) / can) * 100)}%` : ''}`; };
  const plan = (w: 'CUT' | 'SEW', name: string) => { const l = picked.filter((r) => plannable(r, w)), out = planned(w); return <>{l.length > 0 && <Button size="sm" variant="primary" data-enter="save" disabled={busy || !day || day < d.today} onClick={() => go(() => send('plan', { work: w, keys: keys(l), on: true, day, line: line || undefined }, `in the ${name.toLowerCase()} plan of ${fmtDate(day)}`))}>Day {name.toLowerCase()} plan ({fmtNum(l.length)}) · {w === 'SEW' ? load(l) : cuts(l)}</Button>}{out.length > 0 && <Button size="sm" disabled={busy} onClick={() => go(() => send('plan', { work: w, keys: keys(out), on: false }, `taken out of the ${name.toLowerCase()} plan`))}>Out of {name.toLowerCase()} plan ({fmtNum(out.length)})</Button>}</>; };
  const one = [...DONE.map(([a]) => a), 'sew' as const, 'deliver' as const].filter((a) => of(a).length).length === 1 ? 'save' : undefined; // Enter only where there is no choice
  return <span className="sl-bulk">
    <DateInput className="fl-input" aria-label="Day" value={day} onChange={(e) => setDay(e.target.value)} />
    {only === 'SEW' && <FilterSelect aria-label="Line" value={line} onChange={(e) => setLine(e.target.value)}><option value="">Line by sample type</option>{d.lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</FilterSelect>}
    {only === 'CUT' && <FilterSelect aria-label="Cutting rate" value={line} onChange={(e) => setLine(e.target.value)}><option value="">Rate by sample type and fabric</option>{d.cutting.rates.map((l) => <option key={l.id} value={l.id}>{cutName(d, l.id)}</option>)}</FilterSelect>}
    {only && plan(only, only === 'CUT' ? 'Cutting' : 'Sewing')}
    {!only && <>{of('sew').length > 0 && <Button size="sm" data-enter={one} onClick={() => setEnter({ what: 'SEW', rows: of('sew') })}>Sewing qty ({fmtNum(of('sew').length)})</Button>}{of('deliver').length > 0 && <Button size="sm" data-enter={one} onClick={() => setEnter({ what: 'DELIVER', rows: of('deliver') })}>Delivery qty ({fmtNum(of('deliver').length)})</Button>}
    {DONE.map(([a, name]) => { const l = of(a); return l.length > 0 && <Button key={a} size="sm" data-enter={one} disabled={busy || !day || day > d.today} onClick={() => go(() => send('steps', { keys: keys(l), step: a, day }, `saved, ${name.toLowerCase()}`))}>{name} ({fmtNum(l.length)})</Button>; })}</>}
    {enter && <EntryPanel {...enter} d={d} onClose={() => setEnter(null)} onSaved={(t) => { setEnter(null); onSaved(t); }} />}
  </span>;
}

/** "Viscose" of the salesman samples, or the team of the small ones. */
export const cutName = (d: Pick<RoomData, 'cutting'>, id: string) => { const l = d.cutting.rates.find((x) => x.id === id)!; return l.unit === 'pcs' ? l.name : d.cutting.teams.find((t) => t.id === l.team)!.name; };

/** Pieces of one day for many colours. */
function EntryPanel({ what, rows, d, onClose, onSaved }: { what: 'SEW' | 'DELIVER'; rows: RoomRow[]; d: RoomData; onClose: () => void; onSaved: (t: string) => void }) {
  const sew = what === 'SEW', [day, setDay] = useState(d.today), [qty, setQty] = useState<Record<string, string>>({}), left = (r: RoomRow) => (sew ? r.qty - r.sewn : r.sewn - r.sent), had = (r: RoomRow) => (sew ? d.made.find((m) => m.what === 'SEW' && m.key === r.key && m.day === day)?.qty : r.deliveries.find(([x]) => x === day)?.[1]) || 0;
  const typed = rows.filter((r) => qty[r.id] !== undefined && qty[r.id] !== '');
  return <SidePanel title={sew ? 'Sewing qty' : 'Delivery qty'} onClose={onClose} disabled={!typed.length || !day} onSave={async () => onSaved(await send('made', { what, day, rows: typed.map((r) => ({ key: r.key, qty: N(qty[r.id]) + had(r) })) }, sew ? 'sewing entries saved' : 'deliveries saved'))} extra={<Button type="button" onClick={() => setQty(Object.fromEntries(rows.map((r) => [r.id, String(left(r))])))}>Fill the balance</Button>}>
    <Field label="Day" wide><Text type="date" max={d.today} value={day} onText={setDay} /></Field>
    <table className="sr-rows fl-wide"><thead><tr><th>Buyer</th><th>Style</th><th>Type</th><th>Colour</th><th>Balance</th><th>Pcs</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{r.buyer}</td><td>{r.styleNo}</td><td>{kindOf(r)}</td><td>{r.color}</td><td>{fmtNum(left(r))}</td><td><Num step={1} max={left(r)} aria-label={`${r.styleNo} ${r.color}, pcs`} value={qty[r.id] ?? ''} onText={(v) => setQty({ ...qty, [r.id]: v })} /></td></tr>)}</tbody></table>
  </SidePanel>;
}
