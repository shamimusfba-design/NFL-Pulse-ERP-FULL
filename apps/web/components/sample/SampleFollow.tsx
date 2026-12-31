'use client';
import { useScreenState } from '../../lib/screens';
import { FileSpreadsheet, Plus } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { byExpected, cutRoom, NO_ROOM, RoomFilter, RoomRow, wordsOf } from '../../lib/room';
import { Tabs } from '../fabric/kit';
import { Button, DataGrid, GridFold } from '../ui';
import { ItemPicture } from './ItemPicture';
import { kindOf, pickColumns, RoomFilters, RoomPage, RoomProps, TrimsBadge, Words } from './room';
import { RoomPanel } from './RoomPanel';
import { SampleBulk } from './SampleBulk';
import { AddPanel, ImportPanel } from './SchedulePanels';

/** One line per colour with everything the sections write; folded by style or by style and sample type. */
export default function SampleFollow() { return <RoomPage title="Sample Follow-up">{(p) => <Page {...p} />}</RoomPage>; }
const COLUMNS = pickColumns([['Order', ['buyer', 'styleNo', 'picture', 'coll', 'kind', 'color', 'finish', 'merchandiser']], ['Status', ['now', 'trims', 'approval']], ['Fabric, kg', ['needKg', 'dyedKg']], ['Sewing, pcs', ['qty', 'sewn', 'sewLeft']], ['Delivery, pcs', ['sent', 'sentLeft']], ['T&A', ['dyeEnd', 'sewStart', 'expected']], ['Delivery', ['out']], ['Remarks', ['delayReason', 'note', 'remarks']]], ['received', 'sewEnd', 'sewnOn', 'brand', 'workOrderNo', 'item']);
type View = 'colour' | 'kind' | 'style';
const names = (l: RoomRow[], g: (r: RoomRow) => string | null, what: string) => { const v = [...new Set(l.map(g).filter(Boolean))]; return v.length > 1 ? `${fmtNum(v.length)} ${what}` : v[0] || ''; };
const add = (l: RoomRow[], g: (r: RoomRow) => number | null) => (l.every((r) => g(r) === null) ? null : l.reduce((n, r) => n + (g(r) || 0), 0)), first = (l: RoomRow[], g: (r: RoomRow) => string | null) => fmtDate(l.filter((r) => !r.ended || l.every((x) => x.ended)).map(g).filter(Boolean).sort()[0]);
/** What the folded line says: sums, the words of all its colours, and the earliest open date. */
const CELLS: GridFold<RoomRow>['cells'] = {
  picture: (l) => { const r = l.find((x) => x.image) || l[0]; return <ItemPicture image={r.image} item={`${r.item} ${r.styleName || ''}`} styleNo={r.styleNo} />; }, coll: (l) => names(l, (r) => r.coll, 'collections'), kind: (l) => names(l, kindOf, 'types'), color: (l) => (l.length > 1 ? `${fmtNum(new Set(l.map((r) => r.color)).size)} colours` : l[0].color), finish: (l) => names(l, (r) => r.finish, 'kinds'), merchandiser: (l) => names(l, (r) => r.merchandiser, 'people'),
  now: (l) => <Words words={wordsOf(l)} late={l.some((r) => r.late)} />, trims: (l) => (new Set(l.map((r) => r.trims)).size > 1 ? 'Several' : <TrimsBadge value={l[0].trims} />), approval: (l) => names(l, (r) => r.approval, 'answers'),
  needKg: (l) => fmtKg(add(l, (r) => r.needKg)), dyedKg: (l) => fmtKg(add(l, (r) => r.dyedKg)), qty: (l) => fmtNum(add(l, (r) => r.qty)), sewn: (l) => fmtNum(add(l, (r) => r.sewn)), sewLeft: (l) => fmtNum(add(l, (r) => r.qty - r.sewn)), sent: (l) => fmtNum(add(l, (r) => r.sent)), sentLeft: (l) => fmtNum(add(l, (r) => r.qty - r.sent)),
  dyeEnd: (l) => first(l, (r) => r.dyeEnd), sewStart: (l) => first(l, (r) => r.sewStart), expected: (l) => <span className={l.some((r) => r.late) ? 'mj-bad' : undefined}>{first(l, (r) => r.expected)}</span>, delayReason: (l) => names(l, (r) => r.delayReason, 'reasons'),
};
const fmtKg = (n: number | null) => (n === null ? '' : fmtNum(n, 1));
function Page({ d, load, saved }: RoomProps) {
  const asked = useSearchParams(), [f, setF] = useState<RoomFilter>(() => ({ ...NO_ROOM, ...Object.fromEntries(Object.keys(NO_ROOM).flatMap((k) => (asked.get(k) ? [[k, asked.get(k)!]] : []))) })), [view, setView] = useScreenState<View>('SampleFollow.Page.view', 'style'), [open, setOpen] = useState(''), [form, setForm] = useState('');
  const rows = useMemo(() => cutRoom(d.rows, f).sort(byExpected), [d.rows, f]), row = d.rows.find((r) => r.id === open), done = (t: string) => { setForm(''); saved(t); };
  const fold: GridFold<RoomRow> | undefined = view === 'colour' ? undefined : { keyOf: (r) => (view === 'style' ? r.styleKey : r.rowId), name: view === 'style' ? 'styles' : 'samples', arrow: 'styleNo', once: ['buyer', 'styleNo'], cells: CELLS };
  return <>
    <RoomFilters d={d} f={f} set={setF} more />
    <DataGrid key={view} storageKey={`sample-follow-${view}`} exportName="sample-follow-up" rows={rows} columns={COLUMNS} rowKey={(r) => r.id} fold={fold} frozenColumns={3} emptyText="No sample here" onRowClick={(r) => setOpen(r.id)} selectable={d.can.room} bulkActions={(picked) => <SampleBulk d={d} picked={picked} onSaved={saved} />}
      quick={[{ key: 'late', label: 'Delayed', tone: 'red', test: (r) => r.late }, { key: 'today', label: 'Delivery today', tone: 'amber', test: (r) => r.expected === d.today && !r.ended }, { key: 'sew', label: 'Ready for sewing', tone: 'green', test: (r) => r.now.includes('Ready for Sewing') }, { key: 'answer', label: 'Buyer comments due', tone: 'amber', test: (r) => r.approval === 'Comments Due' }, { key: 'sms', label: 'SMS', tone: null, test: (r) => r.group === 'SMS' }, { key: 'pp', label: 'PP', tone: null, test: (r) => r.group === 'PP' }]}
      toolbarLeft={<><Tabs value={view} onChange={(v: View) => setView(v)} items={[['style', 'Style wise'], ['kind', 'Sample type wise'], ['colour', 'Colour wise']]} />{d.can.room && <><Button size="sm" onClick={() => setForm('import')}><FileSpreadsheet size={15} />Import</Button><Button size="sm" onClick={() => setForm('add')}><Plus size={15} />Sample</Button></>}</>} />
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setOpen} onClose={() => setOpen('')} onSaved={saved} />}
    {form === 'import' && <ImportPanel onClose={() => setForm('')} onSaved={(t) => done(t)} />}{form === 'add' && <AddPanel rows={d.rows} onClose={() => setForm('')} onSaved={done} />}
  </>;
}
