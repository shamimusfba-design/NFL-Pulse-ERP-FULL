'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { useList } from '../../lib/list-store';
import { Alert, Button, Choice } from '../ui';
import { stageFrom, Track } from '../../lib/sample-track';
import { monthName } from './parts';
import { CATEGORY, MAKE_STAGES, SAMPLE_TYPES, ScheduleRow, sheetName, sheetRows, STAGES } from './schedule';
import { TypePick } from './TypePick';
import { TrackFields } from './TrackFields';
import './sample.css';

const words = (list: (string | null)[]) => [...new Set(list.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
const Choices = ({ id, list }: { id: string; list: string[] }) => <datalist id={id}>{list.map((x) => <option key={x} value={x} />)}</datalist>;

export function LinePanel({ row, rows, can, colours = [], onColour, onClose, onSaved }: { row: ScheduleRow; /** opened for the whole sample: its colours, one line each */ colours?: ScheduleRow[]; onColour?: (id: string) => void; /** the lines of the page, for the other colours of this style */ rows: ScheduleRow[]; can: boolean; onClose: () => void; onSaved: (text: string) => void }) {
  const [f, setF] = useState({ stage: row.stage, qty: String(row.qty), dueOn: row.dueOn || '', sewnQty: String(row.sewnQty), sewnOn: row.sewnOn || '', deliveredQty: String(row.deliveredQty), deliveredOn: row.deliveredOn || '', delayReason: row.delayReason || '', place: row.place || 'Sample room', merchandiser: row.merchandiser || '', note: row.note || '' }), [all, setAll] = useState(false), [track, setTrack] = useState<Track>(row.track || {});
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), props = { disabled: !can }, today = todayDhaka(), places = useList('SAMPLE_PLACE', [row.place]);
  const others = rows.filter((r) => r.id !== row.id && !r.sampleStyleId && r.month === row.month && r.buyer === row.buyer && r.styleNo === row.styleNo && r.types.join() === row.types.join()), qty = N(f.qty);
  // A sample that is ready is usually sewn in full; the quantity can still be changed.
  const stage = (v: string) => setF((x) => ({ ...x, stage: v, sewnQty: v === 'Sewing ok' && !N(x.sewnQty) ? x.qty : x.sewnQty }));
  const save = async () => { const r = await post(`/merch/sample-schedule/${row.id}`, { ...f, qty, sewnQty: N(f.sewnQty), deliveredQty: N(f.deliveredQty), track, ...(all ? { alsoIds: others.map((r) => r.id) } : {}) }, 'PATCH'); onSaved(r.changed > 1 ? `${row.styleNo}: ${r.changed} colours saved` : `${row.styleNo} saved`); };
  const dateField = ({ k, label }: { k: 'dueOn' | 'sewnOn' | 'deliveredOn'; label: string }) => <Field label={label}><Text type="date" max={k === 'dueOn' ? undefined : today} value={f[k]} {...props} onText={set(k)} /></Field>;
  return (
    <SidePanel title={`${row.styleNo} · ${row.types.join(' + ')}`} onClose={onClose} onSave={can ? save : undefined} extra={can && N(f.deliveredQty) < qty ? <Button type="button" onClick={() => setF((x) => ({ ...x, stage: x.stage === 'Approved' ? x.stage : 'Sewing ok', sewnQty: x.qty, deliveredQty: x.qty, deliveredOn: x.deliveredOn || today }))}>All delivered</Button> : undefined}>
      <Facts rows={[['Buyer', row.buyer], ['Colour', colours.length > 1 ? '' : row.color], ['Print / emb', row.finish], ['Collection', row.coll], ['Order sheet', fmtDate(row.receivedOn)], ['Dyeing end', fmtDate(row.dyeClose)], ['Sewing', [fmtDate(row.sewStart), fmtDate(row.sewClose)].filter(Boolean).join(' to ')], ['Changed by', row.editedAt ? row.updatedByName : '']]} />
      {colours.length > 1 && onColour && <Field label="Colour" wide><Pick value={row.id} onText={onColour} options={colours.map((c): [string, string] => [c.id, `${c.color}, ${fmtNum(c.qty)} pcs, ${c.stage}`])} /></Field>}
      <Field label="Status"><Pick value={f.stage} {...props} onText={stage} options={STAGES} /></Field>{dateField({ k: 'dueOn', label: 'Due' })}
      <TrackFields track={track} finish={row.finish} today={today} disabled={!can} onChange={(t) => { setTrack(t); if (MAKE_STAGES.includes(f.stage)) setF((x) => ({ ...x, stage: stageFrom(t, x.stage, row.finish) })); }} />
      <h3 className="sm-sec">Order and delivery</h3>
      <Field label="Order, pcs"><Num required min={1} step={1} value={f.qty} {...props} onText={set('qty')} /></Field><Field label="Merchandiser"><Text list="sm-mr" maxLength={80} value={f.merchandiser} {...props} onText={set('merchandiser')} /></Field>
      <Field label="Sewn, pcs"><Num step={1} max={qty} value={f.sewnQty} {...props} onText={set('sewnQty')} /></Field>{dateField({ k: 'sewnOn', label: 'Sewn on' })}
      <Field label="Delivered, pcs"><Num step={1} max={qty} value={f.deliveredQty} {...props} onText={set('deliveredQty')} /></Field>{dateField({ k: 'deliveredOn', label: 'Delivered on' })}
      {N(f.deliveredQty) > 0 && <Field label="DHL no."><Text maxLength={60} value={track.dhl || ''} {...props} onText={(v) => setTrack(({ dhl: _, ...t }) => (v ? { ...t, dhl: v } : t))} /></Field>}
      <Field label="Place"><Pick value={f.place} {...props} onText={set('place')} options={places} /></Field><Field label="Delay reason"><Choice list="SAMPLE_DELAY" used={rows.map((r) => r.delayReason)} maxLength={80} value={f.delayReason} {...props} onText={set('delayReason')} /></Field>
      <Field label="Note" wide><Text maxLength={300} value={f.note} {...props} onText={set('note')} /></Field>
      {can && others.length > 0 && <label className="sm-all fl-wide"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Same status, dates and place for the other {others.length === 1 ? 'colour' : `${fmtNum(others.length)} colours`} of this style</label>}
      <Choices id="sm-mr" list={words(rows.map((r) => r.merchandiser))} />
    </SidePanel>
  );
}

/** A sample that is not in the Excel: one style, one line per colour. */
export function AddPanel({ rows, onClose, onSaved }: { rows: ScheduleRow[]; onClose: () => void; onSaved: (text: string) => void }) {
  const [f, setF] = useState({ category: 'SMS', type: 'SMS', buyer: '', merchandiser: '', styleNo: '', coll: '', finish: '', stage: 'Fabric due', place: 'Sample room', receivedOn: todayDhaka(), dueOn: '', note: '' }), [colors, setColors] = useState([{ color: '', qty: '' }]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'category' ? { type: SAMPLE_TYPES[v][0] } : {}) }));
  const places = useList('SAMPLE_PLACE');
  const save = async () => {
    const list = colors.filter((c) => c.color.trim() || c.qty); if (!list.length || list.some((c) => !c.color.trim() || !(N(c.qty) > 0))) throw new Error('Every colour needs a name and a quantity');
    if (!f.type) throw new Error('Choose the sample type');
    const r = await post('/merch/sample-schedule', { lines: list.map((c) => ({ category: f.category, types: f.type.split(' + '), buyer: f.buyer, merchandiser: f.merchandiser, styleNo: f.styleNo, coll: f.coll, finish: f.finish, stage: f.stage, place: f.place, receivedOn: f.receivedOn, dueOn: f.dueOn, note: f.note, color: c.color, qty: N(c.qty) })) });
    onSaved(`${f.styleNo}: ${r.added} ${r.added === 1 ? 'line' : 'lines'} added to ${monthName(r.month)}`);
  };
  return (
    <SidePanel title="New sample" onClose={onClose} onSave={save}>
      <Field label="Sheet"><Pick value={f.category} onText={set('category')} options={Object.entries(CATEGORY)} /></Field><TypePick value={f.type} onText={set('type')} />
      <Field label="Buyer"><Text required list="sm-buyers" maxLength={80} value={f.buyer} onText={set('buyer')} /></Field><Field label="Style no."><Text required maxLength={120} value={f.styleNo} onText={set('styleNo')} /></Field>
      <Field label="Merchandiser"><Text list="sm-mrs" maxLength={80} value={f.merchandiser} onText={set('merchandiser')} /></Field><Field label="Collection"><Text maxLength={40} value={f.coll} onText={set('coll')} /></Field>
      <Field label="Order sheet received"><Text type="date" max={todayDhaka()} value={f.receivedOn} onText={set('receivedOn')} /></Field><Field label="Due"><Text type="date" required value={f.dueOn} onText={set('dueOn')} /></Field>
      <Field label="Status"><Pick value={f.stage} onText={set('stage')} options={STAGES} /></Field><Field label="Print / emb"><Pick value={f.finish} onText={set('finish')} empty="None" options={['Print', 'Solid', 'Emb.', 'Print+Emb.']} /></Field>
      <Field label="Place"><Pick value={f.place} onText={set('place')} options={places} /></Field><Field label="Note"><Text maxLength={300} value={f.note} onText={set('note')} /></Field>
      <div className="sm-lines">
        {colors.map((c, i) => <div className="r c" key={i}><Choice list="COLOUR" cell aria-label="Colour" placeholder="Colour" value={c.color} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, color: v } : x)))} /><Num aria-label="Pcs" placeholder="Pcs" step="1" value={c.qty} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, qty: v } : x)))} /></div>)}
        <span><Button type="button" size="sm" onClick={() => setColors([...colors, { color: '', qty: '' }])}>+ Colour</Button></span>
      </div>
      <Choices id="sm-buyers" list={words(rows.map((r) => r.buyer))} /><Choices id="sm-mrs" list={words(rows.map((r) => r.merchandiser))} />
    </SidePanel>
  );
}

type Workbook = { title: string; label: string; path: string; /** the month and the lines of one sheet of the workbook */ read: (name: string, rows: unknown[][]) => { month: string; rows: any[] } | null; none: string };
const SCHEDULE: Workbook = { title: 'Import sample schedule', label: 'Schedule workbook', path: '/merch/sample-schedule/import', none: 'No month sheet found. The sheets are named like "SMS October-26", "PPS October-26" and "Others October-26"', read: (name, rows) => { const s = sheetName(name); return s && { month: s.month, rows: sheetRows(rows, s.category, s.month) }; } };
/** Reads the month sheets of a workbook; one month is saved at a time. */
export function ImportPanel({ book: b = SCHEDULE, onClose, onSaved }: { book?: Workbook; onClose: () => void; onSaved: (t: string, month: string) => void }) {
  const [months, setMonths] = useState<Record<string, any[]>>({}), [month, setMonth] = useState(''), [check, setCheck] = useState<any>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const test = async (m: string, all: Record<string, any[]>) => { setMonth(m); setCheck(null); setCheck(await post(b.path, { month: m, rows: all[m], dryRun: true })); };
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work(); } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); } };
  const read = (file?: File) => file && run(async () => {
    setCheck(null); setMonths({});
    const XLSX = await import('xlsx'), book = XLSX.read(await file.arrayBuffer(), { cellDates: true }), found: Record<string, any[]> = {};
    for (const name of book.SheetNames) { const s = b.read(name, XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true }) as unknown[][]); if (s?.rows.length) found[s.month] = [...(found[s.month] || []), ...s.rows]; }
    const list = Object.keys(found).sort(); if (!list.length) throw new Error(b.none);
    setMonths(found); await test(list[list.length - 1], found);
  });
  return (
    <SidePanel title={b.title} onClose={onClose} saveLabel="Import" disabled={busy || !check || check.errors.length > 0} onSave={async () => { const r = await post(b.path, { month, rows: months[month] }); onSaved(`${fmtNum(r.added)} added, ${fmtNum(r.updated)} updated`, month); }}>
      <Field label={b.label} wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => read(e.target.files?.[0])} /></Field>
      {Object.keys(months).length > 0 && <Field label="Month" wide><Pick value={month} onText={(m) => run(() => test(m, months))} options={Object.keys(months).sort().map((m) => [m, `${monthName(m)}, ${fmtNum(months[m].length)} lines`])} /></Field>}
      {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {check && <Facts rows={[['New lines', fmtNum(check.added)], ['Updated', fmtNum(check.updated)], ['Changed in the ERP, kept', fmtNum(check.kept)], ['Errors', check.errors.length]]} />}
      {check?.errors.slice(0, 40).map((x: string) => <div key={x} className="fl-wide" style={{ fontSize: 13, color: 'var(--nos-balance)' }}>{x}</div>)}
    </SidePanel>
  );
}
