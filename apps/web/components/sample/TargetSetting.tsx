'use client';
import React, { useState } from 'react';
import { fmtNum } from '../../lib/format';
import { SAMPLE_LINES, targetOf, targetRows } from '../../lib/room';
import { Field, N, Num, post, SidePanel } from '../fabric/kit';
import { monthText } from '../../lib/week';
import { Button } from '../ui';
import { DateInput } from '../ui/DateInput';
import { RoomProps } from './room';
import { WorkHours } from './WorkHours';

type In = Record<string, { people: string; overtime: string }>;

/** People of each sewing line, kept until they are changed; the target comes from them and the working hours. The samples of the day stand in the day plan. */
export function TargetSetting({ d, saved, tabs, day, setDay }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; day: string; setDay: (day: string) => void }) {
  const [rates, setRates] = useState(false);
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<DateInput className="fl-input" style={{ width: 150 }} aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /><WorkHours d={d} saved={saved} /><span className="spacer" />{d.can.plan && <Button onClick={() => setRates(true)}>Month target and rates</Button>}</div>
    <Target key={day} d={d} day={day} saved={saved} />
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
const Load = ({ plan, target }: { plan: number; target: number }) => <td className={plan > target ? 'mj-bad' : undefined}>{target ? `${fmtNum((plan / target) * 100)}%` : ''}</td>;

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
