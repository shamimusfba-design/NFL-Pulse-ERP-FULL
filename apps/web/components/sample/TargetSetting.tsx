'use client';
import React, { useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { byExpected, prevDay, RoomRow, SAMPLE_LINES, targetOf, targetRows } from '../../lib/room';
import { Field, N, Num, post, SidePanel, Tabs, Text } from '../fabric/kit';
import { monthText } from '../../lib/week';
import { Button, DataGrid } from '../ui';
import { DateInput } from '../ui/DateInput';
import { pickColumns, RoomProps } from './room';

type Work = 'CUT' | 'SEW';
type In = Record<string, { people: string; hours: string; rate: string; overtime: string }>;
const COLUMNS = pickColumns(['buyer', 'styleNo', 'picture', 'kind', 'color', 'qty', 'now', 'trims', 'expected', 'sewLeft', 'note']);

/** People and hours of each line; the target comes from them. Sewing above, cutting below, then the samples in the plan. */
export function TargetSetting({ d, saved, tabs, onOpen, onEnter }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; onOpen: (id: string) => void; onEnter: (what: 'SEW', rows: RoomRow[]) => void }) {
  const [day, setDay] = useState(d.today), [work, setWork] = useState<Work>('SEW'), [rates, setRates] = useState(false), rows = useMemo(() => d.rows.filter((r) => r.plan[work] && r.plan[work]!.day <= day).sort(byExpected), [d.rows, work, day]);
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<DateInput className="fl-input" style={{ width: 150 }} aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /><span className="spacer" />{d.can.plan && <Button onClick={() => setRates(true)}>Month target and rates</Button>}</div>
    <Part key={`SEW${day}`} d={d} work="SEW" day={day} saved={saved} /><Part key={`CUT${day}`} d={d} work="CUT" day={day} saved={saved} />
    <DataGrid storageKey="sample-plan" exportName={`sample-${work === 'SEW' ? 'sewing' : 'cutting'}-plan-${day}`} rows={rows} columns={[...COLUMNS.slice(0, 5), { key: 'line', header: 'Line', width: 150, value: (r) => d.lines.find((l) => l.id === r.plan[work]?.line)?.name || '' }, ...COLUMNS.slice(5)]} rowKey={(r) => r.id} frozenColumns={3} emptyText="No sample in the plan of this day" onRowClick={(r) => onOpen(r.id)} selectable={d.can.room && work === 'SEW'} bulkActions={(l) => <Button size="sm" variant="primary" disabled={!l.length} onClick={() => onEnter('SEW', l)}>Sewing qty ({fmtNum(l.length)})</Button>}
      toolbarLeft={<Tabs value={work} onChange={(w: Work) => setWork(w)} items={(['SEW', 'CUT'] as const).map((w) => [w, w === 'SEW' ? 'Sewing plan' : 'Cutting plan', d.rows.filter((r) => r.plan[w] && r.plan[w]!.day <= day).length])} />} />
    {rates && <PlanPanel d={d} saved={saved} onClose={() => setRates(false)} />}
  </>;
}

function Part({ d, work, day, saved }: { d: RoomProps['d']; work: Work; day: string; saved: (t: string) => void }) {
  const sew = work === 'SEW', rows = targetRows(d, work, day), start = (): In => Object.fromEntries(rows.map((r) => [r.line, { people: String(r.people || ''), hours: String(r.hours || ''), rate: String(r.rate || ''), overtime: String(r.overtime || '') }])), [v, setV] = useState<In>(start), [busy, setBusy] = useState(false), prev = prevDay(d, work, day), changed = JSON.stringify(v) !== JSON.stringify(start()), can = d.can.room;
  const num = (x: string) => N(x), of = (l: string) => ({ people: num(v[l].people), hours: num(v[l].hours), rate: num(v[l].rate) }), target = (l: string) => targetOf(work, of(l)), sum = (g: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + g(r), 0);
  const cell = (l: string, k: keyof In[string], name: string, max: number) => <td><Num disabled={!can} max={max} aria-label={`${sew ? 'Sewing' : 'Cutting'}, ${rows.find((r) => r.line === l)!.name}, ${name}`} value={v[l][k]} onText={(x) => setV({ ...v, [l]: { ...v[l], [k]: x } })} /></td>;
  const same = () => { const p = d.power.filter((x) => x.work === work && x.day === prev); setV(Object.fromEntries(rows.map((r) => { const x = p.find((y) => y.line === r.line); return [r.line, x ? { people: String(x.people || ''), hours: String(x.hours || ''), rate: sew ? v[r.line].rate : String(x.rate || ''), overtime: '' } : v[r.line]]; }))); };
  const save = async () => { setBusy(true); try { await post('/merch/sample-room/targets', { day, work, rows: rows.map((r) => ({ line: r.line, ...of(r.line), ...(sew ? { rate: undefined } : {}), overtime: num(v[r.line].overtime) })) }, 'PUT'); saved(`${sew ? 'Sewing' : 'Cutting'} target saved`); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : ''), all = sum((r) => target(r.line));
  return <section className="sr-target" data-enter-area aria-label={sew ? 'Sewing target' : 'Cutting target'}><table>
    <thead><tr><th scope="col">{sew ? 'Sewing' : 'Cutting'}</th><th>Prev. day target</th><th>Prev. day production</th><th className="is-edge">{sew ? 'Rate, pcs per person per hour' : 'Pcs per hour'}</th><th>Manpower</th><th>Hours</th>{sew && <th>Overtime, man-hours</th>}<th>Target</th><th className="is-edge">In the plan</th><th>Production</th><th>Achieved</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.line}><th scope="row">{r.name}</th><td>{fmtNum(r.prevTarget)}</td><td>{fmtNum(r.prevMade)}</td>{sew ? <td className="is-edge">{fmtNum(r.rate, 1)}</td> : <td className="is-edge"><Num disabled={!can} max={100000} aria-label={`Cutting, ${r.name}, pcs per hour`} value={v[r.line].rate} onText={(x) => setV({ ...v, [r.line]: { ...v[r.line], rate: x } })} /></td>}{cell(r.line, 'people', 'manpower', 5000)}{cell(r.line, 'hours', 'hours', 24)}{sew && cell(r.line, 'overtime', 'overtime', 100000)}<td><strong>{fmtNum(target(r.line))}</strong></td><td className={`is-edge${target(r.line) && r.plan > target(r.line) ? ' mj-bad' : ''}`}>{fmtNum(r.plan)}</td><td>{fmtNum(r.made)}</td><td>{pct(r.made, target(r.line))}</td></tr>)}</tbody>
    <tfoot><tr><td>Total</td><td>{fmtNum(sum((r) => r.prevTarget))}</td><td>{fmtNum(sum((r) => r.prevMade))}</td><td className="is-edge">{can && prev && !changed && !all && <Button size="sm" onClick={same}>Same as previous day</Button>}</td><td>{fmtNum(sum((r) => num(v[r.line].people)))}</td><td>{can && changed && <Button size="sm" variant="primary" data-enter="save" disabled={busy} onClick={save}>Save</Button>}</td>{sew && <td>{fmtNum(sum((r) => num(v[r.line].overtime)))}</td>}<td><strong>{fmtNum(all)}</strong></td><td className="is-edge">{fmtNum(sum((r) => r.plan))}</td><td>{fmtNum(sum((r) => r.made))}</td><td>{pct(sum((r) => r.made), all)}</td></tr></tfoot>
  </table></section>;
}

const nextMonth = (m: string) => { const [y, n] = m.split('-').map(Number); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; };
/** Planning: the target of this month and the next one, and the productivity of the lines. */
export function PlanPanel({ d, saved, onClose }: Omit<RoomProps, 'load'> & { onClose: () => void }) {
  const now = d.today.slice(0, 7), months = [now, nextMonth(now)], [m, setM] = useState<Record<string, Record<string, string>>>(() => Object.fromEntries(months.map((x) => [x, { pcs: String(d.months[x]?.pcs || ''), styles: String(d.months[x]?.styles || ''), overtime: String(d.months[x]?.overtime || '') }]))), [r, setR] = useState<Record<string, string>>(() => Object.fromEntries(d.lines.map((l) => [l.id, String(l.rate)])));
  const save = async () => { await post('/merch/sample-room/months', { value: { ...d.months, ...Object.fromEntries(months.map((x) => [x, Object.fromEntries(Object.entries(m[x]).map(([k, v]) => [k, N(v)]))])) } }, 'PUT'); if (d.lines.some((l) => N(r[l.id]) !== l.rate)) await post('/merch/sample-room/lines', { value: Object.fromEntries(Object.entries(r).map(([k, v]) => [k, N(v)])) }, 'PUT'); saved('Month target and rates saved'); onClose(); };
  return <SidePanel title="Month target and rates" onClose={onClose} onSave={save}>
    {months.map((x) => <React.Fragment key={x}><h3 className="sm-sec">{monthText(x)}</h3>{([['pcs', 'Pieces'], ['styles', 'Styles'], ['overtime', 'Overtime budget, man-hours']] as const).map(([k, name]) => <Field key={k} label={name}><Num step={1} value={m[x][k]} onText={(v) => setM({ ...m, [x]: { ...m[x], [k]: v } })} /></Field>)}</React.Fragment>)}
    <h3 className="sm-sec">Pcs per person per hour</h3>{SAMPLE_LINES.map((l) => <Field key={l.id} label={l.name}><Num step={0.1} min={0.1} max={100} required value={r[l.id]} onText={(v) => setR({ ...r, [l.id]: v })} /></Field>)}
  </SidePanel>;
}
