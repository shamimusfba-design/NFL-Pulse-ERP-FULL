'use client';
import { useScreenState } from '../../lib/screens';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { isSoon, Quick, statusQuick } from '../../lib/quick';
import { allocations, cellOf, Lot, LotData, LotJob, lotRows, LotStatus, NEXT, Ref, typeCell } from '../../lib/lots';
import { filterQuality, QualityFilter, startFilter } from '../../lib/quality';
import { Facts, Field, Kpis, LoadError, Num, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useCross, useToast, useFresh } from '../ui';
import { FilterBar, Selects } from '../yarnknit/shared';
import './lots.css';

const LOT: StatusMap = { DRAFT: ['Draft', 'amber'], APPROVED: ['Approved', 'blue'], RELEASED: ['Released', 'green'], CLOSED: ['Closed', null], CANCELLED: ['Cancelled', 'red'] };
type Open = { lot: string } | { job: LotJob } | null;

export default function LotsWorkspace() { return <Shell title="Production Lots"><ToastProvider><Workspace /></ToastProvider></Shell>; }
const LOT_QUICK = statusQuick<Lot>({ ...LOT, DRAFT: ['To approve', 'amber'], APPROVED: ['To release', 'amber'] }, (r) => r.status, ['DRAFT', 'APPROVED', 'RELEASED', 'CLOSED', 'CANCELLED']);
function Workspace() {
  const x = useCross<Lot>(LOT_QUICK);
  const { show } = useToast(), today = todayDhaka(), { data, ready, error, load } = useLists({ d: '/production-lots' }), [tab, setTab] = useScreenState<'lots' | 'jobs'>('LotsWorkspace.tab', 'jobs'), [filter, setFilter] = useScreenState<QualityFilter>('LotsWorkspace.filter', startFilter), [open, setOpen] = useState<Open>(null);
  useFresh(load);
  const d: LotData | undefined = data.d, lots = useMemo(() => filterQuality(d?.lots || [], filter), [d, filter]), jobs = useMemo(() => filterQuality(d?.jobs || [], filter), [d, filter]);
  const lotColumns = useMemo<GridColumn<Lot>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: (r) => r.jobNo }, { key: 'style', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'code', header: 'Lot', width: 90, value: (r) => r.code }, { key: 'name', header: 'Name', width: 140, value: (r) => r.name || '' },
    { key: 'status', header: 'Status', width: 105, value: (r) => statusText(LOT, r.status), render: (r) => <Status map={LOT} value={r.status} /> }, { key: 'lotQty', header: 'Lot pcs', width: 100, numeric: true, total: true, value: (r) => r.lotQty }, { key: 'qty', header: 'Order', width: 100, numeric: true, value: (r) => r.qty },
    { key: 'ship', header: 'Ship date', width: 95, value: (r) => fmtDate(r.shipDate) }, { key: 'po', header: 'PO', width: 200, value: (r) => r.refs.join(', ') }, { key: 'mr', header: 'Merchandiser', width: 140, value: (r) => r.merchandiser || '' },
  ], []);
  const jobColumns = useMemo<GridColumn<LotJob>[]>(() => [
    { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'job', header: 'Job', width: 110, value: (r) => r.jobNo }, { key: 'style', header: 'Style', width: 140, value: (r) => r.styleNo }, { key: 'item', header: 'Item', width: 200, value: (r) => r.item }, { key: 'pos', header: 'POs', width: 70, numeric: true, value: (r) => r.pos },
    { key: 'qty', header: 'Order', width: 100, numeric: true, total: true, value: (r) => r.qty }, { key: 'in', header: 'In lots', width: 100, numeric: true, total: true, value: (r) => r.inLots }, { key: 'left', header: 'Left', width: 100, numeric: true, total: true, value: (r) => r.qty - r.inLots }, { key: 'ship', header: 'Ship date', width: 95, value: (r) => fmtDate(r.ccd) }, { key: 'mr', header: 'Merchandiser', width: 140, value: (r) => r.merchandiser || '' },
  ], []);
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const seen = x.rows(lots, 'cards'), live = seen.filter((l) => l.status !== 'CANCELLED'), of = (s: LotStatus) => seen.filter((l) => l.status === s), current = open && 'lot' in open ? d.lots.find((l) => l.id === open.lot) : null, done = (t: string) => { show(t); setOpen(null); load(); };
  const jobQuick: Quick<LotJob>[] = [{ key: 'soon', label: `Ships in ${LIMIT.nearDays} days`, tone: 'amber', test: (r) => isSoon(r.ccd, today, LIMIT.nearDays) }, { key: 'none', label: 'No lot yet', tone: 'amber', test: (r) => !r.inLots }, { key: 'part', label: 'Partly in lots', tone: 'blue', test: (r) => r.inLots > 0 && r.inLots < r.qty }];
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['jobs', 'Jobs to divide', jobs.length], ['lots', 'Lots', lots.length]]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint="Job, style or buyer"><Selects ta={{ step: 'cutting' }} pool={tab === 'lots' ? d.lots : d.jobs} filter={filter} setFilter={setFilter} extra={[]} /></FilterBar>
      <Kpis picked={tab === 'lots' ? x.cards.picked : ''} onPick={(key) => { if (tab === 'lots' || x.cards.picked !== key) x.cards.onPick(key); setTab('lots'); }} items={[{ label: 'Lots', value: live.length, unit: `${fmtNum(live.reduce((a, l) => a + l.lotQty, 0))} pcs`, tone: 'blue' }, { label: 'To approve', value: of('DRAFT').length, tone: 'amber', pick: 'DRAFT' }, { label: 'To release', value: of('APPROVED').length, tone: 'amber', pick: 'APPROVED' }, { label: 'Released', value: of('RELEASED').length, tone: 'green', pick: 'RELEASED' }]} />
      {tab === 'lots' ? <DataGrid storageKey="lots" exportName="production-lots" {...x.table(lots)} columns={lotColumns} rowKey={(r) => r.id} onRowClick={(r) => setOpen({ lot: r.id })} emptyText="No lots yet" />
        : <DataGrid storageKey="lots-jobs" exportName="jobs-to-divide" rows={jobs} columns={jobColumns} rowKey={(r) => r.styleId} onRowClick={(job) => setOpen({ job })} emptyText="No job with colour and size quantities is left" quick={jobQuick} />}
      {open && 'job' in open && <NewLot job={open.job} onClose={() => setOpen(null)} onDone={done} />}
      {current && <LotPanel key={current.id} lot={current} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

function NewLot({ job, onClose, onDone }: { job: LotJob; onClose: () => void; onDone: (t: string) => void }) {
  const [refs, setRefs] = useState<Ref[] | null>(null), [error, setError] = useState(''), [picked, setPicked] = useState<string[]>([]), [typed, setTyped] = useState<Record<string, string>>({}), [f, setF] = useState({ name: '', shipmentDate: '', notes: '' });
  useEffect(() => { api(`/production-lots/styles/${job.styleId}/overview`).then((o) => { const l: Ref[] = (o.references || []).filter((r: Ref) => r.breakdown.some((b) => b.remainingQty > 0)); setRefs(l); if (l.length === 1) pick(l, [l[0].id]); }).catch((e) => setError(e.message)); }, [job.styleId]);
  function pick(all: Ref[], ids: string[]) { setPicked(ids); const dates = [...new Set(all.filter((r) => ids.includes(r.id)).map((r) => r.shipmentDate))]; setF((x) => ({ ...x, shipmentDate: dates.length === 1 && dates[0] ? dates[0] : '' })); }
  const { sizes, rows } = lotRows(refs || [], picked), { list, problem, total } = allocations(rows, typed), left = job.qty - job.inLots;
  return (
    <SidePanel title={`New lot, job ${job.jobNo}`} onClose={onClose} saveLabel="Make lot" disabled={!list.length || !!problem || !f.shipmentDate}
      onSave={job.mine ? async () => { const lot = await post(`/production-lots/styles/${job.styleId}`, { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), allocations: list }); onDone(`${lot.code} made, ${fmtNum(lot.totalQty)} pcs`); } : undefined}>
      <div className="fl-job fl-wide lt-wide"><span><b>{job.buyer} · {job.styleNo}</b><br />{fmtNum(left)} of {fmtNum(job.qty)} pcs left</span></div>
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}{!refs && !error && <div className="fl-wide"><SkeletonTable rows={3} /></div>}
      {!job.mine && <div className="fl-wide"><Alert tone="info">The merchandiser of the job makes the lots</Alert></div>}
      {refs?.length === 0 && <div className="fl-wide"><Alert tone="info">Add the PO with its colours and sizes to the order first</Alert></div>}
      {!!refs?.length && <div className="fl-f fl-wide">PO<div className="fl-chips">{refs.map((r) => <button type="button" key={r.id} aria-pressed={picked.includes(r.id)} onClick={() => pick(refs, picked.includes(r.id) ? picked.filter((x) => x !== r.id) : [...picked, r.id])}>{r.reference}{r.market ? ` · ${r.market}` : ''}<small>{fmtNum(r.remainingQty)} pcs · {fmtDate(r.shipmentDate) || 'No date'}</small></button>)}</div></div>}
      {rows.length > 0 && <div className="fl-scroll fl-wide" data-no-export="true"><table className="lt-table"><thead><tr><th>PO</th><th>Colour</th>{sizes.map((z) => <th key={z} className="n">{z}</th>)}<th className="n">Total</th></tr></thead><tbody>{rows.map((r) => <tr key={`${r.po}${r.color}`}><td>{r.reference}</td><td>{r.color}</td>{sizes.map((z) => <td key={z}>{r.left[z] ? <Num aria-label={`${r.reference} ${r.color} ${z}`} step={1} max={r.left[z]} disabled={!job.mine} value={cellOf(typed, r, z)} onText={(v) => setTyped(typeCell(typed, r, z, v))} /> : null}</td>)}<td className="n">{fmtNum(sizes.reduce((a, z) => a + (r.left[z] ? Number(cellOf(typed, r, z)) || 0 : 0), 0))}</td></tr>)}</tbody></table></div>}
      {rows.length > 0 && <div className="fl-wide">{problem ? <Alert tone="danger">{problem}</Alert> : <b>{fmtNum(total)} pcs in this lot</b>}</div>}
      <Field label="Ship date"><Text type="date" required value={f.shipmentDate} onText={(shipmentDate) => setF({ ...f, shipmentDate })} /></Field><Field label="Name"><Text maxLength={60} value={f.name} onText={(name) => setF({ ...f, name })} /></Field>
      <Field label="Note" wide><Text maxLength={300} value={f.notes} onText={(notes) => setF({ ...f, notes })} /></Field>
    </SidePanel>
  );
}

function LotPanel({ lot: l, onClose, onDone }: { lot: Lot; onClose: () => void; onDone: (t: string) => void }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [why, setWhy] = useState<string | null>(null);
  const move = async (status: LotStatus) => { setBusy(true); setError(''); try { await post(`/production-lots/${l.id}/status`, { status }, 'PATCH'); onDone(`${l.code}: ${statusText(LOT, status)}`); } catch (e: any) { setError(e.message); setBusy(false); } };
  return (
    <SidePanel title={`${l.code}, job ${l.jobNo}`} onClose={onClose} tone="danger" saveLabel="Cancel lot" onSave={why === null ? undefined : async () => { await post(`/production-lots/${l.id}/status`, { status: 'CANCELLED', reason: why }, 'PATCH'); onDone(`${l.code}: Cancelled`); }}>
      <div className="fl-job fl-wide lt-wide"><span><b>{l.buyer} · {l.styleNo}</b><br />{[l.name, `${fmtNum(l.lotQty)} of ${fmtNum(l.qty)} pcs`].filter(Boolean).join(' · ')}</span><Status map={LOT} value={l.status} /></div>
      <Facts rows={[['PO', l.refs.join(', ')], ['Ship date', fmtDate(l.shipDate)], ['Merchandiser', l.merchandiser], ['Made by', [l.createdBy, fmtDate(l.createdAt)].filter(Boolean).join(', ')], ['Approved by', l.approvedBy], ['Note', l.notes]]} />
      <div className="fl-scroll fl-wide"><table className="lt-table"><thead><tr><th>Colour</th>{l.matrix.sizes.map((z) => <th key={z} className="n">{z}</th>)}<th className="n">Total</th></tr></thead><tbody>{l.matrix.colors.map((c) => <tr key={c.color}><td>{[c.colorCode, c.color].filter(Boolean).join(' ')}</td>{l.matrix.sizes.map((z) => <td key={z} className="n">{fmtNum(c.sizes[z] || 0)}</td>)}<td className="n">{fmtNum(c.totalQty)}</td></tr>)}</tbody></table></div>
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {why !== null && <Field label="Why is it cancelled?" wide><Text autoFocus required maxLength={300} value={why} onText={setWhy} /></Field>}
      <div className="fl-wide lt-buttons">
        {l.mine && NEXT[l.status].map(([s, label], i) => <Button key={s} type="button" variant={s === 'CANCELLED' ? (why === null ? 'danger' : 'secondary') : i ? 'secondary' : 'primary'} disabled={busy} onClick={() => (s === 'CANCELLED' ? setWhy(why === null ? '' : null) : move(s))}>{s === 'CANCELLED' && why !== null ? 'Back' : label}</Button>)}
        {l.status !== 'CANCELLED' && [['BULK_FABRIC_ORDER', 'Print fabric order'], ['TNA_PLAN', 'Print T&A']].map(([type, label]) => <a key={type} className="nos-btn nos-btn-secondary" target="_blank" rel="noreferrer" href={`/print/company-form/${l.styleId}/live-${type}?lot=${l.id}`}>{label}</a>)}
      </div>
    </SidePanel>
  );
}
