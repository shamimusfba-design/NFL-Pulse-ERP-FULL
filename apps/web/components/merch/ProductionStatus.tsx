'use client';
import { useScreenState } from '../../lib/screens';
import { useRouter } from 'next/navigation';
import React, { useEffect, useMemo, useState } from 'react';
import { pictureColumn } from '../sample/ItemPicture';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { SECTIONS, StatusJob, StatusRow, statusRows, StatusView, totalOf } from '../../lib/production-status';
import { Quick } from '../../lib/quick';
import { LoadError, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { DataGrid, GridColumn, GridFold, SkeletonTable } from '../ui';
import './merch.css';

const OFF = 'nos-production-status-off';
export default function ProductionStatus() { return <Shell title="Production Status"><Page /></Shell>; }

/** Every open job from knitting to shipment; the arrow opens its POs or its colours. */
function Page() {
  const { data, ready, error, load } = useLists({ d: '/management/production-status' }), router = useRouter(), [view, setView] = useScreenState<StatusView>('ProductionStatus.Page.view', 'po'), [off, setOff] = useState<string[]>([]), today = todayDhaka();
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(OFF) || '[]'); if (Array.isArray(v)) setOff(v); } catch { /* storage is off */ } }, []);
  useEffect(() => { const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const jobs: StatusJob[] | undefined = data.d?.jobs, rows = useMemo(() => statusRows(jobs || [], view), [jobs, view]);
  /** Of AOP, print and the like only what some open job has. */
  const bands = useMemo(() => SECTIONS.flatMap((s) => s.bands.filter((b) => !s.only || (jobs || []).some((j) => !j.shipped && j.total[b.cols[0][0]] !== undefined)).map((b) => ({ ...b, section: s.key }))), [jobs]);
  const show = (key: string, all?: boolean) => setOff((o) => { const n = all ? (o.length ? [] : SECTIONS.map((s) => s.key)) : o.includes(key) ? o.filter((k) => k !== key) : [...o, key]; try { localStorage.setItem(OFF, JSON.stringify(n)); } catch { /* storage is off */ } return n; });

  const columns = useMemo((): GridColumn<StatusRow>[] => [
    { key: 'buyer', header: 'Buyer', width: 110, value: (r) => r.job.buyer }, { key: 'jobNo', header: 'Job', width: 160, value: (r) => displayJobNo(r.job.jobNo) },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.job.styleNo }, pictureColumn((r) => r.job), { key: 'merchandiser', header: 'Merchandiser', width: 130, hiddenByDefault: true, value: (r) => r.job.merchandiser || '' },
    { key: 'po', header: 'PO', width: 110, value: (r) => (view === 'po' ? r.po : r.job.pos.length || '') }, { key: 'color', header: 'Colour', width: 120, value: (r) => (view === 'colour' ? r.color : r.job.count || '') },
    { key: 'qty', header: 'Order qty', width: 96, numeric: true, value: (r) => r.qty || null, totalOf: (l) => fmtNum(totalOf(l, 'qty') || 0) }, { key: 'ccd', header: 'CCD', width: 92, value: (r) => fmtDate(r.ccd), order: (r) => r.ccd || '9' }, { key: 'work', header: 'Print / emb', width: 118, value: (r) => r.job.work },
    ...bands.filter((b) => !off.includes(b.section)).flatMap((b) => b.cols.map(([key, header]): GridColumn<StatusRow> => ({ key, header, band: b.name, width: 88, numeric: true, value: (r) => r.fig[key] ?? null, render: (r) => <Figure name={key} v={r.job.pos.length < 2 || view === 'colour' || key.startsWith('ship') ? r.fig[key] : undefined} />, totalOf: (l) => { const v = totalOf(l, key); return v === null ? '' : fmtNum(v); } }))),
  ], [view, off, bands]);
  const fold = useMemo((): GridFold<StatusRow> => ({
    name: 'jobs', arrow: 'jobNo', once: ['buyer', 'jobNo', 'styleNo', 'merchandiser', 'work', view === 'po' ? 'color' : 'po'], keyOf: (r) => r.job.id, onClick: (l) => router.push(`/jobs/${encodeURIComponent(l[0].job.jobNo)}`),
    cells: {
      [view === 'po' ? 'po' : 'color']: (l) => { const n = view === 'po' ? l[0].job.pos.length : l[0].job.count; return n ? fmtNum(n) : <span className="ot-plan">Not entered</span>; }, qty: (l) => fmtNum(l[0].job.qty), ccd: (l) => fmtDate(l[0].job.ccd),
      ...Object.fromEntries(bands.flatMap((b) => b.cols.map(([key]) => [key, (l: StatusRow[]) => <Figure name={key} v={l[0].job.total[key]} />]))),
    },
  }), [view, bands, router]);
  const quick: Quick<StatusRow>[] = [
    { key: 'late', label: 'CCD passed', tone: 'red', test: (r) => !r.job.shipped && !!r.job.ccd && r.job.ccd < today },
    { key: 'cut', label: 'Cutting balance', tone: 'amber', test: (r) => !r.job.shipped && !!r.job.total.cut && !!r.job.total.cutBal }, { key: 'sew', label: 'Sewing running', tone: 'blue', test: (r) => !r.job.shipped && !!r.job.total.sew && !!r.job.total.sewBal },
    { key: 'shipped', label: 'Shipped', tone: 'green', test: (r) => r.job.shipped },
  ];
  if (!ready || !jobs) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Tabs value={view} onChange={setView} items={[['po', 'PO wise'], ['colour', 'Colour wise']]} />
        <div className="ps-show" role="group" aria-label="Sections"><button type="button" aria-pressed={!off.length} onClick={() => show('', true)}>All</button>{SECTIONS.filter((s) => bands.some((b) => b.section === s.key)).map((s) => <button type="button" key={s.key} aria-pressed={!off.includes(s.key)} onClick={() => show(s.key)}>{s.name}</button>)}</div></Tools>
      <DataGrid key={view} storageKey={`production-status-${view}`} exportName={`production-status-${view}`} rows={rows} columns={columns} rowKey={(r) => r.key} fold={fold} frozenColumns={2} quick={quick} quickBase={(r) => !r.job.shipped} emptyText="No job here" onRowClick={(r) => router.push(`/jobs/${encodeURIComponent(r.job.jobNo)}`)} />
    </div>
  );
}
/** A balance is red until it is zero, then green. */
const Figure = ({ name, v }: { name: string; v?: number }) => (v === undefined ? null : <span className={name.endsWith('Bal') ? (v ? 'is-balance' : 'ot-done') : undefined}>{fmtNum(v)}</span>);
