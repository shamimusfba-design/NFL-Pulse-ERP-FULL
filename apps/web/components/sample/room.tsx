'use client';
import React, { useCallback, useEffect } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { kindsOf, Band, dateBand, filteredRoom, lastOut, NO_ROOM, RoomData, RoomFilter, RoomRow, samplesIn, stageBand, toneOf, cutRoom } from '../../lib/room';
import { LoadError, post, StatusMap, Text, useLists } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, FilterRow, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { ItemPicture } from './ItemPicture';
import { TRIMS } from './sample';
import '../merch/merch.css';
import './sample.css';
import './room.css';

export type RoomProps = { d: RoomData; load: () => void; saved: (text: string) => void };
/** A page of the sample room: asks the samples every two minutes and shows what went wrong. */
export function RoomPage({ title, children }: { title: string; children: (p: RoomProps) => React.ReactNode }) { return <Shell title={title}><ToastProvider><Loaded>{children}</Loaded></ToastProvider></Shell>; }
export function Loaded({ children }: { children: (p: RoomProps) => React.ReactNode }) {
  const { data, ready, error, load } = useLists({ r: '/merch/sample-room' }), d: RoomData | undefined = data.r?.rows ? data.r : undefined, { show } = useToast(), saved = useCallback((t: string) => { show(t); load(); }, [show, load]);
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  return <div className="fl-page"><LoadError error={error} retry={load} />{children({ d, load, saved })}</div>;
}
/** Saves for many samples and says what was refused. */
export async function send(path: string, body: object, what: string, method = 'POST'): Promise<string> {
  const r = await post(`/merch/sample-room/${path}`, body, method), no = (r.refused || []) as { styleNo: string; color: string; why: string }[];
  return `${r.done === undefined ? '' : `${fmtNum(r.done)} `}${what}${no.length ? `. ${fmtNum(no.length)} not saved: ${no[0].styleNo} ${no[0].color}, ${no[0].why}` : ''}`;
}

export const Words = ({ words, late }: { words: string[]; late?: boolean }) => <span className="sr-words">{words.map((w) => <Badge key={w} tone={late && toneOf(w) !== 'done' ? 'balance' : toneOf(w)}>{w}</Badge>)}</span>;
export const TRIMS_MAP: StatusMap = { ...TRIMS, NOT_STARTED: ['Trims Due', 'red'] };
export const TrimsBadge = ({ value }: { value: string | null }) => (value ? <Badge tone={value === 'NOT_STARTED' ? 'balance' : value === 'PARTLY_IN_HOUSE' ? 'mid' : value === 'ORDERED' ? 'info' : value === 'IN_HOUSE' ? 'done' : 'quiet'}>{TRIMS_MAP[value]?.[0] || value}</Badge> : <span className="ot-plan">No update</span>);
const approvalTone = (v: string) => (/ ok$/.test(v) ? 'done' : v === 'Revised' ? 'balance' : 'mid') as 'done' | 'balance' | 'mid';
export const Approval = ({ value }: { value: string }) => (value ? <Badge tone={approvalTone(value)}>{value}</Badge> : null);
export const kindOf = (r: Pick<RoomRow, 'kind' | 'round'>) => `${r.kind}${r.round > 1 ? ` ${fmtNum(r.round)}` : ''}`;
const left = (n: number, late: boolean) => (n > 0 ? <span className={late ? 'mj-bad' : undefined}>{fmtNum(n)}</span> : <Badge tone="done">Full</Badge>);
export const remarksOf = (r: RoomRow) => r.remarks.map(([k, v]) => `${k}: ${v}`).join('\n');

/** Every column of a colour of a sample. Each page takes the ones it needs. */
const COLUMNS: GridColumn<RoomRow>[] = [
  { key: 'buyer', header: 'Buyer', width: 96, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 178, value: (r) => r.styleNo }, { key: 'picture', header: 'Picture', width: 62, filterable: false, value: (r) => (r.image ? 'Yes' : 'No'), render: (r) => <ItemPicture image={r.image} item={`${r.item} ${r.styleName || ''}`} styleNo={r.styleNo} /> },
  { key: 'coll', header: 'Collection', width: 84, value: (r) => r.coll || '' }, { key: 'kind', header: 'Sample type', width: 96, value: kindOf }, { key: 'color', header: 'Colour / combo', width: 140, value: (r) => r.color }, { key: 'finish', header: 'Print / Emb', width: 96, value: (r) => r.finish || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 112, value: (r) => r.merchandiser || '' },
  { key: 'now', header: 'Present status', width: 178, value: (r) => r.now.join(' + '), render: (r) => <Words words={r.now} late={r.late} /> }, { key: 'trims', header: 'Trims status', width: 116, value: (r) => (r.trims ? TRIMS_MAP[r.trims]?.[0] || r.trims : 'No update'), render: (r) => <TrimsBadge value={r.trims} /> }, { key: 'approval', header: 'Buyer approval', width: 122, value: (r) => r.approval, render: (r) => <Approval value={r.approval} /> },
  { key: 'needKg', header: 'Required', width: 84, numeric: true, total: true, unit: 'kg', decimals: 1, value: (r) => r.needKg, render: (r) => <span title={r.pieces || undefined}>{r.needKg === null ? '' : fmtNum(r.needKg, 1)}{r.pieces && <small className="sr-sub">{r.pieces}</small>}</span> }, { key: 'dyedKg', header: 'Dyeing delivery', width: 92, numeric: true, total: true, unit: 'kg', decimals: 1, value: (r) => r.dyedKg, render: (r) => (r.dyedKg === null ? '' : fmtNum(r.dyedKg, 1)) },
  { key: 'qty', header: 'Sample qty', width: 78, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty }, { key: 'sewn', header: 'Sewing qty', width: 78, numeric: true, total: true, unit: 'pcs', value: (r) => r.sewn || null }, { key: 'sewLeft', header: 'Sewing balance', width: 80, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty - r.sewn, render: (r) => left(r.qty - r.sewn, r.late) }, { key: 'sent', header: 'Delivery qty', width: 80, numeric: true, total: true, unit: 'pcs', value: (r) => r.sent || null }, { key: 'sentLeft', header: 'Delivery balance', width: 82, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty - r.sent, render: (r) => left(r.qty - r.sent, r.late) },
  { key: 'dyeEnd', header: 'Dyeing end', width: 88, value: (r) => fmtDate(r.dyeEnd), order: (r) => r.dyeEnd || '9' }, { key: 'sewStart', header: 'Sewing start', width: 88, value: (r) => fmtDate(r.sewStart), order: (r) => r.sewStart || '9' }, { key: 'expected', header: 'Expected delivery', width: 94, value: (r) => fmtDate(r.expected), order: (r) => r.expected || '9', render: (r) => <span className={r.late ? 'mj-bad' : undefined}>{fmtDate(r.expected)}</span> },
  { key: 'out', header: 'Actual delivery', width: 126, value: (r) => r.deliveries.map(([d, n]) => `${fmtDate(d) || 'No date'}: ${fmtNum(n)}`).join(', '), order: (r) => lastOut(r) || '', render: (r) => <span className="sr-out">{r.deliveries.map(([d, n], i) => <span key={i}>{d ? fmtDay(d) : 'No date'} <small>{fmtNum(n)} pcs</small></span>)}</span> },
  { key: 'delayReason', header: 'Delay reason', width: 116, value: (r) => r.delayReason || '' }, { key: 'note', header: 'Remarks', width: 170, value: (r) => r.note || '' }, { key: 'remarks', header: 'Remarks of the sections', width: 200, value: remarksOf, render: (r) => <span title={remarksOf(r)}>{remarksOf(r)}</span> },
  { key: 'received', header: 'Order sheet receive', width: 98, value: (r) => fmtDate(r.received), order: (r) => r.received || '' }, { key: 'sewEnd', header: 'Sewing close', width: 92, value: (r) => fmtDate(r.sewEnd), order: (r) => r.sewEnd || '9' }, { key: 'sewnOn', header: 'Actual sewing complete', width: 104, value: (r) => (r.sewn >= r.qty ? fmtDate(r.sewnOn) : ''), order: (r) => r.sewnOn || '' }, { key: 'brand', header: 'Sub-brand', width: 124, value: (r) => r.brand }, { key: 'workOrderNo', header: 'Work order', width: 124, value: (r) => r.workOrderNo || r.sheetNo || '' }, { key: 'item', header: 'Item', width: 130, value: (r) => r.item },
];
const AT = new Map(COLUMNS.map((c) => [c.key, c]));
/** The columns by key, in this order. `band` is the heading above them. */
export const pickColumns = (list: (string | [band: string, keys: string[]])[], hidden: string[] = []): GridColumn<RoomRow>[] => [...list.flatMap((x) => (typeof x === 'string' ? [AT.get(x)!] : x[1].map((k) => ({ ...AT.get(k)!, band: x[0] })))), ...hidden.map((k) => ({ ...AT.get(k)!, hiddenByDefault: true }))];

const names = (rows: RoomRow[], g: (r: RoomRow) => string | null) => [...new Set(rows.map(g).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
/** Search and one list per question. A list offers only what stands in the rows. */
export function RoomFilters({ d, f, set, more = false, team = false, above = false, children }: { above?: boolean; children?: React.ReactNode; d: RoomData; f: RoomFilter; set: (f: RoomFilter) => void; /** also collection, delay reason, trims, approval and finished samples */ more?: boolean; /** also the team, for planning */ team?: boolean }) {
  const list = (k: keyof RoomFilter, all: string, options: (string | [string, string])[]) => (options.length > 1 || f[k]) && <FilterSelect aria-label={all} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })}><option value="">{all}</option>{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</FilterSelect>;
  return <FilterRow above={above}>
    <Text aria-label="Search style, colour, buyer or merchandiser" placeholder="Style, colour or merchandiser" className={f.q ? 'is-on' : ''} value={f.q} onText={(q) => set({ ...f, q })} />
    {list('buyer', 'All buyers', names(d.rows, (r) => r.buyer))}{list('brand', 'All sub-brands', names(d.rows, (r) => r.brand))}{list('kind', 'All sample types', [...new Set(d.rows.flatMap(kindsOf))].sort())}{list('merchandiser', 'All merchandisers', names(d.rows, (r) => r.merchandiser))}{team && list('team', 'All teams', names(d.rows, (r) => r.team || null))}
    {more && <>{list('coll', 'All collections', names(d.rows, (r) => r.coll))}{list('trims', 'Trims status', [...Object.keys(TRIMS_MAP).filter((k) => d.rows.some((r) => r.trims === k)).map((k): [string, string] => [k, TRIMS_MAP[k][0]]), ['NONE', 'No update']])}{list('approval', 'Buyer approval', names(d.rows, (r) => r.approval))}{list('reason', 'Delay reason', names(d.rows, (r) => r.delayReason))}
      <FilterSelect aria-label="Open or delivered" value={f.show === 'open' ? '' : f.show} onChange={(e) => set({ ...f, show: e.target.value || 'open' })}><option value="">Open samples</option><option value="done">Delivered and closed</option><option value="all">All samples</option></FilterSelect></>}
    {children}{filteredRoom(more ? f : { ...f, show: NO_ROOM.show }) && <Button size="sm" variant="quiet" onClick={() => set({ ...NO_ROOM, show: more ? NO_ROOM.show : f.show })}>Clear</Button>}
  </FilterRow>;
}

type Count = Pick<Band, 'n' | 'late' | 'pcs'> & { colours: number };
const Chip = ({ on, name, b, onClick }: { on: boolean; name: string; b: Count; onClick: () => void }) => <button type="button" aria-pressed={on} title={`${name}: ${b.n === b.colours ? '' : `${fmtNum(b.n)} samples, `}${fmtNum(b.colours)} colours, ${fmtNum(b.pcs)} pcs${b.late ? `, ${fmtNum(b.late)} delayed` : ''}`} onClick={onClick}><b>{fmtNum(b.n)}{b.late > 0 && b.late < b.n && <em>{fmtNum(b.late)}</em>}</b><span className={b.late === b.n && b.n > 0 ? 'mj-bad' : undefined}>{name}</span></button>;
const total = (rows: RoomRow[], samples = false): Count => { const n = (l: RoomRow[]) => (samples ? samplesIn(l) : l.length); return { n: n(rows), late: n(rows.filter((r) => r.late)), pcs: rows.reduce((n, r) => n + r.qty, 0), colours: rows.length }; };
const counted = (b: Band, samples: boolean): Count => ({ n: samples ? b.ids.size : b.n, late: samples ? b.lateIds.size : b.late, pcs: b.pcs, colours: b.n });
/** Where the samples stand, and when they are due. Each band counts what the other one leaves. */
export function Bands({ rows, f, set, samples = false }: { rows: RoomRow[]; f: RoomFilter; set: (f: RoomFilter) => void; /** count whole samples and not their colours */ samples?: boolean }) {
  const fx = useFxScope(), stages = cutRoom(rows, f, ['word']), days = cutRoom(rows, f, ['day']), late = stages.filter((r) => r.late), word = (w: string) => set({ ...f, word: f.word === w ? '' : w }), day = (x: string) => set({ ...f, day: f.day === x ? '' : x });
  return <div className="sr-bands" {...fx}>
    <div className="sd-way" role="group" aria-label="Present status"><Chip on={!f.word} name="All stages" b={total(stages, samples)} onClick={() => set({ ...f, word: '' })} />{(late.length > 0 || f.word === 'Delayed') && <Chip on={f.word === 'Delayed'} name="Delayed" b={total(late, samples)} onClick={() => word('Delayed')} />}{stageBand(stages).map((b) => <Chip key={b.id} on={f.word === b.id} name={b.id} b={counted(b, samples)} onClick={() => word(b.id)} />)}</div>
    <div className="sd-way" role="group" aria-label="Expected delivery date"><Chip on={!f.day} name="All dates" b={total(days, samples)} onClick={() => set({ ...f, day: '' })} />{dateBand(days).map((b) => <Chip key={b.id} on={f.day === b.id} name={b.id === 'none' ? 'No date' : fmtDay(b.id)} b={counted(b, samples)} onClick={() => day(b.id)} />)}</div>
  </div>;
}
