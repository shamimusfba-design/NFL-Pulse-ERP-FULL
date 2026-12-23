'use client';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { api } from '../../lib/api';
import Shell from '../Shell';
import { Button, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { LoadError, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { KIND, newestSheet, OPEN_STAGES, SampleRow, STAGE, STATE } from './sample';
import { SamplePanel, StyleForm } from './SamplePanel';
import './sample.css';

type View = 'styles' | 'room';
type Tab = 'open' | 'done' | 'dropped';
const TONE: Record<string, string> = { blue: 'fl-blue', amber: 'fl-amber', green: 'fl-green', red: 'fl-red' };

/** view "styles": merchandising, every style from tech pack to PP sample. view "room": samples that Sample Planning or the sample room has to work on. */
export default function SampleWorkspace({ title, view }: { title: string; view: View }) {
  return <Shell title={title}><ToastProvider><Workspace view={view} /></ToastProvider></Shell>;
}

const group = (r: SampleRow, view: View) => (view === 'room' ? (r.stage === 'DESIGN' ? 'DESIGN' : r.state || '') : r.stage);
function Workspace({ view }: { view: View }) {
  const { show } = useToast();
  const { data, ready, error, load } = useLists({ rows: '/merch/samples', buyers: '/masters/buyers', me: '/auth/me' });
  const [tab, setTab] = useState<Tab>('open');
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState<{ row?: SampleRow; edit?: boolean } | null>(null);
  const all: SampleRow[] = data.rows || [], today = todayDhaka();
  const canAdd = (data.me?.user?.roles || []).some((r: string) => r === 'ADMIN' || r.startsWith('MERCH_'));
  const isLate = (r: SampleRow) => Boolean(r.dueDate && r.dueDate < today && OPEN_STAGES.includes(r.stage) && r.state !== 'WITH_BUYER' && r.stage !== 'DECISION' && r.stage !== 'WAITING_PO');

  const base = useMemo(() => all.filter((r) => (view === 'room' ? r.stage === 'DESIGN' || ['PLANNING', 'MAKING', 'WITH_BUYER', 'REVISE'].includes(r.state || '') : tab === 'open' ? OPEN_STAGES.includes(r.stage) : tab === 'done' ? r.stage === 'APPROVED' : r.stage === 'DROPPED')), [all, tab, view]);
  const keys = view === 'room' ? ['DESIGN', 'PLANNING', 'MAKING', 'WITH_BUYER', 'REVISE'] : OPEN_STAGES;
  const shown = picked === 'LATE' ? base.filter(isLate) : picked ? base.filter((r) => group(r, view) === picked) : base;
  const label = (k: string) => (k === 'LATE' ? 'Late' : (view === 'room' && k !== 'DESIGN' ? STATE : STAGE)[k][0]);
  const tone = (k: string) => (k === 'LATE' ? 'red' : (view === 'room' && k !== 'DESIGN' ? STATE : STAGE)[k][1] || 'blue');

  const done = (text: string, row: SampleRow) => { show(text); setOpen({ row }); load(); };
  const reload = async () => { const row = await api(`/merch/samples/${open!.row!.id}`); setOpen((o) => (o ? { ...o, row } : o)); load(); return row; };

  const columns: GridColumn<SampleRow>[] = [
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer },
    { key: 'styleName', header: 'Style name', width: 170, value: (r) => r.styleName || '' },
    { key: 'season', header: 'Season', width: 90, value: (r) => r.season || '' },
    { key: 'jobNo', header: 'Job', width: 115, value: (r) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '') },
    { key: 'stage', header: 'Stage', width: 135, value: (r) => statusText(STAGE, r.stage), render: (r) => <Status map={STAGE} value={r.stage} /> },
    { key: 'state', header: 'Sample', width: 165, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> },
    { key: 'round', header: 'Round', width: 75, numeric: true, value: (r) => newestSheet(r)?.round || '' },
    { key: 'pcs', header: 'Sample qty', width: 100, numeric: true, unit: 'pcs', value: (r) => newestSheet(r)?.qty || '' },
    { key: 'next', header: 'Next', width: 235, value: (r) => r.next },
    { key: 'due', header: 'Due', width: 90, value: (r) => fmtDate(r.dueDate), render: (r) => <span style={isLate(r) ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.dueDate)}</span> },
    { key: 'techPack', header: 'Tech pack', width: 95, value: (r) => fmtDate(r.techPackDate) },
    { key: 'order', header: 'Order qty', width: 105, numeric: true, unit: 'pcs', value: (r) => r.orderQty ?? r.decisionQty ?? '' },
    { key: 'sent', header: 'Last sent', width: 150, value: (r) => { const s = [...r.sheets].reverse().find((x) => x.sentAt); return s ? `${KIND[s.kind] || s.kind} ${fmtDate(s.sentAt)}` : ''; } },
  ];
  return (
    <div className="fl-page">
      <Tools>
        {view === 'styles' && canAdd && <Button variant="primary" onClick={() => setOpen({ edit: true })}>+ Tech pack</Button>}
        <span className="spacer" />
        {view === 'styles' && <Tabs value={tab} onChange={(t) => { setTab(t); setPicked(''); }} items={[['open', 'Running'], ['done', 'PP approved'], ['dropped', 'Dropped']]} />}
      </Tools>
      <LoadError error={error} retry={load} />
      {(view === 'room' || tab === 'open') && <div className="fl-kpis sm-kpis">
        {[...keys, 'LATE'].map((k) => { const n = base.filter((r) => (k === 'LATE' ? isLate(r) : group(r, view) === k)).length; return (
          <button type="button" key={k} className={`fl-kpi ${TONE[tone(k)]}`} aria-pressed={picked === k} style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', outline: picked === k ? '2px solid var(--nos-required)' : undefined }} onClick={() => setPicked(picked === k ? '' : k)}>
            <span>{label(k)}</span><strong data-fx-count>{fmtNum(n)}</strong><small>styles</small>
          </button>); })}
      </div>}
      <DataGrid storageKey={`samples-${view}`} exportName={`samples-${view}`} rows={shown} columns={columns} rowKey={(r) => r.id} frozenColumns={1} loading={!ready && !error} emptyText="No styles here" onRowClick={(row) => setOpen({ row })} />
      {open?.edit && <StyleForm row={open.row} buyers={data.buyers || []} onClose={() => setOpen(open.row ? { row: open.row } : null)} onDone={done} />}
      {open?.row && !open.edit && <SamplePanel key={`${open.row.id}|${open.row.stage}|${open.row.state}|${open.row.sheets.length}`} row={open.row} onClose={() => setOpen(null)} onDone={done} onReload={reload} onEdit={() => setOpen({ row: open.row, edit: true })} />}
    </div>
  );
}
