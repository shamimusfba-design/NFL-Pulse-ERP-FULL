'use client';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import Shell from '../Shell';
import { DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { LoadError, Status, statusText, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { useStyleFilter } from './parts';
import { KIND, newestSheet, OPEN_STAGES, SampleRow, STAGE, STATE } from './sample';
import { StylePanel } from './StylePanel';
import './sample.css';

const TONE: Record<string, string> = { blue: 'fl-blue', amber: 'fl-amber', green: 'fl-green', red: 'fl-red' };

/** The samples that Sample Planning or the sample room has to work on. The styles of Merchandising: SampleStyles.tsx. */
export default function SampleWorkspace({ title }: { title: string }) {
  return <Shell title={title}><ToastProvider><Workspace /></ToastProvider></Shell>;
}

const NONE: SampleRow[] = [];
const group = (r: SampleRow) => (r.stage === 'DESIGN' ? 'DESIGN' : r.state || ''), KEYS = ['DESIGN', 'PLANNING', 'MAKING', 'WITH_BUYER', 'REVISE'];
function Workspace() {
  const { show } = useToast();
  const { data, ready, error, load } = useLists({ rows: '/merch/samples' });
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState<SampleRow | null>(null);
  const every: SampleRow[] = data.rows || NONE, f = useStyleFilter(every), all = f.shown, today = todayDhaka();
  const isLate = (r: SampleRow) => Boolean(r.dueDate && r.dueDate < today && OPEN_STAGES.includes(r.stage) && r.state !== 'WITH_BUYER' && r.stage !== 'DECISION' && r.stage !== 'WAITING_PO');

  const base = useMemo(() => all.filter((r) => KEYS.includes(group(r))), [all]);
  const shown = picked === 'LATE' ? base.filter(isLate) : picked ? base.filter((r) => group(r) === picked) : base;
  const label = (k: string) => (k === 'LATE' ? 'Late' : (k !== 'DESIGN' ? STATE : STAGE)[k][0]);
  const tone = (k: string) => (k === 'LATE' ? 'red' : (k !== 'DESIGN' ? STATE : STAGE)[k][1] || 'blue');

  const changed = (text: string) => { show(text); load(); };

  const columns: GridColumn<SampleRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer },
    { key: 'jobNo', header: 'Job', width: 115, value: (r) => (r.jobNo ? displayJobNo(r.jobNo, r.buyer) : '') },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'styleName', header: 'Style name', width: 170, value: (r) => r.styleName || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 125, value: (r) => r.merchandiser || '' },
    { key: 'season', header: 'Season', width: 90, value: (r) => r.season || '' },
    { key: 'stage', header: 'Stage', width: 135, value: (r) => statusText(STAGE, r.stage), render: (r) => <Status map={STAGE} value={r.stage} /> },
    { key: 'state', header: 'Sample', width: 165, value: (r) => statusText(STATE, r.state), render: (r) => <Status map={STATE} value={r.state} /> },
    { key: 'make', header: 'Sample room', width: 135, value: (r) => (r.state === 'MAKING' ? newestSheet(r)?.makeStage || '' : '') },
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
      <LoadError error={error} retry={load} />
      {f.bar}
      <div className="fl-kpis sm-kpis">
        {[...KEYS, 'LATE'].map((k) => { const n = base.filter((r) => (k === 'LATE' ? isLate(r) : group(r) === k)).length; return (
          <button type="button" key={k} className={`fl-kpi ${TONE[tone(k)]}`} aria-pressed={picked === k} style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', outline: picked === k ? '2px solid var(--nos-required)' : undefined }} onClick={() => setPicked(picked === k ? '' : k)}>
            <span>{label(k)}</span><strong data-fx-count>{fmtNum(n)}</strong><small>styles</small>
          </button>); })}
      </div>
      <DataGrid storageKey="samples-room" exportName="samples-room" rows={shown} columns={columns} rowKey={(r) => r.id} frozenColumns={1} loading={!ready && !error} emptyText="No styles here" onRowClick={setOpen} />
      {open && <StylePanel key={open.id} id={open.id} row={open} onClose={() => setOpen(null)} onChanged={changed} />}
    </div>
  );
}
