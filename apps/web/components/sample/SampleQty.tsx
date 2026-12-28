'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, NO_SAMPLE_FILTER, SampleData, SampleFilter, statusTone } from '../../lib/sample-list';
import { leftOf, madeOf, Mode, MODES, pendingDays, slotOf, tnaOf, QtyKind, QtyLine, qtyLines } from '../../lib/sample-qty';
import { RANK, rankOf } from '../../lib/sample-work';
import { LoadError, Num, post, Tabs, Text } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { SampleFilters, sampleName } from './SampleTracking';
import { useSamples } from './SampleWork';
import '../merch/merch.css';
import './sample.css';

const TITLE: Record<Mode, string> = { knit: 'Sample Knitting', dye: 'Sample Dyeing', cut: 'Sample Cutting' }, DONE: Record<QtyKind, string> = { KNIT: 'Knitted', GREY: 'Given to dyeing', DYE: 'Dyed', DELIVER: 'Delivered', CUT: 'Cut' };
/** Special, PP or Delayed, as a badge. */
export const Rank = ({ rank }: { rank: number }) => (rank < 3 ? <Badge tone={rank === 1 ? 'info' : 'balance'}>{RANK[rank]}</Badge> : null);
/** What is still to make, in red while the day is past. */
export const Left = ({ left, late }: { left: number | null; late: boolean }) => (left === null ? <span className="sd-none">–</span> : left === 0 ? <Badge tone="done">Full</Badge> : <span className={late ? 'mj-bad' : undefined}>{fmtNum(left)}</span>);

/** What a section writes beside its figures, in the order of its sheet for bulk. */
const WORDS: Record<Mode, [key: string, header: string, width: number, band?: string][]> = {
  knit: [['fabric', 'Fabric', 150], ['gsm', 'GSM', 72], ['yarn', 'Yarn count', 110], ['lot', 'Yarn lot', 90], ['machine', 'Machine or factory', 124]],
  dye: [['fabric', 'Fabric', 150], ['gsm', 'GSM', 72], ['width', 'Width', 80], ['dyeAt', 'Factory or machine', 124], ['batch', 'Batch no.', 110]], cut: [],
};
/** A section writes what it made today for every colour; the sample room sees it at once. */
export default function SampleQty({ mode }: { mode: Mode }) { return <Shell title={TITLE[mode]}><ToastProvider><Page mode={mode} /></ToastProvider></Shell>; }
function Page({ mode }: { mode: Mode }) {
  const { d, ready, error, load } = useSamples();
  return !ready || !d ? error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} /> : <><LoadError error={error} retry={load} /><Sheet d={d} load={load} mode={mode} /></>;
}
/** Knitted and not with dyeing yet. */
const toGive = (l: QtyLine) => (l.knit > l.grey ? Math.round((l.knit - l.grey) * 100) / 100 : null);
/** A box keeps its own text, so that the table is not drawn again with every key. What was typed waits in `typed` until it is saved. */
function Box({ id, start, typed, count, label, whole, text, date }: { id: string; start: string; typed: Map<string, string>; count: () => void; label: string; whole?: boolean; text?: boolean; date?: boolean }) {
  const [v, setV] = useState(typed.get(id) ?? start);
  if (date) return <DateInput className="fl-input sq-in" aria-label={label} value={v} onChange={(e) => { const x = e.target.value; setV(x); if (x === start) typed.delete(id); else typed.set(id, x); count(); }} />;
  if (text) return <Text className="sq-in" aria-label={label} maxLength={200} value={v} onText={(x) => { setV(x); if (x === start) typed.delete(id); else typed.set(id, x); count(); }} />;
  return <Num className="sq-in" aria-label={label} step={whole ? 1 : 'any'} value={v} onFocus={(e) => e.currentTarget.select()} onText={(x) => { setV(x); if (x === start) typed.delete(id); else typed.set(id, x); count(); }} />;
}
function Sheet({ d, load, mode }: { d: SampleData; load: () => void; mode: Mode }) {
  const { today } = d, { kinds } = MODES[mode], unit = mode === 'cut' ? 'pcs' : 'kg', needKey = mode === 'knit' ? 'knitKg' : 'finishKg', can = kinds.every((k) => d.can.kinds.includes(k)), fx = useFxScope(), { show } = useToast();
  const [filter, setFilter] = useState<SampleFilter>(NO_SAMPLE_FILTER), [tab, setTab] = useState<QtyLine['state']>(() => { const l = qtyLines(d, d.room!, mode); return !l.some((x) => x.state === 'todo') && l.some((x) => x.state === 'coming') ? 'coming' : 'todo'; }), [now, setNow] = useState(''), [day, setDay] = useState(today), [saved, setSaved] = useState<Record<string, number> | null>(null), [busy, setBusy] = useState(false), typed = useRef(new Map<string, string>()), [n, setN] = useState(0), count = useCallback(() => setN(typed.current.size), []);
  const loadDay = useCallback(async () => { setSaved(null); try { const r = await api(`/merch/sample-tracking/quantities?day=${day}`); setSaved(Object.fromEntries(r.rows.map((x: { key: string; kind: string; qty: number }) => [`${x.kind}|${x.key}`, x.qty]))); } catch (e: any) { show(e.message); } }, [day, show]);
  useEffect(() => { loadDay(); }, [loadDay]);
  const lines = useMemo(() => qtyLines(d, cutSamples(d.room!, filter, today, ['now']), mode), [d, filter, today, mode]), of = (s: QtyLine['state']) => lines.filter((l) => l.state === s), open = lines.filter((l) => l.state !== 'done'), todo = of('todo'), sum = (l: QtyLine[], k: QtyKind) => Math.round(l.reduce((t, x) => t + (leftOf(x, k) || 0), 0)), dayOf = (k: QtyKind) => (saved ? lines.reduce((t, l) => t + (saved[`${k}|${l.key}`] || 0), 0) : 0);
  const list = useMemo(() => (now === 'late' ? lines.filter((l) => l.state !== 'done' && l.late) : lines.filter((l) => l.state === tab)), [lines, tab, now]);
  const columns = useMemo((): GridColumn<QtyLine>[] => {
    const box = (l: QtyLine, id: string, start: number | null | undefined, label: string) => <Box key={`${day}|${id}|${start ?? ''}`} id={id} start={start ? String(start) : ''} typed={typed.current} count={count} label={`${label}, ${l.row.styleNo} ${l.color}`} whole={mode === 'cut'} />;
    const said = (l: QtyLine, k: string) => l.info[k] ?? (k === 'fabric' ? [...new Set((l.row.fabric || []).map((f) => f[1]).filter(Boolean))].join(', ') : ''), word = (k: string, header: string, width: number, band?: string): GridColumn<QtyLine> => ({ key: k, header, width, band, value: (l) => said(l, k), render: (l) => (can ? <Box key={`${k}|${l.key}|${said(l, k)}`} id={`${k}|${l.key}`} start={said(l, k)} typed={typed.current} count={count} label={`${header}, ${l.row.styleNo} ${l.color}`} text /> : said(l, k)) });
    const tna = (m: Mode, band: string, edit = false): GridColumn<QtyLine>[] => (['start', 'end'] as const).map((k) => { const id = `${m}${k === 'start' ? 'Start' : 'End'}`, past = (l: QtyLine) => k === 'end' && m === mode && l.late; return { key: id, band, header: k === 'start' ? 'Start' : 'End', width: edit && m !== 'cut' ? 136 : 92, value: (l) => fmtDate(tnaOf(l, m)[k]), order: (l) => tnaOf(l, m)[k] || '9',
      render: (l) => { const day = tnaOf(l, m)[k]; return <span className={past(l) ? 'mj-bad' : undefined}>{edit && m !== 'cut' ? <Box key={`${id}|${l.key}|${day}`} id={`${id}|${l.key}`} start={day || ''} typed={typed.current} count={count} label={`${band} ${k}, ${l.row.styleNo} ${l.color}`} date /> : fmtDate(day)}</span>; } }; });
    return [
      { key: 'buyer', header: 'Buyer', width: 104, value: (l) => l.row.buyer }, { key: 'styleNo', header: 'Style', width: 160, value: (l) => l.row.styleNo }, { key: 'color', header: 'Colour', width: 150, value: (l) => l.color }, { key: 'kind', header: 'Sample', width: 104, value: (l) => sampleName(l.row) },
      { key: 'rank', header: 'Priority', width: 88, value: (l) => RANK[rankOf(l.row, l.late)], order: (l) => rankOf(l.row, l.late), render: (l) => <Rank rank={rankOf(l.row, l.late)} /> }, { key: 'qty', header: 'Pcs', width: 64, numeric: true, total: true, value: (l) => l.qty },
      ...(mode === 'dye' ? tna('knit', 'Knitting T&A') : []), ...tna(mode, { knit: 'Knitting T&A', dye: 'Dyeing T&A', cut: 'Cutting T&A' }[mode], can),
      ...(mode === 'cut' ? [{ key: 'in', header: 'Fabric in, kg', width: 100, numeric: true, value: (l: QtyLine) => l.deliver || null }] : [{ key: 'need', header: mode === 'dye' ? 'Finished required, kg' : 'Required, kg', width: 104, numeric: true, total: true, value: (l: QtyLine) => l[needKey], render: (l: QtyLine) => (can ? box(l, `${needKey}|${l.key}`, l[needKey], 'Required kg') : fmtNum(l[needKey])) }]),
      ...(mode === 'dye' ? [{ key: 'knit', band: 'Knitting, kg', header: 'Knitted', width: 82, numeric: true, total: true, value: (l: QtyLine) => l.knit || null }, { key: 'knit-left', band: 'Knitting, kg', header: 'Balance', width: 82, numeric: true, total: true, value: (l: QtyLine) => leftOf(l, 'KNIT'), render: (l: QtyLine) => <Left left={leftOf(l, 'KNIT')} late={l.late} /> }, { key: 'grey', band: 'Knitting, kg', header: 'Received', width: 86, numeric: true, total: true, value: (l: QtyLine) => l.grey || null }] : []),
      ...kinds.flatMap((k): GridColumn<QtyLine>[] => [
        { key: `${k}-day`, band: DONE[k], header: day === today ? 'Today' : fmtDate(day), width: 88, numeric: true, total: true, value: (l) => saved?.[`${k}|${l.key}`] ?? null, render: (l) => (can && saved ? box(l, `${k}|${l.key}`, saved[`${k}|${l.key}`], DONE[k]) : fmtNum(saved?.[`${k}|${l.key}`])) },
        { key: `${k}-all`, band: DONE[k], header: 'Total', width: 80, numeric: true, total: true, value: (l) => madeOf(l, k) || null }, { key: `${k}-left`, band: DONE[k], header: k === 'GREY' ? 'To give' : 'Balance', width: 84, numeric: true, total: true, value: (l) => (k === 'GREY' ? toGive(l) : leftOf(l, k)), render: (l) => (k === 'GREY' ? fmtNum(toGive(l)) : <Left left={leftOf(l, k)} late={l.late} />) },
      ]),
      ...(mode === 'cut' ? [] : [word(mode === 'knit' ? 'knitNote' : 'dyeNote', 'Hold reason', 180)]), ...(mode === 'dye' ? [{ key: 'knitHold', header: 'Knitting hold reason', width: 160, value: (l: QtyLine) => l.info.knitNote || '' }] : []),
      ...(mode === 'cut' ? [] : [{ key: 'slot', header: 'Slot', width: 60, value: (l: QtyLine) => slotOf(l.due) }]), ...WORDS[mode].map(([k, h, w]) => word(k, h, w)),
      ...(mode === 'dye' ? [{ key: 'pending', header: 'Delivery pending, days', width: 104, numeric: true, value: (l: QtyLine) => pendingDays(l, today) }, word('challan', 'Challan no.', 104)] : []),
      { key: 'status', header: 'Present status', width: 134, value: (l) => l.row.status, render: (l) => <Badge tone={statusTone(l.row)}>{l.row.status}</Badge> }, { key: 'delivery', header: 'Delivery', width: 92, value: (l) => fmtDate(l.row.due), order: (l) => l.row.due || '9' }, { key: 'merchandiser', header: 'Merchandiser', width: 118, value: (l) => l.row.merchandiser || '' }, { key: 'note', header: 'Sample note', width: 200, value: (l) => l.row.note || '' },
    ];
  }, [mode, kinds, needKey, can, day, today, saved, count]);
  const quick: Quick<QtyLine>[] = [{ key: 'special', label: 'Special', tone: 'red', test: (l) => l.priority }, ...(mode === 'cut' ? [] : [{ key: 'hold', label: 'On hold', tone: 'red' as const, test: (l: QtyLine) => !!(l.info[mode === 'knit' ? 'knitNote' : 'dyeNote']) }]), { key: 'pp', label: 'PP', tone: 'blue', test: (l) => l.row.group === 'PP' }, { key: 'sms', label: 'SMS', tone: null, test: (l) => l.row.group === 'SMS' }, ...(mode === 'cut' ? [] : [{ key: 'none', label: 'No required kg', tone: 'amber' as const, test: (l: QtyLine) => l[needKey] === null }]), { key: 'part', label: 'Partly made', tone: null, test: (l) => madeOf(l, kinds[0]) > 0 && leftOf(l, kinds[0]) !== 0 }, ...(mode === 'knit' ? [{ key: 'give', label: 'To give to dyeing', tone: 'amber' as const, test: (l: QtyLine) => !!toGive(l) }] : [])];
  const save = async () => {
    const rows: { key: string; kind: string; qty: number }[] = [], need: Record<string, unknown>[] = [], infos = new Map<string, Record<string, string>>(), kind = (id: string) => id.slice(0, id.indexOf('|')), key = (id: string) => id.slice(id.indexOf('|') + 1);
    for (const [id, v] of typed.current) if (kind(id) === needKey) need.push({ key: key(id), [needKey]: v === '' || !Number(v) ? null : Number(v) }); else if (!kinds.includes(kind(id) as QtyKind)) infos.set(key(id), { ...infos.get(key(id)), [kind(id)]: v }); else rows.push({ key: key(id), kind: kind(id), qty: Number(v) || 0 });
    for (const [k, info] of infos) { const had = need.find((x) => x.key === k); if (had) had.info = info; else need.push({ key: k, info }); }
    rows.sort((a, b) => kinds.indexOf(a.kind as QtyKind) - kinds.indexOf(b.kind as QtyKind)); // made before delivered
    setBusy(true); try {
      if (need.length) { await post('/merch/sample-tracking/need', { rows: need }); for (const id of [...typed.current.keys()]) if (!kinds.includes(kind(id) as QtyKind)) typed.current.delete(id); }
      const r = rows.length ? await post('/merch/sample-tracking/quantities', { day, rows }) : { done: 0, refused: [] }, no = r.refused as { styleNo: string; why: string; key: string; kind: string }[], stay = new Set(no.map((x) => `${x.kind}|${x.key}`)); // what was refused stays in its box
      for (const id of [...typed.current.keys()]) if (!stay.has(id)) typed.current.delete(id); count(); show(no.length ? `${fmtNum(r.done)} saved. ${fmtNum(no.length)} not saved: ${no[0].styleNo}, ${no[0].why}` : 'Saved'); load(); loadDay();
    } catch (e: any) { count(); show(e.message); } finally { setBusy(false); }
  };
  const late = open.filter((l) => l.late), figure = (name: string, value: string, small: string, tone = '', on?: () => void, pressed?: boolean) => <button key={name} type="button" className={`sd-cell ${tone}`} aria-pressed={pressed} disabled={!on} onClick={on}><span><span>{name}</span><strong data-fx-count>{value}</strong><small>{small}</small></span></button>;
  const nColours = (x: number) => `${fmtNum(x)} ${x === 1 ? 'colour' : 'colours'}`, colours = (l: QtyLine[]) => `${fmtNum(l.reduce((t, x) => t + x.qty, 0))} pcs`, pickTab = (t: QtyLine['state']) => { setTab(t); setNow(''); };
  return (
    <div className="fl-page">
      <div className={`sd-band ${mode === 'cut' ? 'is-four' : 'is-five'}`} role="group" aria-label="Colours" {...fx}>
        {figure('Colours to do', fmtNum(todo.length), colours(todo), 'is-amber', () => pickTab('todo'), !now && tab === 'todo')}
        {figure('Delayed', fmtNum(late.length), colours(late), late.length ? 'is-red' : '', () => setNow(now ? '' : 'late'), now === 'late')}
        {kinds.map((k) => figure(k === 'GREY' ? 'To give to dyeing' : k === 'DELIVER' ? 'Balance to deliver' : `Balance to ${{ knit: 'knit', dye: 'dye', cut: 'cut' }[mode]}`, `${fmtNum(k === 'GREY' ? Math.round(lines.reduce((t, l) => t + (toGive(l) || 0), 0)) : sum(open, k))} ${unit}`, nColours(k === 'GREY' ? lines.filter(toGive).length : open.filter((l) => leftOf(l, k)).length)))}
        {figure(day === today ? 'Made today' : `Made ${fmtDate(day)}`, `${fmtNum(dayOf(kinds[0]))} ${unit}`, kinds[1] ? `${fmtNum(dayOf(kinds[1]))} ${unit} ${mode === 'knit' ? 'given to dyeing' : 'delivered'}` : DONE[kinds[0]])}
      </div>
      <SampleFilters d={d} filter={filter} setFilter={setFilter} short materials={{ knit: ['yarn' as const], dye: ['labDip' as const], cut: [] }[mode]} />
      <div data-enter-area><DataGrid key={mode} storageKey={`sample-qty-${mode}`} exportName={`sample-${mode}`} rows={list} columns={columns} rowKey={(l) => l.key} frozenColumns={3} quick={quick} emptyText="Nothing here"
        toolbarLeft={<span className="sl-bulk"><Tabs value={now ? '' : tab} onChange={(t) => pickTab(t as QtyLine['state'])} items={([['todo', 'To do'], ['coming', 'Coming'], ['done', 'Done']] as const).map(([k, l]) => [k, l, of(k).length])} />
          {can && <><DateInput className="fl-input" aria-label="Day" value={day} max={today} disabled={n > 0} onChange={(e) => e.target.value && setDay(e.target.value)} /><Button size="sm" variant="primary" data-enter="save" disabled={busy || !n} onClick={save}>Save{n ? ` (${fmtNum(n)})` : ''}</Button></>}</span>} /></div>
    </div>
  );
}
