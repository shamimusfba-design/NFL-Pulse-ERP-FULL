'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Act, actsOf, byExpected, cutRoom, isLive, needsEmb, needsPrint, NO_ROOM, RoomFilter, RoomRow } from '../../lib/room';
import { Tabs } from '../fabric/kit';
import { Button, DataGrid, GridColumn } from '../ui';
import { DateInput } from '../ui/DateInput';
import { pickColumns, RoomFilters, RoomPage, RoomProps, send } from './room';
import { RoomPanel } from './RoomPanel';

type What = 'print' | 'emb';
type Tab = 'here' | 'coming' | 'done';
const SAY = { print: { title: 'Sample Print', ok: 'Print ok', needs: needsPrint, in: 'printIn', out: 'printOut', act: 'printIn' as Act }, emb: { title: 'Sample Embroidery', ok: 'Emb. ok', needs: needsEmb, in: 'embIn', out: 'embOut', act: 'embIn' as Act } };
/** The samples of the print or embroidery section. "Ok" here moves the sample on by itself in the sample room. */
export default function SampleStep({ what }: { what: What }) { return <RoomPage title={SAY[what].title}>{(p) => <Page {...p} what={what} />}</RoomPage>; }
function Page({ d, saved, what }: RoomProps & { what: What }) {
  const say = SAY[what], can = d.can[what], [f, setF] = useScreenState<RoomFilter>('SampleStep.f', { ...NO_ROOM, show: 'all' }), [tab, setTab] = useScreenState<Tab>('SampleStep.Page.tab', 'here'), [open, setOpen] = useState(''), [day, setDay] = useState(d.today), [busy, setBusy] = useState(false), row = d.rows.find((r) => r.id === open), at = (r: RoomRow, k: string) => (r.track as Record<string, string | undefined>)[k] || null;
  const rows = useMemo(() => cutRoom(d.rows, f).filter((r) => say.needs(r)).sort(byExpected), [d.rows, f, say]), tabOf = (r: RoomRow): Tab | '' => (at(r, say.in) ? 'done' : actsOf(r).includes(say.act) ? 'here' : isLive(r) && !r.sewn ? 'coming' : ''), list = rows.filter((r) => tabOf(r) === tab), date = (key: string, header: string): GridColumn<RoomRow> => ({ key, header, width: 96, value: (r) => fmtDate(at(r, key)), order: (r) => at(r, key) || '' });
  const go = async (picked: RoomRow[], on: boolean) => { setBusy(true); try { saved(await send('steps', { keys: picked.map((r) => r.key), step: say.in, ...(on ? { day } : {}) }, on ? `saved, ${say.ok.toLowerCase()}` : 'taken back')); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  return <>
    <RoomFilters d={{ ...d, rows }} f={f} set={setF} />
    <DataGrid key={tab} storageKey={`sample-${what}-${tab === 'done' ? 'done' : 'open'}`} exportName={`sample-${what}`} rows={list} columns={[...pickColumns(['buyer', 'styleNo', 'picture', 'kind', 'color', 'qty', 'finish']), { key: 'place', header: 'Place on the garment', width: 130, value: (r) => r.place || '' }, date(say.out, 'Sent'), ...(tab === 'done' ? [date(say.in, say.ok)] : []), ...pickColumns(['now', 'expected', 'merchandiser', 'remarks'], ['coll', 'brand', 'workOrderNo', 'sewStart'])]} rowKey={(r) => r.id} frozenColumns={3} emptyText="No sample here" onRowClick={(r) => setOpen(r.id)} selectable={can && tab !== 'coming'}
      quick={tab === 'done' ? [] : [{ key: 'late', label: 'Delayed', tone: 'red', test: (r) => r.late }, { key: 'pp', label: 'PP', tone: null, test: (r) => r.group === 'PP' }, { key: 'sms', label: 'SMS', tone: null, test: (r) => r.group === 'SMS' }]}
      toolbarLeft={<Tabs value={tab} onChange={(t: Tab) => setTab(t)} items={([['here', 'To do'], ['coming', 'Coming'], ['done', 'Done']] as const).map(([k, n]) => [k, n, rows.filter((r) => tabOf(r) === k).length])} />}
      bulkActions={(picked) => (tab === 'done' ? <Button size="sm" disabled={busy || !picked.length} onClick={() => go(picked, false)}>Take back ({fmtNum(picked.length)})</Button> : <span className="sl-bulk"><DateInput className="fl-input" aria-label="Day" max={d.today} value={day} onChange={(e) => setDay(e.target.value)} /><Button size="sm" variant="primary" data-enter="save" disabled={busy || !day || !picked.length} onClick={() => go(picked, true)}>{say.ok} ({fmtNum(picked.length)})</Button></span>)} />
    {row && <RoomPanel key={row.id} row={row} d={d} onPick={setOpen} onClose={() => setOpen('')} onSaved={saved} />}
  </>;
}
