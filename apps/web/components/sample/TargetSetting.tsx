'use client';
import React, { useEffect, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { cutLoads, DAY_HOURS, isPlanned, SAMPLE_LINES, targetOf, targetRows, Work } from '../../lib/room';
import { Field, N, Num, post, SidePanel, Tabs } from '../fabric/kit';
import { monthText } from '../../lib/week';
import { Button } from '../ui';
import { DateInput } from '../ui/DateInput';
import { RoomProps } from './room';
import { WorkHours } from './WorkHours';

type In = Record<string, { people: string; overtime: string }>;

/** People of each sewing line, kept until they are changed; the target comes from them and the working hours. The samples of the day stand in the day plan. */
export function TargetSetting({ d, saved, tabs, day, setDay, work, setWork }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; day: string; setDay: (day: string) => void; work: Work; setWork: (work: Work) => void }) {
  const [rates, setRates] = useState(false);
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<Tabs value={work} onChange={(w: Work) => setWork(w)} items={[['SEW', 'Sewing target'], ['CUT', 'Cutting capacity']]} /><DateInput className="fl-input" style={{ width: 150 }} aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /><WorkHours d={d} saved={saved} /><span className="spacer" />{d.can.plan && <Button onClick={() => setRates(true)}>Month target and rates</Button>}</div>
    {work === 'SEW' ? <Target key={day} d={d} day={day} saved={saved} /> : <CuttingCapacity d={d} day={day} saved={saved} />}
    {rates && <PlanPanel d={d} saved={saved} onClose={() => setRates(false)} />}
  </>;
}

function Target({ d, day, saved }: { d: RoomProps['d']; day: string; saved: (t: string) => void }) {
  const rows = targetRows(d, day), start = (): In => Object.fromEntries(rows.map((r) => [r.line, { people: String(r.people || ''), overtime: String(r.overtime || '') }])), [v, setV] = useState<In>(start), [busy, setBusy] = useState(false), changed = JSON.stringify(v) !== JSON.stringify(start()), can = d.can.room;
  const target = (r: (typeof rows)[number]) => targetOf({ people: N(v[r.line].people), hours: r.hours, rate: r.rate }), sum = (g: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + g(r), 0), all = sum(target);
  const cell = (r: (typeof rows)[number], k: keyof In[string], name: string, max: number) => <td><Num disabled={!can || (k === 'people' && day < d.today)} max={max} aria-label={`${r.name}, ${name}`} value={v[r.line][k]} onText={(x) => setV({ ...v, [r.line]: { ...v[r.line], [k]: x } })} /></td>;
  const save = async () => { setBusy(true); try { await post('/merch/sample-room/targets', { day, rows: rows.map((r) => ({ line: r.line, people: N(v[r.line].people), overtime: N(v[r.line].overtime) })) }, 'PUT'); saved('Target saved'); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  return <section className="sr-target" data-enter-area aria-label="Sewing target"><table>
    <thead><tr><th scope="col">Sewing line</th><th>Prev. day target</th><th>Rate, pcs per person per hour</th><th>Manpower</th><th>Overtime, man-hours</th><th>Target</th><th>In the plan</th><th>Load</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.line}><th scope="row">{r.name}</th><td>{fmtNum(r.prevTarget)}</td><td>{fmtNum(r.rate, 1)}</td>{cell(r, 'people', 'manpower', 5000)}{cell(r, 'overtime', 'overtime', 100000)}<td><strong>{fmtNum(target(r))}</strong></td><td className={target(r) && r.plan > target(r) ? 'mj-bad' : undefined}>{fmtNum(r.plan)}</td><Load plan={r.plan} target={target(r)} /></tr>)}</tbody>
    <tfoot><tr><td>Total</td><td>{fmtNum(sum((r) => r.prevTarget))}</td><td>{can && changed && <Button size="sm" variant="primary" data-enter="save" disabled={busy} onClick={save}>Save</Button>}</td><td>{fmtNum(sum((r) => N(v[r.line].people)))}</td><td>{fmtNum(sum((r) => N(v[r.line].overtime)))}</td><td><strong>{fmtNum(all)}</strong></td><td>{fmtNum(sum((r) => r.plan))}</td><Load plan={sum((r) => r.plan)} target={all} /></tr></tfoot>
  </table></section>;
}
/** People and rates of the cutting teams. More people change the rate in the same proportion, unless a rate is typed. */
function CuttingCapacity({ d, day, saved }: { d: RoomProps['d']; day: string; saved: (t: string) => void }) {
  const { teams, rates } = d.cutting, [people, setPeople] = useState<Record<string, string>>({}), [typed, setTyped] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), had = JSON.stringify(d.cutting);
  useEffect(() => { setPeople({}); setTyped({}); }, [had]); // the saved figures are here
  const now = (id: string) => people[id] ?? String(teams.find((t) => t.id === id)!.people || ''), rate = (l: (typeof rates)[number]) => { const old = teams.find((t) => t.id === l.team)!.people, n = N(now(l.team)); return typed[l.id] ?? String(old && n ? Math.round(((l.rate * n) / old) * 10) / 10 : l.rate); };
  const next = { teams: teams.map((t) => ({ ...t, people: N(now(t.id)) })), rates: rates.map((l) => ({ ...l, rate: N(rate(l)) || l.rate })) }, changed = JSON.stringify(next) !== had;
  const loads = cutLoads({ ...d, cutting: next }, day, d.rows.filter((r) => isPlanned(d, r, 'CUT', day))), sum = (g: (t: (typeof loads)[number]) => number) => loads.reduce((n, t) => n + g(t), 0), hours = loads[0].can;
  const save = async () => { setBusy(true); try { await post('/merch/sample-room/cutting', { value: { people: Object.fromEntries(next.teams.map((t) => [t.id, t.people])), rates: Object.fromEntries(next.rates.map((l) => [l.id, l.rate])) } }, 'PUT'); saved('Cutting capacity saved'); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  return <section className="sr-target" data-enter-area aria-label="Cutting capacity"><table>
    <thead><tr><th scope="col">Cutting</th><th>Manpower</th><th>Rate of the team</th><th>Unit</th><th>Capacity, {fmtNum(hours, hours % 1 ? 1 : 0)} hours</th><th>Styles in the plan</th><th>Pcs in the plan</th><th>Load</th></tr></thead>
    <tbody>{loads.map((t) => { const own = rates.filter((l) => l.team === t.team); return own.map((l, i) => { const span = i ? undefined : own.length, day1 = l.unit === 'styles' ? (N(rate(l)) / DAY_HOURS) * hours : N(rate(l)) * hours; return <tr key={l.id}><th scope="row">{l.unit === 'pcs' ? `${t.name}, ${l.name}` : t.name}</th>
      {span && <td rowSpan={span}><Num step={1} max={500} disabled={!d.can.room} aria-label={`${t.name}, manpower`} value={now(t.team)} onText={(v) => setPeople({ ...people, [t.team]: v })} /></td>}
      <td><Num max={10000} disabled={!d.can.room} aria-label={`${t.name}, ${l.name}, rate`} value={rate(l)} onText={(v) => setTyped({ ...typed, [l.id]: v })} /></td><td>{l.unit === 'styles' ? `styles in ${DAY_HOURS} hours` : 'pcs an hour'}</td><td><strong>{fmtNum(day1)}</strong> {l.unit}</td>
      {span && <><td rowSpan={span}>{fmtNum(t.styles)}</td><td rowSpan={span}>{fmtNum(t.pcs)}</td><Load span={span} plan={t.used} target={t.can} /></>}</tr>; }); })}</tbody>
    <tfoot><tr><td>Total</td><td>{fmtNum(next.teams.reduce((n, t) => n + t.people, 0))}</td><td>{d.can.room && changed && <Button size="sm" variant="primary" data-enter="save" disabled={busy} onClick={save}>Save</Button>}</td><td /><td /><td>{fmtNum(sum((t) => t.styles))}</td><td>{fmtNum(sum((t) => t.pcs))}</td><Load plan={sum((t) => t.used)} target={sum((t) => t.can)} /></tr></tfoot>
  </table></section>;
}
const Load = ({ plan, target, span }: { plan: number; target: number; span?: number }) => <td rowSpan={span} className={plan > target ? 'mj-bad' : undefined}>{target ? `${fmtNum((plan / target) * 100)}%` : ''}</td>;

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
