'use client';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, NO_SAMPLE_FILTER, SampleData, SampleFilter, statusTone } from '../../lib/sample-list';
import { outside } from '../../lib/sample-track';
import { byUrgency, dueDays, inDay, QUEUES, RANK, rankOf, sumWork, Work, workOf } from '../../lib/sample-work';
import { LoadError, post, Tabs, Text, useLists } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, Card, Columns, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { byDue, SampleFilters, sampleColumns, sampleName } from './SampleTracking';
import { SampleOpen } from './SampleOpen';
import { Rank } from './SampleQty';
import { DateInput } from '../ui/DateInput';
import '../merch/merch.css';
import './sample.css';

const styles = (n: number) => `${fmtNum(n)} ${n === 1 ? 'sample' : 'samples'}`;
/** The samples of the sample room, asked again every two minutes. */
export function useSamples() {
  const { data, ready, error, load } = useLists({ t: '/merch/sample-tracking?room=1' }), d: SampleData | undefined = data.t?.styles ? data.t : undefined;
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  return { d, ready, error, load };
}

/** Daily Work: a section picks its step, ticks what it finished and saves the day for all of them together. */
export default function SampleWork() { return <Shell title="Daily Work"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { d, ready, error, load } = useSamples();
  return !ready || !d ? error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} /> : <><LoadError error={error} retry={load} /><Room d={d} load={load} /></>;
}
type Tab = Work['state'];
function Room({ d, load }: { d: SampleData; load: () => void }) {
  const { today } = d, { show } = useToast(), fx = useFxScope(), asked = useSearchParams().get('step') || '', [filter, setFilter] = useState<SampleFilter>(NO_SAMPLE_FILTER), rows = useMemo(() => cutSamples(d.room!, filter, today, ['now']), [d.room, filter, today]), all = useMemo(() => workOf(rows, d.tasks, today), [rows, d.tasks, today]), sum = useMemo(() => sumWork(all, today), [all, today]);
  const [key, setKey] = useState(() => (QUEUES.some((q) => q.key === asked) ? asked : sum.reduce((a, b) => (b.todo && b.todoLate > a.todoLate ? b : a)).key)), queue = QUEUES.find((q) => q.key === key)!, [tab, setTab] = useState<Tab>('todo'), [day, setDay] = useState(''), [open, setOpen] = useState<string | null>(null);
  const pick = (k: string) => { setKey(k); setTab('todo'); setDay(''); window.history.replaceState(null, '', `?step=${k}`); };
  const mine = useMemo(() => all.filter((w) => w.queue === key), [all, key]), days = useMemo(() => dueDays(mine.filter((w) => w.state === (tab === 'done' ? 'todo' : tab)), today), [mine, tab, today]), list = useMemo(() => mine.filter((w) => w.state === tab && (!day || inDay(w, day, today))).sort((a, b) => (tab === 'done' ? (b.on || '').localeCompare(a.on || '') : byUrgency(a, b)) || byDue(a.row, b.row)), [mine, tab, day, today]);
  const out = queue.steps[1]?.[0] === 'printIn' || queue.steps[1]?.[0] === 'embIn', two = queue.steps.length > 1, words = out ? ['To send', 'Out'] : key === 'sent' ? ['To give', 'With merchandiser'] : ['To start', 'Running'];
  const columns = useMemo((): GridColumn<Work>[] => {
    const base = sampleColumns(today), of = (k: string, x: Partial<GridColumn<Work>> = {}): GridColumn<Work> => { const c = base[k]; return { key: c.key, header: c.header, width: c.width, numeric: c.numeric, total: c.total, unit: c.unit, value: (w) => c.value!(w.row), order: c.order && ((w) => c.order!(w.row)), ...x }; };
    return [
      of('buyer'), of('styleNo'), of('kind'), { key: 'colours', header: 'Colours', width: 170, value: (w) => w.row.colours.map((c) => c.color).join(', '), render: (w) => <span title={w.row.colours.map((c) => `${c.color} ${fmtNum(c.qty)} pcs`).join('\n')}>{w.row.colours.map((c) => c.color).join(', ')}</span> }, of('qty', { width: 70 }), { key: 'rank', header: 'Priority', width: 88, value: (w) => RANK[rankOf(w.row, w.late)], order: (w) => rankOf(w.row, w.late), render: (w) => <Rank rank={rankOf(w.row, w.late)} /> },
      ...(tab === 'done' ? [{ key: 'on', header: 'Done on', width: 96, value: (w: Work) => fmtDate(w.on), order: (w: Work) => w.on || '' }] : [
        { key: 'need', header: 'Needed by', width: 116, value: (w: Work) => fmtDate(w.due), order: (w: Work) => w.due || '9', render: (w: Work) => <span className={w.late ? 'mj-bad' : undefined}>{fmtDate(w.due)}{w.est && w.due ? <small className="sw-est" title="The T&A is not approved yet"> est.</small> : null}</span> },
        ...(two ? [{ key: 'next', header: 'Next', width: key === 'sent' ? 140 : 92, value: (w: Work) => words[Number(w.step !== queue.steps[0][0])], render: (w: Work) => <Badge tone={w.step === queue.steps[0][0] ? 'mid' : 'info'}>{words[Number(w.step !== queue.steps[0][0])]}</Badge> }] : []),
        ...(out ? [{ key: 'days', header: 'Days out', width: 86, numeric: true, value: (w: Work) => (w.on ? Math.round((Date.parse(today) - Date.parse(w.on)) / 864e5) : null) }] : []),
      ]),
      ...(out ? [{ key: 'to', header: 'Place', width: 120, value: (w: Work) => (key === 'print' ? w.row.track.printTo : w.row.track.embTo) || (tab === 'done' ? '' : outside(w.row.track, today)?.to || '') }] : []), ...(key === 'sent' && tab === 'done' ? [{ key: 'ref', header: 'DHL no.', width: 120, value: (w: Work) => w.row.sentRef || '' }] : []),
      { key: 'finish', header: 'Print / emb', width: 100, value: (w) => w.row.finish || '' }, { key: 'due', header: 'Delivery', width: 92, value: (w) => fmtDate(w.row.due), order: (w) => w.row.due || '9', render: (w) => <span className={w.row.delayed ? 'mj-bad' : undefined}>{fmtDate(w.row.due)}</span> },
      { key: 'status', header: 'Present status', width: 140, value: (w) => w.row.status, render: (w) => <Badge tone={statusTone(w.row)}>{w.row.status}</Badge> }, of('merchandiser'), of('delayReason'), { key: 'note', header: 'Note', width: 200, value: (w) => w.row.note || '' },
      of('brand', { hiddenByDefault: true }), of('coll', { hiddenByDefault: true }), of('received', { hiddenByDefault: true }), of('jobNo', { hiddenByDefault: true }),
    ];
  }, [today, tab, key, two, out, queue]);
  const quick: Quick<Work>[] = tab === 'done' ? [] : [{ key: 'late', label: 'Delayed', tone: 'red', test: (w) => w.late }, { key: 'today', label: 'Today', tone: 'amber', test: (w) => w.due === today }, ...(two ? [{ key: 'one', label: words[0], tone: 'amber' as const, test: (w: Work) => w.step === queue.steps[0][0] }, { key: 'two', label: words[1], tone: 'blue' as const, test: (w: Work) => w.step === queue.steps[1][0] }] : []), { key: 'sms', label: 'SMS', tone: null, test: (w) => w.row.group === 'SMS' }, { key: 'pp', label: 'PP', tone: null, test: (w) => w.row.group === 'PP' }];
  const saved = useCallback((t: string) => { show(t); load(); }, [show, load]), row = open ? d.room!.find((r) => r.id === open) : null;
  return (
    <div className="fl-page">
      <div className="sd-way" role="group" aria-label="Step">{sum.map((s) => <button key={s.key} type="button" aria-pressed={s.key === key} className={s.todo ? undefined : 'is-zero'} title={`${s.name}: ${styles(s.todo)} to do, ${fmtNum(s.todoLate)} delayed, ${fmtNum(s.coming)} coming`} onClick={() => pick(s.key)}><b>{fmtNum(s.todo)}{s.todoLate > 0 && <em>{fmtNum(s.todoLate)}</em>}</b><span>{s.name}</span></button>)}</div>
      <div className="sh-band" {...fx}><Card title={`${queue.name}, samples by day`}><Columns picked={day} onPick={(id) => { setDay(day === id ? '' : id); if (tab === 'done') setTab('todo'); }} items={days.map((x) => ({ id: x.id, name: x.id === 'late' ? 'Delayed' : x.id === 'later' ? 'Later' : x.id === today ? 'Today' : fmtDay(x.id), parts: [[x.n, x.id === 'late' ? 'red' : x.id === today ? 'amber' : 'blue']], value: styles(x.n), sub: `${fmtNum(x.pcs)} pcs` }))} /></Card></div>
      <SampleFilters d={d} filter={filter} setFilter={setFilter} short />
      <DataGrid key={`${key}-${tab}`} storageKey={`sample-work-${out ? 'out' : two ? 'two' : 'one'}-${tab === 'done' ? 'done' : 'open'}`} exportName={`sample-${key}`} rows={list} columns={columns} rowKey={(w) => w.row.id} frozenColumns={2} quick={quick} onRowClick={(w) => setOpen(w.row.id)} emptyText={tab === 'done' ? 'Nothing done in the last 7 days' : 'Nothing here'} selectable={d.can.room}
        toolbarLeft={<Tabs value={tab} onChange={(t: Tab) => { setTab(t); if (t === 'done') setDay(''); }} items={(['todo', 'coming', 'done'] as const).map((t) => [t, { todo: 'To do', coming: 'Coming', done: 'Done, 7 days' }[t], mine.filter((w) => w.state === t).length])} />}
        bulkActions={(picked) => <Save key={key} queue={queue} picked={picked} back={tab === 'done'} today={today} onSaved={saved} />} />
      {row && <SampleOpen row={row} onClose={() => setOpen(null)} onSaved={saved} />}
    </div>
  );
}

/** The day, and for what leaves the house where it goes; then one button per tick. */
function Save({ queue, picked, back, today, onSaved }: { queue: (typeof QUEUES)[number]; picked: Work[]; back: boolean; today: string; onSaved: (t: string) => void }) {
  const [day, setDay] = useState(today), [note, setNote] = useState(''), [busy, setBusy] = useState(false), word = queue.key === 'sent' ? 'DHL no.' : queue.key === 'print' || queue.key === 'emb' ? 'Place' : '';
  const send = async (step: string, list: Work[], text: string) => { setBusy(true); try {
    const r = await post('/merch/sample-tracking/step', { ids: list.map((w) => w.row.id), step, ...(back ? {} : { day, note: note || undefined }) }), no = r.refused as { styleNo: string; why: string }[];
    onSaved(`${fmtNum(r.done)} ${back ? 'taken back' : `saved, ${text.toLowerCase()}`}${no.length ? `. ${fmtNum(no.length)} not saved: ${no[0].styleNo}, ${no[0].why}` : ''}`);
  } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } };
  if (back) return <Button size="sm" disabled={busy || !picked.length} onClick={() => send(queue.steps.at(-1)![0], picked, '')}>Take back ({fmtNum(picked.length)})</Button>;
  const of = queue.steps.map(([step, text]) => ({ step, text, list: picked.filter((w) => w.step === step) })), first = of.find((x) => x.list.length);
  return <span className="sl-bulk" data-enter-area>
    <DateInput className="fl-input" aria-label="Day" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
    {word && (queue.key === 'sent' ? of[1].list.length > 0 : of[0].list.length > 0) && <Text aria-label={word} placeholder={word} maxLength={60} value={note} onText={setNote} />}
    {of.filter((x) => queue.steps.length === 1 || x.list.length).map((x) => <Button key={x.step} size="sm" variant="primary" data-enter={x === first ? 'save' : undefined} disabled={busy || !day || !x.list.length} onClick={() => send(x.step, x.list, x.text)}>{x.text} ({fmtNum(x.list.length)})</Button>)}
  </span>;
}
