'use client';
import React, { useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { byExpected, prevDay, SAMPLE_LINES, targetOf, targetRows } from '../../lib/room';
import { Field, N, Num, post, SidePanel, Tabs, Text } from '../fabric/kit';
import { monthText } from '../../lib/week';
import { Button, DataGrid } from '../ui';
import { DateInput } from '../ui/DateInput';
import { pickColumns, RoomProps } from './room';

type Work = 'CUT' | 'SEW';
type In = Record<string, { people: string; hours: string; overtime: string }>;
const COLUMNS = pickColumns(['buyer', 'styleNo', 'picture', 'kind', 'color', 'qty', 'now', 'trims', 'expected', 'sewLeft', 'note']);

/** People and hours of each sewing line; the target comes from them. Below it the samples in the plans. Cut ok and the sewn pcs are entered in the follow-up. */
export function TargetSetting({ d, saved, tabs, onOpen }: Omit<RoomProps, 'load'> & { tabs: React.ReactNode; onOpen: (id: string) => void }) {
  const [day, setDay] = useState(d.today), [work, setWork] = useState<Work>('SEW'), [rates, setRates] = useState(false), rows = useMemo(() => d.rows.filter((r) => r.plan[work] && r.plan[work]!.day <= day).sort(byExpected), [d.rows, work, day]);
  return <>
    <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{tabs}<DateInput className="fl-input" style={{ width: 150 }} aria-label="Day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} /><span className="spacer" />{d.can.plan && <Button onClick={() => setRates(true)}>Month target and rates</Button>}</div>
    <Target key={day} d={d} day={day} saved={saved} />
    <DataGrid storageKey="sample-plan" exportName={`sample-${work === 'SEW' ? 'sewing' : 'cutting'}-plan-${day}`} rows={rows} columns={[...COLUMNS.slice(0, 5), { key: 'line', header: 'Line', width: 150, value: (r) => d.lines.find((l) => l.id === r.plan[work]?.line)?.name || '' }, ...COLUMNS.slice(5)]} rowKey={(r) => r.id} frozenColumns={3} emptyText="No sample in the plan of this day" onRowClick={(r) => onOpen(r.id)}
      toolbarLeft={<Tabs value={work} onChange={(w: Work) => setWork(w)} items={(['SEW', 'CUT'] as const).map((w) => [w, w === 'SEW' ? 'Sewing plan' : 'Cutting plan', d.rows.filter((r) => r.plan[w] && r.plan[w]!.day <= day).length])} />} />
    {rates && <PlanPanel d={d} saved={saved} onClose={() => setRates(false)} />}
  </>;
}

function Target({ d, day, saved }: { d: RoomProps['d']; day: string; saved: (t: string) => void }) {
  const rows = targetRows(d, day), start = (): In => Object.fromEntries(rows.map((r) => [r.line, { people: String(r.people || ''), hours: String(r.hours || ''), overtime: String(r.overtime || '') }])), [v, setV] = useState<In>(start), [busy, setBusy] = useState(false), prev = prevDay(d, day), changed = JSON.stringify(v) !== JSON.stringify(start()), can = d.can.room;
  const target = (r: (typeof rows)[number]) => targetOf({ people: N(v[r.line].people), hours: N(v[r.line].hours), rate: r.rate }), sum = (g: (r: (typeof rows)[number]) => number) => rows.reduce((n, r) => n + g(r), 0), all = sum(target);
  const cell = (r: (typeof rows)[number], k: keyof In[string], name: string, max: number) => <td><Num disabled={!can} max={max} aria-label={`${r.name}, ${name}`} value={v[r.line][k]} onText={(x) => setV({ ...v, [r.line]: { ...v[r.line], [k]: x } })} /></td>;
  const same = () => setV(Object.fromEntries(rows.map((r) => { const x = d.power.find((p) => p.day === prev && p.line === r.line); return [r.line, x ? { people: String(x.people || ''), hours: String(x.hours || ''), overtime: '' } : v[r.line]]; })));
  const save = async () => { setBusy(true); try { await post('/merch/sample-room/targets', { day, rows: rows.map((r) => ({ line: r.line, people: N(v[r.line].people), hours: N(v[r.line].hours), overtime: N(v[r.line].overtime) })) }, 'PUT'); saved('Target saved'); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  return <section className="sr-target" data-enter-area aria-label="Sewing target"><table>
    <thead><tr><th scope="col">Sewing line</th><th>Prev. day target</th><th>Rate, pcs per person per hour</th><th>Manpower</th><th>Hours</th><th>Overtime, man-hours</th><th>Target</th><th>In the plan</th></tr></thead>
    <tbody>{rows.map((r) => <tr key={r.line}><th scope="row">{r.name}</th><td>{fmtNum(r.prevTarget)}</td><td>{fmtNum(r.rate, 1)}</td>{cell(r, 'people', 'manpower', 5000)}{cell(r, 'hours', 'hours', 24)}{cell(r, 'overtime', 'overtime', 100000)}<td><strong>{fmtNum(target(r))}</strong></td><td className={target(r) && r.plan > target(r) ? 'mj-bad' : undefined}>{fmtNum(r.plan)}</td></tr>)}</tbody>
    <tfoot><tr><td>Total</td><td>{fmtNum(sum((r) => r.prevTarget))}</td><td>{can && prev && !changed && !all && <Button size="sm" onClick={same}>Same as previous day</Button>}</td><td>{fmtNum(sum((r) => N(v[r.line].people)))}</td><td>{can && changed && <Button size="sm" variant="primary" data-enter="save" disabled={busy} onClick={save}>Save</Button>}</td><td>{fmtNum(sum((r) => N(v[r.line].overtime)))}</td><td><strong>{fmtNum(all)}</strong></td><td>{fmtNum(sum((r) => r.plan))}</td></tr></tfoot>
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
