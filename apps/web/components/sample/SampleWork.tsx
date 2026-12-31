'use client';
import { useScreenState } from '../../lib/screens';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { byExpected, cutRoom, NO_ROOM, RoomFilter, Work } from '../../lib/room';
import { Tabs } from '../fabric/kit';
import { DataGrid } from '../ui';
import { Bands, pickColumns, RoomFilters, RoomPage, RoomProps } from './room';
import { DayPlan } from './DayPlan';
import { RoomPanel } from './RoomPanel';
import { SampleBulk } from './SampleBulk';
import { TargetSetting } from './TargetSetting';

const COLUMNS = pickColumns(['buyer', 'styleNo', 'picture', 'kind', 'color', 'qty', 'now', 'trims', 'expected', 'sewLeft', 'note'], ['merchandiser', 'finish', 'sentLeft', 'delayReason', 'brand', 'coll', 'dyeEnd', 'sewStart', 'sewEnd', 'workOrderNo']);

/** Daily Work: choose a status or a date, tick the samples and save them together. The plan of the days has a tab of its own. */
export default function SampleWork() { return <RoomPage title="Daily Work">{(p) => <Page {...p} />}</RoomPage>; }
function Page({ d, saved }: RoomProps) {
  const [tab, setTab] = useScreenState('SampleWork.Page.tab', useSearchParams().get('tab') || 'work'), [f, setF] = useScreenState<RoomFilter>('SampleWork.f', NO_ROOM), [open, setOpen] = useState(''), [day, setDay] = useState(d.today), [work, setWork] = useState<Work>('SEW');
  const rows = useMemo(() => cutRoom(d.rows, f).sort(byExpected), [d.rows, f]), row = d.rows.find((r) => r.id === open), tabs = <Tabs value={tab} onChange={setTab} items={[['work', 'Work'], ['plan', 'Day plan'], ['target', 'Target setting']]} />;
  return <>
    {tab === 'work' ? <>
      <Bands rows={d.rows} f={f} set={setF} />
      <RoomFilters d={d} f={f} set={setF} />
      <DataGrid storageKey="sample-daily-work" exportName="sample-daily-work" rows={rows} columns={COLUMNS} rowKey={(r) => r.id} frozenColumns={3} emptyText="No sample here" onRowClick={(r) => setOpen(r.id)} selectable={d.can.room} toolbarLeft={tabs}
        bulkActions={(picked) => <SampleBulk d={d} picked={picked} onSaved={saved} />} />
    </> : tab === 'plan' ? <DayPlan d={d} saved={saved} tabs={tabs} day={day} setDay={setDay} onOpen={setOpen} onTarget={(w) => { setWork(w); setTab('target'); }} /> : <TargetSetting work={work} setWork={setWork} d={d} saved={saved} tabs={tabs} day={day} setDay={setDay} />}
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setOpen} onClose={() => setOpen('')} onSaved={saved} />}
  </>;
}
