'use client';
import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { byUrgency, doneIn, FabricData, FabricLine, fabricSheet, groupOf, isHeld, isLate, noKg, rankOf, Section, sheetMonth, slotOf, statusOf } from '../../lib/sample-fabric';
import { Field, LoadError, Num, post, SidePanel, Tabs, Text, useLists } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { DateInput } from '../ui/DateInput';
import { FilterRow } from '../ui/FilterRow';
import FilterSelect from '../ui/FilterSelect';
import { EntryBox, useTyped } from './EntryBox';
import { Left, monthName, RANK, Rank } from './marks';
import { TypePick } from './TypePick';
import { ImportPanel } from './SchedulePanels';
import '../merch/merch.css';
import './sample.css';

const TITLE: Record<Section, string> = { knit: 'Sample Knitting', dye: 'Sample Dyeing' };
const TONE: Record<string, 'done' | 'info' | 'mid' | 'quiet'> = { Delivered: 'done', 'Partly delivered': 'info', 'To deliver': 'mid', 'Knitting running': 'info', Cancelled: 'quiet' };
const BOOK = { title: 'Import sample report', label: 'Sample Report (Knitting & Dyeing)', path: '/merch/sample-fabric/import', none: 'No month sheet found. The sheets are named like "September-2026"', read: (name: string, rows: unknown[][]) => { const month = sheetMonth(name); return month ? { month, rows: fabricSheet(rows) } : null; } };
const words = (l: (string | null)[]) => [...new Set(l.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));

/** The section's own sheet: a line per style, colour and fabric. Both sections write on the same lines, so nothing is written twice. */
export default function SampleFabric({ section }: { section: Section }) { return <Shell title={TITLE[section]}><ToastProvider><Page s={section} /></ToastProvider></Shell>; }
function Page({ s }: { s: Section }) {
  const [month, setMonth] = useScreenState('SampleFabric.Page.month', ''), { data, ready, error, load } = useLists({ t: `/merch/sample-fabric${month ? `?month=${month}` : ''}` }), d: FabricData | undefined = data.t?.rows ? data.t : undefined;
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  return !ready || !d ? error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} /> : <><LoadError error={error} retry={load} /><Sheet d={d} s={s} load={load} month={month} setMonth={setMonth} /></>;
}
const NONE = { q: '', buyer: '', type: '', merchandiser: '' };
function Sheet({ d, s, load, month, setMonth }: { d: FabricData; s: Section; load: () => void; month: string; setMonth: (m: string) => void }) {
  const { today } = d, can = d.can[s], fx = useFxScope(), { show } = useToast(), typed = useTyped(), [f, setF] = useState(NONE), [tab, setTab] = useState<'todo' | 'done' | 'other'>('todo'), [pick, setPick] = useState(''), [busy, setBusy] = useState(false), [panel, setPanel] = useState<'' | 'import' | 'add'>('');
  const seen = useMemo(() => { const q = f.q.trim().toLowerCase(); return d.rows.filter((l) => (!f.buyer || l.buyer === f.buyer) && (!f.type || l.sampleType === f.type) && (!f.merchandiser || l.merchandiser === f.merchandiser) && (!q || [l.styleNo, l.colour, l.buyer, l.merchandiser, l.batch, l.challan, l.coll].some((v) => v?.toLowerCase().includes(q)))).sort(byUrgency(s, today)); }, [d.rows, f, s, today]);
  const todo = useMemo(() => seen.filter((l) => !doneIn(l, s) && !noKg(l)), [seen, s]), done = useMemo(() => seen.filter((l) => doneIn(l, s)), [seen, s]), other = useMemo(() => seen.filter((l) => !doneIn(l, s) && noKg(l)), [seen, s]), list = { todo, done, other }[tab];
  const columns = useMemo((): GridColumn<FabricLine>[] => {
    type K = keyof FabricLine & string; const { map, count } = typed, name = (h: string, l: FabricLine) => `${h}, ${l.styleNo} ${l.colour} ${l.fabric || ''}`, late = (l: FabricLine) => isLate(l, s, today);
    const text = (k: K, header: string, width: number, x: Partial<GridColumn<FabricLine>> = {}): GridColumn<FabricLine> => ({ key: k, header, width, value: (l) => (l[k] as string) || '', ...x });
    const write = (k: K, header: string, width: number, band?: string): GridColumn<FabricLine> => text(k, header, width, { band, ...(can && { render: (l) => <EntryBox key={`${l.id}${l[k]}`} id={`${k}|${l.id}`} start={(l[k] as string) || ''} typed={{ map, count }} label={name(header, l)} kind="text" /> }) });
    const kg = (k: K, header: string, band: string | undefined, edit: boolean): GridColumn<FabricLine> => ({ key: k, band, header, width: 92, numeric: true, total: true, value: (l) => (l[k] as number) || null, ...(edit && can && { render: (l: FabricLine) => <EntryBox key={`${l.id}${l[k]}`} id={`${k}|${l.id}`} start={l[k] ? String(l[k]) : ''} typed={{ map, count }} label={name(header, l)} /> }) });
    const left = (k: 'knitLeft' | 'deliverLeft', band: string): GridColumn<FabricLine> => ({ key: k, band, header: 'Balance, kg', width: 96, numeric: true, total: true, value: (l) => (l.orderKg === null ? null : l[k]), render: (l) => <Left left={l.orderKg === null ? null : l[k]} late={late(l)} /> });
    const day = (k: 'receivedOn' | 'knitStart' | 'knitEnd' | 'knitClosedOn' | 'dyedOn' | 'dyeStart' | 'dyeEnd' | 'deliveredOn', header: string, band: string | undefined, edit: boolean): GridColumn<FabricLine> => { const said = (l: FabricLine) => l.texts?.[k] || ''; return { key: k, band, header, width: edit && can ? 132 : 94, value: (l) => fmtDate(l[k]) || said(l), order: (l) => l[k] || '9', render: (l) => <span className={(k === 'knitEnd' && s === 'knit') || (k === 'dyeEnd' && s === 'dye') ? (late(l) ? 'mj-bad' : undefined) : undefined}>{edit && can ? <EntryBox key={`${l.id}${l[k]}`} id={`${k}|${l.id}`} start={l[k] || ''} typed={{ map, count }} label={name(header, l)} kind="date" said={k === 'dyedOn' ? undefined : said(l)} /> : fmtDate(l[k]) || said(l)}</span> }; };
    const knit = s === 'knit', K = 'Knitting', D = 'Dyeing';
    return [
      text('buyer', 'Buyer', 104), text('styleNo', 'Style', 156), text('colour', 'Colour', 150), text('fabric', 'Fabric type', 140), text('sampleType', 'Sample type', 104), { key: 'rank', header: 'Priority', width: 88, value: (l) => RANK[rankOf(l, s, today)], order: (l) => rankOf(l, s, today), render: (l) => <Rank rank={rankOf(l, s, today)} /> },
      { ...kg('orderKg', 'Fabric required, kg', undefined, true), width: 112 },
      kg('knitKg', 'Knitted, kg', K, knit), left('knitLeft', K), ...(knit ? [day('knitStart', 'T&A start', K, true), day('knitEnd', 'T&A end', K, true), write('challan', 'Challan no.', 104, K), day('knitClosedOn', 'Completed on', K, true)] : [day('knitEnd', 'T&A end', K, false)]),
      ...(knit ? [] : [write('batch', 'Batch no.', 104, D), day('dyedOn', 'Dyeing date', D, true), { key: 'dyeAt', band: D, header: 'Subcontractor', width: 120, value: (l: FabricLine) => l.texts?.dyedOn || '', ...(can && { render: (l: FabricLine) => <EntryBox key={`${l.id}${l.texts?.dyedOn}`} id={`dyeAt|${l.id}`} start={l.texts?.dyedOn || ''} typed={{ map, count }} label={name('Subcontractor', l)} kind="text" /> }) }, kg('dyed', 'Dyed, kg', D, false), kg('deliveredKg', 'Delivered, kg', D, true), left('deliverLeft', D), day('dyeStart', 'T&A start', D, true), day('dyeEnd', 'T&A end', D, true), write('aopEnd', 'AOP T&A end', 110, D), day('deliveredOn', 'Completed on', D, true)]),
      write('remarks', 'Remarks', 200), { key: 'status', header: 'Status', width: 124, value: statusOf, render: (l) => <Badge tone={TONE[statusOf(l)] || 'balance'}>{statusOf(l)}</Badge> }, { key: 'slot', header: 'Slot', width: 60, value: (l) => slotOf(l, s) }, text('process', 'Special process', 118), text('gsm', 'GSM', 72), text('coll', 'Collection', 92), day('receivedOn', 'Order sheet received', undefined, false), text('merchandiser', 'Merchandiser', 118), { key: 'month', header: 'Month', width: 110, value: (l) => monthName(l.month), order: (l) => l.month, hiddenByDefault: true },
    ];
  }, [s, can, today, typed.map, typed.count]); // eslint-disable-line react-hooks/exhaustive-deps
  const quick: Quick<FabricLine>[] = [
    { key: 'late', label: 'Delayed', tone: 'red', card: true, test: (l) => isLate(l, s, today) }, { key: 'hold', label: 'On hold', tone: 'red', card: s === 'knit', test: isHeld },
    ...(s === 'dye' ? [{ key: 'dye', label: 'To dye', tone: 'amber' as const, card: true, test: (l: FabricLine) => l.knitDone && !l.dyeDone && !l.delivered }, { key: 'deliver', label: 'Dyed, to deliver', tone: 'blue' as const, card: true, test: (l: FabricLine) => l.dyeDone && !l.delivered }, { key: 'wait', label: 'Waiting for knitting', tone: null, card: true, test: (l: FabricLine) => !l.knitDone }] : [{ key: 'part', label: 'Knitting running', tone: 'blue' as const, card: true, test: (l: FabricLine) => l.knitKg > 0 && !l.knitDone }]),
    { key: 'pp', label: 'PP', tone: null, test: (l) => groupOf(l.sampleType) === 'PP' }, { key: 'sms', label: 'SMS', tone: null, test: (l) => groupOf(l.sampleType) === 'SMS' },
  ];
  const save = async () => {
    const rows = new Map<string, Record<string, unknown>>(); for (const [id, v] of typed.map) { const i = id.indexOf('|'), k = id.slice(0, i), line = id.slice(i + 1); rows.set(line, { ...(rows.get(line) || { id: line }), [k]: ['orderKg', 'knitKg', 'deliveredKg'].includes(k) ? Number(v) || 0 : v }); }
    setBusy(true); try {
      const r = await post('/merch/sample-fabric', { rows: [...rows.values()] }, 'PATCH'), no = r.refused as { id: string; styleNo: string; why: string }[], stay = new Set(no.map((x) => x.id)); // what was refused stays in its box
      for (const id of [...typed.map.keys()]) if (!stay.has(id.slice(id.indexOf('|') + 1))) typed.map.delete(id); typed.count(); show(no.length ? `${fmtNum(r.done)} saved. ${fmtNum(no.length)} not saved: ${no[0].styleNo}, ${no[0].why}` : 'Saved'); load();
    } catch (e: any) { show(e.message); } finally { setBusy(false); }
  };
  const sum = (l: FabricLine[], g: (x: FabricLine) => number | null) => Math.round(l.reduce((t, x) => t + (g(x) || 0), 0)), lines = (l: FabricLine[]) => `${fmtNum(l.length)} ${l.length === 1 ? 'line' : 'lines'}`, late = todo.filter((l) => isLate(l, s, today)), ready = todo.filter(quick.find((q) => q.key === 'dye')?.test || (() => false)), out = todo.filter(quick.find((q) => q.key === 'deliver')?.test || (() => false)), go = (k: string) => { setTab('todo'); setPick(pick === k && tab === 'todo' ? '' : k); };
  const card = (name: string, l: FabricLine[], g: (x: FabricLine) => number | null, k: string, tone = '') => <button key={name} type="button" className={`sd-cell ${tone}`} aria-pressed={tab === 'todo' && pick === k} onClick={() => go(k)}><span><span>{name}</span><strong data-fx-count>{fmtNum(sum(l, g))} kg</strong><small>{lines(l)}</small></span></button>;
  const left = s === 'knit' ? (l: FabricLine) => l.knitLeft : (l: FabricLine) => l.deliverLeft, change = (k: keyof typeof NONE) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const choose = (k: 'buyer' | 'type' | 'merchandiser', name: string, all: string, of: (l: FabricLine) => string | null) => <FilterSelect aria-label={name} value={f[k]} onChange={change(k)}><option value="">{all}</option>{words(d.rows.map(of)).map((v) => <option key={v} value={v}>{v}</option>)}</FilterSelect>;
  const saved = (t: string) => { show(t); setPanel(''); load(); };
  return (
    <div className="fl-page">
      <div className={`sd-band ${s === 'knit' ? 'is-four' : 'is-five'}`} role="group" aria-label="Fabric" {...fx}>
        {card(s === 'knit' ? 'Balance to knit' : 'Balance to deliver', todo, left, '', 'is-amber')}{card('Delayed', late, left, 'late', late.length ? 'is-red' : '')}
        {s === 'knit' ? <>{card('Knitting running', todo.filter(quick[2].test), left, 'part')}{card('On hold', todo.filter(isHeld), left, 'hold')}</> : <>{card('Waiting for knitting', todo.filter((l) => !l.knitDone), (l) => l.knitLeft, 'wait')}{card('To dye', ready, (l) => l.dyeLeft, 'dye')}{card('Dyed, to deliver', out, left, 'deliver')}</>}
      </div>
      <FilterRow>
        <Text aria-label="Search style, colour, buyer, batch or challan" placeholder="Style, colour, batch or challan" className={f.q ? 'is-on' : ''} value={f.q} onText={(q) => setF({ ...f, q })} />
        <FilterSelect aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}><option value="">All open work</option>{d.months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</FilterSelect>
        {choose('buyer', 'Buyer', 'All buyers', (l) => l.buyer)}{choose('type', 'Sample type', 'All samples', (l) => l.sampleType)}{choose('merchandiser', 'Merchandiser', 'All merchandisers', (l) => l.merchandiser)}
        {Object.values(f).some(Boolean) && <Button size="sm" variant="quiet" onClick={() => setF(NONE)}>Clear</Button>}
      </FilterRow>
      <div data-enter-area><DataGrid key={s} storageKey={`sample-fabric-${s}`} exportName={`sample-${s}`} rows={list} columns={columns} rowKey={(l) => l.id} frozenColumns={3} quick={quick} pick={pick} onPick={setPick} emptyText="Nothing here"
        toolbarLeft={<span className="sl-bulk"><Tabs value={tab} onChange={(t) => { setTab(t); setPick(''); }} items={([['todo', 'To do', todo.length], ['done', s === 'knit' ? 'Knitted' : 'Delivered', done.length], ['other', 'Tape, collar, lace', other.length]] as ['todo' | 'done' | 'other', string, number][]).filter(([k, , n]) => n || k === 'todo' || k === tab)} />
          {can && <><Button size="sm" onClick={() => setPanel('import')}>Import Excel</Button><Button size="sm" onClick={() => setPanel('add')}>+ Sample</Button><Button size="sm" variant="primary" data-enter="save" disabled={busy || !typed.n} onClick={save}>Save{typed.n ? ` (${fmtNum(typed.n)})` : ''}</Button></>}</span>} /></div>
      {panel === 'import' && <ImportPanel book={BOOK} onClose={() => setPanel('')} onSaved={(t, m) => { saved(t); setMonth(m); }} />}
      {panel === 'add' && <AddPanel rows={d.rows} onClose={() => setPanel('')} onSaved={saved} />}
    </div>
  );
}

type New = { fabric: string; gsm: string; orderKg: string };
const BLANK: New = { fabric: '', gsm: '', orderKg: '' };
/** A sample that nobody ordered in the ERP: one colour with its fabrics, body and rib apart. */
function AddPanel({ rows, onClose, onSaved }: { rows: FabricLine[]; onClose: () => void; onSaved: (t: string) => void }) {
  const [v, setV] = useState({ buyer: '', sampleType: '', styleNo: '', colour: '', coll: '', process: '', merchandiser: '', receivedOn: '', knitStart: '', knitEnd: '', dyeStart: '', dyeEnd: '' }), [fabrics, setFabrics] = useState<New[]>([BLANK]), set = (k: keyof typeof v) => (x: string) => setV({ ...v, [k]: x });
  const one = (k: 'buyer' | 'styleNo' | 'colour' | 'coll' | 'process' | 'merchandiser', label: string, must = false) => <Field label={label}><Text required={must} value={v[k]} onText={set(k)} list={`sf-${k}`} /><datalist id={`sf-${k}`}>{words(rows.map((r) => r[k])).map((x) => <option key={x} value={x} />)}</datalist></Field>;
  const day = (k: 'receivedOn' | 'knitStart' | 'knitEnd' | 'dyeStart' | 'dyeEnd', label: string) => <Field label={label}><DateInput className="fl-input" value={v[k]} onChange={(e) => set(k)(e.target.value)} /></Field>, fab = (i: number, x: Partial<New>) => setFabrics(fabrics.map((r, n) => (n === i ? { ...r, ...x } : r)));
  return (
    <SidePanel title="New sample" onClose={onClose} onSave={async () => { const r = await post('/merch/sample-fabric', { lines: fabrics.filter((x) => x.fabric || x.orderKg).map((x) => ({ ...v, ...x, orderKg: Number(x.orderKg) || null })) }); onSaved(`${fmtNum(r.added)} added`); }} disabled={!v.buyer || !v.styleNo || !v.colour || !fabrics.some((x) => x.fabric)}>
      {one('buyer', 'Buyer', true)}<TypePick value={v.sampleType} onText={set('sampleType')} />{one('styleNo', 'Style', true)}{one('colour', 'Colour', true)}{one('coll', 'Collection')}{one('process', 'Special process')}{one('merchandiser', 'Merchandiser')}{day('receivedOn', 'Order sheet received')}
      {day('knitStart', 'Knitting T&A start')}{day('knitEnd', 'Knitting T&A end')}{day('dyeStart', 'Dyeing T&A start')}{day('dyeEnd', 'Dyeing T&A end')}
      {fabrics.map((x, i) => <React.Fragment key={i}><Field label="Fabric type" wide><Text value={x.fabric} onText={(fabric) => fab(i, { fabric })} /></Field><Field label="GSM"><Text value={x.gsm} onText={(gsm) => fab(i, { gsm })} /></Field><Field label="Fabric required, kg"><Num value={x.orderKg} onText={(orderKg) => fab(i, { orderKg })} /></Field></React.Fragment>)}
      <div className="fl-wide"><Button size="sm" type="button" onClick={() => setFabrics([...fabrics, BLANK])}>+ Fabric</Button></div>
    </SidePanel>
  );
}
