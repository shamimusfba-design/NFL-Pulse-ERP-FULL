'use client';
import { useRouter } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { barsBy } from '../../lib/bars';
import { fmtDay, fmtNum } from '../../lib/format';
import { cutSamples, NO_SAMPLE_FILTER, NOW, SampleData, SampleFilter, SampleLine, soonDay } from '../../lib/sample-list';
import { QueueSum, sumWork, workOf } from '../../lib/sample-work';
import { useFxScope } from '../fx';
import { weekName, weekOf } from '../../lib/week';
import { Card, Columns, DataGrid, GridColumn, Ring } from '../ui';
import { SampleFilters } from './SampleTracking';

const pcs = (l: SampleLine[]) => `${fmtNum(l.reduce((n, r) => n + r.qty, 0))} pcs`, GROUP: Record<string, string> = { SMS: 'SMS', PP: 'PP', DEV: 'Offer / Dev', OTHER: 'Others' };
/** The sample room today: what is open, late or ready, by week and by type, and one line per section. A section opens its work. */
export function SampleSections({ d }: { d: SampleData }) {
  const { today } = d, router = useRouter(), fx = useFxScope(), [f, setFilter] = useState<SampleFilter>(NO_SAMPLE_FILTER), [week, setWeek] = useState('');
  const cut = (...without: (keyof SampleFilter)[]) => cutSamples(d.rows, f, today, without), parts = (...without: (keyof SampleFilter)[]) => cutSamples(d.room!, f, today, without).filter(inWeek), inWeek = (r: SampleLine) => !week || (r.due ? weekOf(r.due) : 'none') === week, toMake = (r: SampleLine) => !r.ended && r.status !== 'Comments due';
  const all = cut('now').filter(inWeek), sum = useMemo(() => sumWork(workOf(parts(), d.tasks, today), today), [d, f, week, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = all.filter((r) => !r.ended), soon = all.filter((r) => NOW.soon(r, today)), late = all.filter((r) => r.delayed), oldest = late.map((r) => r.due!).sort()[0], ready = workOf(parts('now'), d.tasks, today).filter((w) => w.queue === 'sent' && w.state === 'todo').map((w) => w.row), buyer = open.filter((r) => r.status === 'Comments due'), tna = open.filter((r) => r.tnaState === 'TO_APPROVE');
  const days = Array.from({ length: 8 }, (_, i) => soonDay(today, i)).map((day) => ({ day, n: soon.filter((r) => r.due === day).length })), top = Math.max(1, ...days.map((x) => x.n)), now = (k: string) => setFilter({ ...f, now: f.now === k ? 'open' : k });
  const weeks = barsBy(cut('now').filter(toMake).map((r) => ({ ...r, styleId: r.id, jobNo: null })), (r) => (r.due ? weekOf(r.due) : 'none'), [['blue', (r) => (r.delayed ? 0 : 1)], ['red', (r) => (r.delayed ? 1 : 0)]], { unit: 'samples', sort: 'id', top: 8, keep: week, name: (id) => (id === 'none' ? 'No date' : weekName(id) || id), sub: (l) => pcs(l as unknown as SampleLine[]), rest: (n) => `${n} later` });
  const types = barsBy(cut('group').filter(inWeek).filter(toMake).map((r) => ({ ...r, styleId: r.id, jobNo: null })), (r) => r.group, [['blue', () => 1]], { unit: '', name: (id) => GROUP[id] || id, sub: (l) => pcs(l as unknown as SampleLine[]) }).map((b, i) => ({ ...b, parts: [[b.parts[0][0], (['blue', 'green', 'amber', 'grey'] as const)[i % 4]]] as [number, 'blue' | 'green' | 'amber' | 'grey'][] }));
  const go = (key: string) => router.push(`/modules/sample-room?step=${key}`), n = (key: keyof QueueSum, header: string, width = 104, bad = false): GridColumn<QueueSum> => ({ key, header, width, numeric: true, value: (r) => (r[key] as number) || null, render: (r) => (r[key] ? <span className={bad ? 'mj-bad' : undefined}>{fmtNum(r[key] as number)}</span> : <span className="sd-none">–</span>) });
  const cell = (name: string, l: SampleLine[], small: string, tone: string, pressed: boolean | undefined, click: () => void, more?: React.ReactNode) => <button type="button" className={`sd-cell${tone}`} aria-pressed={pressed} onClick={click}><span><span>{name}</span><strong data-fx-count>{fmtNum(l.length)}</strong><small>{small}</small></span>{more}</button>;
  return <>
    <div className="sd-band" role="group" aria-label="Samples" {...fx}>
      {cell('Open samples', open, pcs(open), '', f.now === 'open', () => setFilter({ ...f, now: 'open' }))}
      {cell('Due in 7 days', soon, pcs(soon), ' is-amber', f.now === 'soon', () => now('soon'), <span className="sd-days" aria-hidden="true">{days.map((x) => <i key={x.day} title={`${fmtDay(x.day)}: ${fmtNum(x.n)}`} style={{ height: `${(x.n / top) * 100}%` }} />)}</span>)}
      {cell('Delayed', late, oldest ? `up to ${fmtNum(Math.round((Date.parse(today) - Date.parse(oldest)) / 864e5))} days` : 'None', ' is-red', f.now === 'late', () => now('late'))}
      {cell('Ready to send', ready, pcs(ready), '', undefined, () => go('sent'))}
      {cell('T&A to approve', tna, 'Sample Planning', ' is-amber', undefined, () => router.push('/modules/sample-room/tna'))}
      {cell('With buyer', buyer, 'comments due', '', f.status === 'Comments due', () => setFilter({ ...f, status: f.status ? '' : 'Comments due' }))}
    </div>
    <div className="sh-band"><div className="is-wide"><Card title="To deliver by week, samples"><Columns items={weeks} picked={week} onPick={(id) => setWeek(week === id ? '' : id)} /></Card></div><Card title="Sample type"><Ring items={types} picked={f.group} onPick={(id) => setFilter({ ...f, group: f.group === id ? '' : id })} /></Card></div>
    <SampleFilters d={d} filter={f} setFilter={(x) => { setFilter(x); if (x === NO_SAMPLE_FILTER) setWeek(''); }} short />
    <DataGrid storageKey="sample-sections" exportName="sample-sections" rows={sum} rowKey={(r) => r.key} frozenColumns={1} onRowClick={(r) => go(r.key)} emptyText="Nothing here" columns={[
      { key: 'name', header: 'Section', width: 150, value: (r) => r.name }, n('todo', 'To do'), { ...n('pcs', 'To do, pcs', 110), unit: 'pcs' }, n('late', 'Delayed', 104, true), n('today', 'Needed today', 120), n('week', 'Next 7 days', 116), n('coming', 'Coming'), n('done', 'Done, 7 days', 120),
    ]} />
  </>;
}
