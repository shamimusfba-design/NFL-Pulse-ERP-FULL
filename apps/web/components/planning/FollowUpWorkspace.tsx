'use client';
import { useScreenState } from '../../lib/screens';
import { useSearchParams } from 'next/navigation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pictureColumn } from '../sample/ItemPicture';
import { api } from '../../lib/api';
import { barsBy, weekBars } from '../../lib/bars';
import { sum } from '../../lib/cutting';
import { weekOf } from '../../lib/week';
import { balanceAt, behind, FollowData, FollowRow, followState, FollowState, inOrder, moved, nowOf, shipOn, STAGE_COLS } from '../../lib/follow-up';
import { fmtDate, fmtNum } from '../../lib/format';
import { factoryOf } from '../../lib/quality';
import { LIMIT } from '../../lib/limits';
import { toShip } from '../../lib/planning';
import { fabricDue, isSoon, notDone, trimsDue } from '../../lib/quick';
import { Facts, Field, Kpis, LoadError, PickList, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { BarList, Button, Card, Columns, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast, useFresh } from '../ui';
import { FollowTab, FollowTabs } from './FollowTabs';
import { NowFilter, NowStatus, nowColumn } from './NowStatus';
import { weekColumn } from './parts';
import { jobText, percentText, useJobFilter } from './parts';

const STATE: Record<FollowState, StatusMap[string]> = { PASSED: ['Ship date passed', 'red'], SHORT: ['Part shipped, late', 'red'], MISS: ['Late for shipment', 'red'], LATE: ['Step late', 'amber'], OK: ['On time', 'green'], NODATE: ['No ship date', 'amber'], SHIPPED: ['Shipped', 'green'], CANCELLED: ['Cancelled', null] };
type View = 'balance' | 'made' | 'day'; type Row = FollowRow & { state: FollowState; /** the date the factory works to stands in the place of the buyer's, so the week filter follows it */ buyerDate: string | null };
const Red = ({ children }: { children: React.ReactNode }) => <b style={{ color: 'var(--nos-balance)' }}>{children}</b>;

export default function FollowUpPage() { return <Shell title="Follow-up"><ToastProvider><Views /></ToastProvider></Shell>; }
const TABS: [FollowTab, string][] = [['late', 'Jobs behind'], ['pre', 'Before production'], ['run', 'Running jobs'], ['ship', 'Shipment'], ['time', 'Time taken'], ['msg', 'Messages']];
/** One list: the jobs that are behind. The other views stay behind the small list beside it. A link with a job number opens the shipment, as before. */
function Views() {
  const q = useSearchParams(), asked = q.get('view') as FollowTab, [tab, setTab] = useScreenState<FollowTab>('FollowUpWorkspace.list', TABS.some(([k]) => k === asked) ? asked : q.get('q') ? 'ship' : 'late'), pick = (v: FollowTab) => { setTab(v); window.history.replaceState(null, '', `${window.location.pathname}?view=${v}`); };
  return <div className="fl-page pd"><Tools><PickList aria-label="View" value={tab} onText={(v) => pick(v as FollowTab)} options={TABS} /></Tools>{tab === 'ship' ? <Workspace /> : <FollowTabs key={tab} tab={tab} />}</div>;
}
function Workspace() {
  const today = todayDhaka(), { show: toast } = useToast(), [on, setOn] = useScreenState('FollowUpWorkspace.on', today), [data, setData] = useState<FollowData | null>(null), [error, setError] = useState(''), asked = useRef(0), [view, setView] = useScreenState<View>('FollowUpWorkspace.view', 'balance'), [state, setState] = useScreenState('FollowUpWorkspace.state', ''), [now, setNow] = useScreenState('FollowUpWorkspace.now', ''), [open, setOpen] = useState<{ id: string; edit: boolean } | null>(null);
  const load = useCallback(async () => {
    const n = ++asked.current;
    try { const d = await api(`/planning/follow-up?date=${on}`); if (!Array.isArray(d?.jobs)) throw new Error('The ERP server is not connected'); if (n === asked.current) { setData(d); setError(''); } } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [on]);
  useEffect(() => { load(); }, [load]); useFresh(load);
  const all = useMemo<Row[]>(() => inOrder(data?.jobs || [], today).map((j) => ({ ...j, ccd: shipOn(j), buyerDate: j.ccd, state: followState(j, today), now: nowOf(j) })), [data, today]);
  const f = useJobFilter(all), byState = (r: Row) => (!state ? r.state !== 'CANCELLED' : state === 'open' ? !['SHIPPED', 'CANCELLED'].includes(r.state) : r.state === state), rows = useMemo(() => f.shown.filter((r) => byState(r) && (!now || r.now.includes(now))), [f.shown, state, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const isLive = (r: Row) => r.state !== 'SHIPPED' && r.state !== 'CANCELLED', one = open && data?.jobs.find((j) => j.id === open.id);
  const stages = STAGE_COLS.filter(([p]) => rows.some((r) => balanceAt(r, p) !== null));
  const columns: GridColumn<Row>[] = [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: jobText }, { key: 'state', header: 'Shipment Status', width: 150, hiddenByDefault: true, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> },
    { key: 'ship', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd), render: (r) => (r.state === 'PASSED' || r.state === 'SHORT' ? <Red>{fmtDate(r.ccd)}</Red> : fmtDate(r.ccd)) }, weekColumn<Row>((r) => r.ccd), { key: 'days', header: 'Days behind', width: 92, numeric: true, value: (r) => (['PASSED', 'SHORT', 'MISS'].includes(r.state) ? behind({ ...r, ccd: r.buyerDate }) || '' : ''), render: (r) => { const d = ['PASSED', 'SHORT', 'MISS'].includes(r.state) ? behind({ ...r, ccd: r.buyerDate }) : 0; return d ? <Red>{d}</Red> : ''; } },
    nowColumn<Row>((r) => r.made), { key: 'order', header: 'Order pcs', width: 95, numeric: true, total: true, value: (r) => r.orderQty },
    { key: 'fabric', header: 'Fabric', width: 80, align: 'right', value: (r) => percentText(r.fabricPct) }, { key: 'trims', header: 'Trims', width: 80, align: 'right', value: (r) => (r.trims ? `${r.trims.inHouse} / ${r.trims.items}` : '—') },
    ...stages.map(([p, name]): GridColumn<Row> => ({ key: p, header: name, width: 88, numeric: true, total: true, value: (r) => (view === 'day' ? r.day[p] || '' : view === 'made' ? r.made[p] || '' : balanceAt(r, p) ?? '') })),
    { key: 'styleNo', header: 'Style', width: 125, value: (r) => r.styleNo }, pictureColumn((r) => r), { key: 'buyerDate', header: 'Buyer date', width: 100, value: (r) => fmtDate(r.buyerDate) }, { key: 'lastShip', header: 'Last shipment', width: 115, value: (r) => fmtDate(r.lastShip) }, { key: 'factory', header: 'Factory', width: 85, value: (r) => factoryOf(r) }, { key: 'floor', header: 'Floor', width: 90, value: (r) => r.floor || '' }, { key: 'line', header: 'Line', width: 75, value: (r) => r.lineName || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (r) => r.merchandiser || '' }, { key: 'reason', header: 'Reason', width: 200, value: (r) => [r.shipPlan?.reason, r.shipPlan?.note].filter(Boolean).join('. ') },
  ];
  const thisWeek = (r: Row) => !!r.ccd && r.ccd >= today && weekOf(r.ccd) === weekOf(today), packed = (r: Row) => Math.max(0, r.packed - r.ship);
  const x = useCross<Row>([
    { key: 'week', label: 'This week', tone: 'amber', card: true, test: (r) => isLive(r) && thisWeek(r) }, { key: 'ready', label: 'Ready to ship', tone: 'green', card: true, test: (r) => isLive(r) && packed(r) > 0 },
    { key: 'passed', label: 'Ship date passed', tone: 'red', test: (r) => r.state === 'PASSED' || r.state === 'SHORT' }, { key: 'miss', label: 'Late for shipment', tone: 'red', test: (r) => r.state === 'MISS' },
    { key: 'soon', label: `Ships in ${LIMIT.shipAmber} days`, tone: 'amber', test: (r) => isLive(r) && isSoon(r.ccd, today, LIMIT.shipAmber) }, { key: 'step', label: 'Step late', tone: 'amber', test: (r) => r.state === 'LATE' },
    { key: 'fabric', label: 'Fabric due', tone: 'amber', test: (r) => isLive(r) && fabricDue(r.fabricPct) && notDone(r.cut, r.orderQty) }, { key: 'trims', label: 'Trims due', tone: 'amber', test: (r) => isLive(r) && trimsDue(r.trims) && notDone(r.sewn, r.orderQty) },
    { key: 'month', label: 'By the end of this month', tone: 'blue', test: (r) => isLive(r) && !!r.ccd && r.ccd.slice(0, 7) <= today.slice(0, 7) }, { key: 'moved', label: 'Date moved', tone: 'amber', test: (r) => isLive(r) && !!r.shipPlan?.date }, { key: 'open', label: 'To ship', tone: 'blue', card: true, test: (r) => isLive(r) && toShip(r) > 0 }, { key: 'day', label: 'Shipped', tone: 'green', card: true, test: (r) => !!r.day.SHIP },
  ]), seen = x.rows(rows, 'cards'), live = seen.filter(isLive), late = seen.filter((r) => r.state === 'PASSED' || r.state === 'SHORT'), miss = seen.filter((r) => r.state === 'MISS'), week = seen.filter((r) => isLive(r) && thisWeek(r)), ready = seen.filter((r) => isLive(r) && packed(r) > 0), dayOf = (p: string) => sum(seen, (r) => r.day[p] || 0);
  return (
    <div className="fl-page">
      {f.bar(<><FilterSelect aria-label="Shipment status" value={state} onChange={(e) => setState(e.target.value)}><option value="">All shipment status</option><option value="open">Open</option>{Object.entries(STATE).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</FilterSelect><NowFilter rows={f.shown} value={now} onPick={setNow} /></>, !!state || !!now, () => { setState(''); setNow(''); })}
      <LoadError error={error} retry={load} />
      {!data ? !error && <SkeletonTable rows={8} /> : <>
        <Kpis {...x.cards} items={[{ label: 'This week', value: sum(week, toShip), unit: `pcs · ${fmtNum(week.length)} jobs`, tone: 'amber', pick: 'week' }, { label: 'Ready to ship', value: sum(ready, packed), unit: `pcs packed · ${fmtNum(ready.length)} jobs`, tone: 'green', pick: 'ready' }, { label: 'To ship', value: sum(live, toShip), unit: `pcs · ${fmtNum(live.length)} jobs`, tone: 'blue', pick: 'open' }, { label: 'Ship date passed', value: sum(late, toShip), unit: `pcs · ${fmtNum(late.length)} jobs`, tone: 'red', pick: 'passed' }, { label: 'Late for shipment', value: sum(miss, toShip), unit: `pcs · ${fmtNum(miss.length)} jobs`, tone: 'red', pick: 'miss' }, { label: on === today ? 'Shipped today' : `Shipped ${fmtDate(on)}`, value: dayOf('SHIP'), unit: `pcs · ${fmtNum(dayOf('SEW'))} sewn`, tone: 'green', pick: 'day' }]} />
        <div className="sh-band">
          <div className="is-wide"><Card title="To ship by week, pcs"><Columns items={weekBars(live, (r) => r.ccd, toShip, today, { red: (r) => r.state === 'MISS', keep: f.filter.week }).slice(0, 14)} picked={f.filter.week} onPick={(week) => f.setFilter({ ...f.filter, week: f.filter.week === week ? '' : week })} /></Card></div>
          <Card title="To ship by buyer, pcs"><BarList items={barsBy(live, (r) => r.buyer, [['blue', toShip]], { top: 5, keep: f.filter.buyer })} picked={f.filter.buyer} onPick={(buyer) => f.setFilter({ ...f.filter, buyer: f.filter.buyer === buyer ? '' : buyer })} /></Card>
        </div>
        <Tools><Tabs<View> value={view} onChange={setView} items={[['balance', 'Balance'], ['made', 'Total done'], ['day', 'Day']]} /><span className="spacer" /><Text type="date" aria-label="Day" max={today} value={on} onText={(v) => { if (v) { setOn(v); setView('day'); } }} /></Tools>
        <DataGrid storageKey="follow-up" exportName={`production-shipment-follow-up-${view}`} {...x.table(rows)} columns={columns} rowKey={(r) => r.id} frozenColumns={2} selectedRowKey={open?.id} onRowClick={(r) => setOpen({ id: r.id, edit: false })} emptyText="No job found" />
      </>}
      {data && one && open && (open.edit ? <ShipDatePanel job={one} canCancel={!!data.canCancel} reasons={data.reasons} today={today} onClose={() => setOpen({ id: one.id, edit: false })} onSaved={(t) => { toast(t); setOpen(null); load(); }} /> : <JobPanel job={one} today={today} date={on} can={data.can} onEdit={() => setOpen({ id: one.id, edit: true })} onClose={() => setOpen(null)} />)}
    </div>
  );
}

function JobPanel({ job: j, today, date, can, onEdit, onClose }: { job: FollowRow; today: string; date: string; can: boolean; onEdit: () => void; onClose: () => void }) {
  const p = j.shipPlan, state = followState(j, today);
  return (
    <SidePanel title={jobText(j)} onClose={onClose} extra={<>{can && state !== 'SHIPPED' && <Button type="button" variant="primary" onClick={onEdit}>Ship date</Button>}<Button type="button" onClick={() => { window.location.href = `/jobs/${encodeURIComponent(j.jobNo)}`; }}>Job 360</Button></>}>
      <div className="fl-job fl-wide"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span><Status map={STATE} value={state} /></div>
      <Facts rows={[['Buyer ship date', fmtDate(j.ccd) || '—'], ['Factory ship date', p?.date ? `${fmtDate(p.date)}${moved(j) ? `, ${moved(j)} days ${moved(j) > 0 ? 'later' : 'earlier'}` : ''}` : ''], ['Reason', p ? [p.reason, p.note].filter(Boolean).join('. ') : ''], ['Expected', behind(j) > 0 ? <Red>{behind(j)} days late</Red> : state === 'OK' || state === 'LATE' ? 'In time' : ''], ['Present status', <NowStatus key="now" job={{ ...j, now: nowOf(j) }} made={j.made} full />], ['Sewing', [j.lineName && `Line ${j.lineName}`, j.start && `${fmtDate(j.start)} to ${fmtDate(j.finish)}`].filter(Boolean).join(', ')], ['Fabric', j.fabricRequired ? `${fmtNum(j.fabricDelivered)} of ${fmtNum(j.fabricRequired)} kg` : ''], ['Trims in house', j.trims ? `${j.trims.inHouse} of ${j.trims.items} items` : ''], ['Last shipment', fmtDate(j.lastShip)]]} />
      <table className="ct-size fl-wide"><thead><tr><th>Pcs</th><th>{date === today ? 'Today' : fmtDate(date)}</th><th>Total</th><th>Balance</th></tr></thead><tbody>{STAGE_COLS.filter(([k]) => balanceAt(j, k) !== null).map(([k, name]) => { const left = balanceAt(j, k)!; return <tr key={k}><td>{name}</td><td>{j.day[k] ? fmtNum(j.day[k]) : ''}</td><td>{fmtNum(j.made[k] || 0)}</td><td className={left ? 'r' : 'g'}>{fmtNum(left)}</td></tr>; })}</tbody></table>
      {!!p?.changes.length && <table className="ct-size fl-wide"><thead><tr><th>Changed</th><th>Ship date</th><th>Reason</th><th>By</th></tr></thead><tbody>{[...p.changes].reverse().map((c, i) => <tr key={i}><td>{fmtDate(c.on)}</td><td>{c.cancelled ? 'Cancelled' : c.date ? fmtDate(c.date) : 'Buyer date'}</td><td style={{ whiteSpace: 'normal' }}>{[c.reason, c.note].filter(Boolean).join('. ')}</td><td>{c.by || ''}</td></tr>)}</tbody></table>}
    </SidePanel>
  );
}

function ShipDatePanel({ job: j, canCancel, reasons, today, onClose, onSaved }: { job: FollowRow; canCancel: boolean; reasons: string[]; today: string; onClose: () => void; onSaved: (t: string) => void }) {
  const was = j.shipPlan, [f, setF] = useState({ date: was?.date || j.ccd || '', reason: '', note: '', cancelled: false }), set = (k: 'date' | 'reason' | 'note') => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => { await post('/planning/ship-date', { styleId: j.id, ...f }); onSaved(f.cancelled ? `${jobText(j)} cancelled` : `${jobText(j)}: ship date saved`); };
  return (
    <SidePanel title={`${jobText(j)} · Ship date`} onClose={onClose} onSave={save} saveLabel={f.cancelled ? 'Cancel order' : was?.cancelled ? 'Open again' : 'Save'} tone={f.cancelled ? 'danger' : 'primary'}>
      <Facts rows={[['Buyer ship date', fmtDate(j.ccd) || '—'], ['Factory ship date', was?.date ? fmtDate(was.date) : ''], ['To ship', `${fmtNum(toShip(j))} pcs`]]} />
      {canCancel && !was?.cancelled && !j.ship && <div className="fl-wide"><Tabs value={f.cancelled ? 'cancel' : 'date'} onChange={(v) => setF({ ...f, cancelled: v === 'cancel' })} items={[['date', 'New date'], ['cancel', 'Cancel order']]} /></div>}
      {!f.cancelled && <Field label="Ship date"><Text type="date" required min={today} value={f.date} onText={set('date')} /></Field>}
      <Field label="Reason"><Text required list="fu-reasons" maxLength={80} value={f.reason} onText={set('reason')} /></Field><datalist id="fu-reasons">{reasons.map((r) => <option key={r} value={r} />)}</datalist>
      <Field label="Note" wide><Text maxLength={300} value={f.note} onText={set('note')} /></Field>
    </SidePanel>
  );
}
