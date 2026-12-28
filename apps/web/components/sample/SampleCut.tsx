'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, NO_SAMPLE_FILTER, SampleData, SampleFilter, statusTone } from '../../lib/sample-list';
import { cutLeft, CutLine, cutLines } from '../../lib/sample-qty';
import { RANK, rankOf } from '../../lib/sample-work';
import { LoadError, post, Tabs } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { EntryBox, useTyped } from './EntryBox';
import { Left, Rank } from './marks';
import { SampleFilters, sampleName } from './SampleTracking';
import { useSamples } from './SampleWork';
import '../merch/merch.css';
import './sample.css';

/** The sample room writes the pieces it cut, by day and colour. */
export default function SampleCut() { return <Shell title="Sample Cutting"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { d, ready, error, load } = useSamples();
  return !ready || !d ? error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} /> : <><LoadError error={error} retry={load} /><Sheet d={d} load={load} /></>;
}
function Sheet({ d, load }: { d: SampleData; load: () => void }) {
  const { today } = d, can = d.can.room, fx = useFxScope(), { show } = useToast(), typed = useTyped(), { map, count } = typed;
  const [filter, setFilter] = useState<SampleFilter>(NO_SAMPLE_FILTER), [tab, setTab] = useState<CutLine['state']>(() => { const l = cutLines(d, d.room!); return !l.some((x) => x.state === 'todo') && l.some((x) => x.state === 'coming') ? 'coming' : 'todo'; }), [late, setLate] = useState(false), [day, setDay] = useState(today), [saved, setSaved] = useState<Record<string, number> | null>(null), [busy, setBusy] = useState(false);
  const loadDay = useCallback(async () => { setSaved(null); try { const r = await api(`/merch/sample-tracking/cut?day=${day}`); setSaved(Object.fromEntries(r.rows.map((x: { key: string; qty: number }) => [x.key, x.qty]))); } catch (e: any) { show(e.message); } }, [day, show]);
  useEffect(() => { loadDay(); }, [loadDay]);
  const lines = useMemo(() => cutLines(d, cutSamples(d.room!, filter, today, ['now'])), [d, filter, today]), of = (s: CutLine['state']) => lines.filter((l) => l.state === s), open = lines.filter((l) => l.state !== 'done'), behind = open.filter((l) => l.late), list = useMemo(() => lines.filter((l) => (late ? l.state !== 'done' && l.late : l.state === tab)), [lines, tab, late]);
  const columns = useMemo((): GridColumn<CutLine>[] => [
    { key: 'buyer', header: 'Buyer', width: 104, value: (l) => l.row.buyer }, { key: 'styleNo', header: 'Style', width: 160, value: (l) => l.row.styleNo }, { key: 'color', header: 'Colour', width: 150, value: (l) => l.color }, { key: 'kind', header: 'Sample type', width: 104, value: (l) => sampleName(l.row) },
    { key: 'rank', header: 'Priority', width: 88, value: (l) => RANK[rankOf(l.row, l.late)], order: (l) => rankOf(l.row, l.late), render: (l) => <Rank rank={rankOf(l.row, l.late)} /> }, { key: 'qty', header: 'Pcs', width: 64, numeric: true, total: true, value: (l) => l.qty },
    { key: 'start', band: 'Cutting T&A', header: 'Start', width: 92, value: (l) => fmtDate(l.start), order: (l) => l.start || '9' }, { key: 'end', band: 'Cutting T&A', header: 'End', width: 92, value: (l) => fmtDate(l.due), order: (l) => l.due || '9', render: (l) => <span className={l.late ? 'mj-bad' : undefined}>{fmtDate(l.due)}</span> },
    { key: 'in', header: 'Fabric in, kg', width: 100, numeric: true, value: (l) => l.cloth?.deliveredKg || null },
    { key: 'day', band: 'Cut', header: day === today ? 'Today' : fmtDate(day), width: 88, numeric: true, total: true, value: (l) => saved?.[l.key] ?? null, render: (l) => (can && saved ? <EntryBox key={`${day}|${saved[l.key]}`} id={`cut|${l.key}`} start={saved[l.key] ? String(saved[l.key]) : ''} typed={{ map, count }} label={`Cut, ${l.row.styleNo} ${l.color}`} kind="pcs" /> : fmtNum(saved?.[l.key])) },
    { key: 'all', band: 'Cut', header: 'Total', width: 80, numeric: true, total: true, value: (l) => l.cut || null }, { key: 'left', band: 'Cut', header: 'Balance', width: 84, numeric: true, total: true, value: cutLeft, render: (l) => <Left left={cutLeft(l)} late={l.late} /> },
    { key: 'status', header: 'Present status', width: 134, value: (l) => l.row.status, render: (l) => <Badge tone={statusTone(l.row)}>{l.row.status}</Badge> }, { key: 'delivery', header: 'Delivery', width: 92, value: (l) => fmtDate(l.row.due), order: (l) => l.row.due || '9' }, { key: 'merchandiser', header: 'Merchandiser', width: 118, value: (l) => l.row.merchandiser || '' }, { key: 'note', header: 'Remarks', width: 200, value: (l) => l.row.note || '' },
  ], [can, day, today, saved, map, count]);
  const quick: Quick<CutLine>[] = [{ key: 'special', label: 'Special', tone: 'red', test: (l) => l.priority }, { key: 'pp', label: 'PP', tone: 'blue', test: (l) => l.row.group === 'PP' }, { key: 'sms', label: 'SMS', tone: null, test: (l) => l.row.group === 'SMS' }, { key: 'part', label: 'Partly cut', tone: null, test: (l) => l.cut > 0 && cutLeft(l) > 0 }];
  const save = async () => {
    setBusy(true); try {
      const r = await post('/merch/sample-tracking/cut', { day, rows: [...map].map(([id, v]) => ({ key: id.slice(4), qty: Number(v) || 0 })) }), no = r.refused as { styleNo: string; why: string }[];
      map.clear(); count(); show(no.length ? `${fmtNum(r.done)} saved. ${fmtNum(no.length)} not saved: ${no[0].styleNo}, ${no[0].why}` : 'Saved'); load(); loadDay();
    } catch (e: any) { show(e.message); } finally { setBusy(false); }
  };
  const pcs = (l: CutLine[]) => `${fmtNum(l.reduce((t, x) => t + x.qty, 0))} pcs`, colours = (l: CutLine[]) => `${fmtNum(l.length)} ${l.length === 1 ? 'colour' : 'colours'}`, made = saved ? lines.filter((l) => saved[l.key]) : [], pickTab = (t: CutLine['state']) => { setTab(t); setLate(false); };
  const figure = (name: string, value: string, small: string, tone = '', on?: () => void, pressed?: boolean) => <button key={name} type="button" className={`sd-cell ${tone}`} aria-pressed={pressed} disabled={!on} onClick={on}><span><span>{name}</span><strong data-fx-count>{value}</strong><small>{small}</small></span></button>;
  return (
    <div className="fl-page">
      <div className="sd-band is-four" role="group" aria-label="Colours" {...fx}>
        {figure('Colours to do', fmtNum(of('todo').length), pcs(of('todo')), 'is-amber', () => pickTab('todo'), !late && tab === 'todo')}
        {figure('Delayed', fmtNum(behind.length), pcs(behind), behind.length ? 'is-red' : '', () => setLate(!late), late)}
        {figure('Balance to cut', `${fmtNum(open.reduce((t, l) => t + cutLeft(l), 0))} pcs`, colours(open.filter((l) => cutLeft(l) > 0)))}
        {figure(day === today ? 'Cut today' : `Cut ${fmtDate(day)}`, `${fmtNum(made.reduce((t, l) => t + saved![l.key], 0))} pcs`, colours(made))}
      </div>
      <SampleFilters d={d} filter={filter} setFilter={setFilter} short materials={[]} />
      <div data-enter-area><DataGrid storageKey="sample-qty-cut" exportName="sample-cut" rows={list} columns={columns} rowKey={(l) => l.key} frozenColumns={3} quick={quick} emptyText="Nothing here"
        toolbarLeft={<span className="sl-bulk"><Tabs value={late ? ('' as CutLine['state']) : tab} onChange={pickTab} items={([['todo', 'To do'], ['coming', 'Coming'], ['done', 'Done']] as const).map(([k, l]) => [k, l, of(k).length])} />
          {can && <><DateInput className="fl-input" aria-label="Day" value={day} max={today} disabled={typed.n > 0} onChange={(e) => e.target.value && setDay(e.target.value)} /><Button size="sm" variant="primary" data-enter="save" disabled={busy || !typed.n} onClick={save}>Save{typed.n ? ` (${fmtNum(typed.n)})` : ''}</Button></>}</span>} /></div>
    </div>
  );
}
