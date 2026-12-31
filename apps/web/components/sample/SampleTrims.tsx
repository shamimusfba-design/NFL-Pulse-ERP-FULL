'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { byExpected, cutRoom, NO_ROOM, RoomFilter, RoomRow, TRIMS_IN } from '../../lib/room';
import { Pick, post, Tabs } from '../fabric/kit';
import { Button, DataGrid, GridColumn } from '../ui';
import { pickColumns, RoomFilters, Loaded, RoomProps, TRIMS_MAP, Words } from './room';
import { RoomPanel } from './RoomPanel';

/** The Samples tab of the Trims Store: a line per sample. In-house opens the way to sewing by itself. */
export default function SampleTrims() { return <Loaded>{(p) => <Page {...p} />}</Loaded>; }
type Line = RoomRow & { all: RoomRow[] };
function Page({ d, saved }: RoomProps) {
  const [f, setF] = useState<RoomFilter>(NO_ROOM), [tab, setTab] = useScreenState<'open' | 'in'>('SampleTrims.Page.tab', 'open'), [status, setStatus] = useScreenState('SampleTrims.Page.status', ''), [busy, setBusy] = useState(false), [open, setOpen] = useState(''), row = d.rows.find((r) => r.id === open);
  const rows = useMemo((): Line[] => { const by = new Map<string, RoomRow[]>(); for (const r of cutRoom(d.rows, f).sort(byExpected)) by.set(r.rowId, [...(by.get(r.rowId) || []), r]); return [...by.values()].map((all) => ({ ...all[0], qty: all.reduce((n, r) => n + r.qty, 0), color: all.map((r) => r.color).join(', '), now: [...new Set(all.flatMap((r) => r.now))], late: all.some((r) => r.late), all })); }, [d.rows, f]), isIn = (r: Line) => TRIMS_IN.includes(r.trims || ''), list = rows.filter((r) => isIn(r) === (tab === 'in'));
  const save = async (l: Line[]) => { setBusy(true); try { const r = await post('/merch/sample-tracking/materials', { ids: l.map((x) => x.rowId), trims: status }, 'PATCH'); setStatus(''); saved(`${fmtNum(r.done)} saved, ${TRIMS_MAP[status][0].toLowerCase()}`); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  const own: GridColumn<Line>[] = [{ key: 'item', header: 'Item', width: 130, value: (r) => r.item }, { key: 'trimsList', header: 'Trims list', width: 220, value: (r) => r.trimsList || '', render: (r) => <span title={r.trimsList || undefined}>{r.trimsList}</span> }];
  return <>
    <RoomFilters d={d} f={f} set={setF} more />
    <DataGrid storageKey="sample-trims" exportName="sample-trims" rows={list} columns={[...pickColumns(['buyer', 'styleNo', 'picture']), own[0], ...pickColumns(['kind', 'qty', 'trims']), own[1], ...pickColumns(['sewStart', 'expected', 'merchandiser']), { key: 'now', header: 'Present status', width: 178, value: (r: Line) => r.now.join(' + '), render: (r: Line) => <Words words={r.now} late={r.late} /> }, ...pickColumns(['remarks'], ['color', 'coll', 'brand', 'workOrderNo'])] as GridColumn<Line>[]} rowKey={(r) => r.rowId} frozenColumns={3} emptyText="No sample here" onRowClick={(r) => setOpen(r.id)} selectable={d.can.trims}
      quick={[{ key: 'late', label: 'Delayed', tone: 'red', test: (r) => r.late }, { key: 'due', label: 'Trims Due', tone: 'red', test: (r) => r.trims === 'NOT_STARTED' }, { key: 'none', label: 'No update', tone: 'amber', test: (r) => !r.trims }, { key: 'ordered', label: 'Ordered', tone: 'blue', test: (r) => r.trims === 'ORDERED' }, { key: 'part', label: 'Partial in-house', tone: 'amber', test: (r) => r.trims === 'PARTLY_IN_HOUSE' }]}
      toolbarLeft={<Tabs value={tab} onChange={(t: 'open' | 'in') => setTab(t)} items={[['open', 'To do', rows.filter((r) => !isIn(r)).length], ['in', 'All in', rows.filter(isIn).length]]} />}
      bulkActions={(picked) => <span className="sl-bulk"><Pick aria-label="Trims status" value={status} empty="Trims status" options={Object.keys(TRIMS_MAP).map((k): [string, string] => [k, TRIMS_MAP[k][0]])} onText={setStatus} /><Button size="sm" variant="primary" data-enter="save" disabled={busy || !status || !picked.length} onClick={() => save(picked)}>Save ({fmtNum(picked.length)})</Button></span>} />
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setOpen} onClose={() => setOpen('')} onSaved={saved} />}
  </>;
}
