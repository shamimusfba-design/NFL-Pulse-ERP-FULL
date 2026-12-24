'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { FX_BAR, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import Shell from '../Shell';
import { Alert, Badge, Button, Card, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import { EntryPanel, LineOption } from './EntryPanel';
import { BALANCE, DeskId, DESKS, Desk, EntryRow, Overview, PROCESS, Process, StyleHit, SummaryRow, todayDhaka } from './floor';
import { ImportPanel } from './ImportPanel';
import './production.css';

const TONE = { blue: 'var(--nos-required)', green: 'var(--nos-done)', amber: 'var(--nos-mid)', red: 'var(--nos-balance)' };

export default function FloorWorkspace({ desk }: { desk: DeskId }) {
  return <Shell title={DESKS[desk].title}><ToastProvider><Workspace id={desk} desk={DESKS[desk]} /></ToastProvider></Shell>;
}

function Workspace({ id, desk }: { id: DeskId; desk: Desk }) {
  const { show: toast } = useToast();
  const [summary, setSummary] = useState<SummaryRow[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [entries, setEntries] = useState<EntryRow[]>([]);
  const [lines, setLines] = useState<LineOption[]>([]);
  const [date, setDate] = useState(todayDhaka());
  const [from, setFrom] = useState(todayDhaka(-30));
  const [view, setView] = useState<'BALANCE' | 'ENTRIES'>('BALANCE');
  const [entry, setEntry] = useState<{ process: Process; style?: StyleHit | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [reversing, setReversing] = useState<EntryRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older date is dropped
    try {
      const [s, o, e] = await Promise.all([api('/production/summary'), api(`/production/overview?date=${date}`), api(`/production/entries?process=${desk.columns.concat(desk.entry).join(',')}&from=${from}`)]);
      if (!Array.isArray(s) || !Array.isArray(e) || !o?.trend) throw new Error('The ERP server is not connected');
      if (n !== asked.current) return;
      setSummary(s); setOverview(o); setEntries(e); setError('');
    } catch (err: any) { if (n === asked.current) setError(err.message); } finally { setLoading(false); }
  }, [date, from, desk]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!desk.entry.some((p) => PROCESS[p].line)) return;
    api('/masters/lines').then((rows) => {
      if (Array.isArray(rows)) setLines(rows.filter((l: any) => l.floor?.section?.code !== 'SEW-TNA').map((l: any) => ({ id: l.id, label: `${l.floor.section.factory.code} · ${l.name}` })));
    }).catch(() => {});
  }, [desk]);

  const saved = useCallback((text: string) => { toast(text); load(); }, [toast, load]);
  const closeEntry = useCallback(() => setEntry(null), []);
  const rows = useMemo(() => summary.filter((r) => desk.columns.some((p) => r[p]) || desk.balances.some((b) => r[b] > 0)), [summary, desk]);
  const day = overview?.trend[overview.trend.length - 1];

  const balanceColumns = useMemo<GridColumn<SummaryRow>[]>(() => [
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer },
    { key: 'color', header: 'Colour', width: 130, value: (r) => r.color },
    { key: 'ccd', header: 'CCD', width: 95, value: (r) => fmtDate(r.ccd) },
    { key: 'orderQty', header: 'Order', width: 95, numeric: true, total: true, value: (r) => r.orderQty },
    ...desk.columns.flatMap((p) => [
      { key: p, header: PROCESS[p].label, width: 125, numeric: true, total: true, value: (r: SummaryRow) => r[p] },
      ...(PROCESS[p].reject ? [{ key: `${p}_REJECT`, header: `${PROCESS[p].label} reject`, width: 130, numeric: true, total: true, value: (r: SummaryRow) => r[`${p}_REJECT`], render: (r: SummaryRow) => <span style={r[`${p}_REJECT`] ? { color: TONE.red } : undefined}>{fmtNum(r[`${p}_REJECT`])}</span> }] : []),
    ]),
    ...desk.balances.map((b) => ({ key: b, header: BALANCE[b].label, width: 130, numeric: true, total: true, value: (r: SummaryRow) => r[b], render: (r: SummaryRow) => <b style={r[b] ? { color: TONE[BALANCE[b].tone] } : { opacity: 0.5 }}>{fmtNum(r[b])}</b> })),
    ...(id === 'shipment' ? [{ key: 'shipBalance', header: 'Balance to ship', width: 130, numeric: true, total: true, value: (r: SummaryRow) => (r.orderQty === null ? null : r.orderQty - r.SHIP), render: (r: SummaryRow) => (r.orderQty === null ? '—' : <b style={{ color: r.orderQty > r.SHIP ? TONE.red : TONE.green }}>{fmtNum(r.orderQty - r.SHIP)}</b>) }] : []),
    { key: 'lastEntry', header: 'Last entry', width: 100, value: (r) => fmtDate(r.lastEntry) },
  ], [desk, id]);

  const entryColumns = useMemo<GridColumn<EntryRow>[]>(() => [
    { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) },
    { key: 'process', header: 'Process', width: 140, value: (r) => PROCESS[r.process]?.label },
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'color', header: 'Colour', width: 120, value: (r) => r.color },
    { key: 'qty', header: 'Qty', width: 90, numeric: true, total: true, value: (r) => r.qty },
    { key: 'rejectQty', header: 'Reject', width: 90, numeric: true, total: true, value: (r) => r.rejectQty },
    { key: 'lineName', header: 'Line', width: 80, value: (r) => r.lineName || '' },
    { key: 'hour', header: 'Hour', width: 75, value: (r) => r.hour ?? '' },
    { key: 'party', header: 'Supplier', width: 130, value: (r) => r.party || '' },
    { key: 'challanNo', header: 'Challan', width: 110, value: (r) => r.challanNo || '' },
    { key: 'remarks', header: 'Remarks', width: 160, value: (r) => r.remarks || '' },
    { key: 'createdByName', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
    { key: 'state', header: 'Status', width: 110, value: (r) => (r.reversalOfId ? 'Correction' : r.reversed ? 'Reversed' : 'Saved'), render: (r) => (r.reversalOfId ? <Badge tone="mid">Correction</Badge> : r.reversed ? <Badge tone="quiet">Reversed</Badge> : <Badge tone="done">Saved</Badge>) },
  ], []);

  return (
    <div className="fl-page">
      <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>
        {desk.entry.map((p, i) => <Button key={p} variant={i === 0 ? 'primary' : 'secondary'} onClick={() => setEntry({ process: p })}>+ {PROCESS[p].label}</Button>)}
        <Button onClick={() => setImporting(true)}>Import Excel</Button>
        <span className="spacer" />
        <input className="fl-input" type="date" aria-label="Day" value={date} max={todayDhaka()} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </div>
      {error && <Alert tone="danger" action={<Button size="sm" onClick={load}>Retry</Button>}>{error}</Alert>}

      <div className="fl-kpis">
        {desk.columns.map((p) => <div key={p} className={`fl-kpi ${PROCESS[p].color === '#16a34a' ? 'fl-green' : PROCESS[p].color === '#d97706' ? 'fl-amber' : 'fl-blue'}`}><span>{PROCESS[p].label}</span><strong data-fx-count>{day ? fmtNum(day[p]) : '—'}</strong><small>pcs</small></div>)}
        {desk.balances.map((b) => <div key={b} className={`fl-kpi fl-${BALANCE[b].tone}`}><span>{BALANCE[b].label}</span><strong data-fx-count>{overview ? fmtNum(rows.reduce((s, r) => s + r[b], 0)) : '—'}</strong><small>pcs · {rows.filter((r) => r[b] > 0).length} rows</small></div>)}
      </div>

      {rows.length > 0 && overview && (
        <div className="fl-charts">
          <Card title="Last 14 days (pcs)">
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={overview.trend} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--nos-line)" />
                <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d).slice(0, 5)} tick={{ fontSize: 11, fill: 'var(--nos-ink-3)' }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--nos-ink-3)' }} tickFormatter={(v) => fmtNum(Number(v))} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => fmtNum(Number(v))} />
                <Legend iconSize={9} wrapperStyle={{ fontSize: 12 }} />
                {desk.entry.slice(0, 2).map((p, i) => <Bar {...FX_BAR} key={p} dataKey={p} name={PROCESS[p].label} fill={PROCESS[p].color === PROCESS[desk.entry[1 - i]]?.color ? ['#2563eb', '#16a34a'][i] : PROCESS[p].color} maxBarSize={22} />)}
              </BarChart>
            </ResponsiveContainer>
          </Card>
          {desk.hourly ? <Hourly overview={overview} /> : <StageBalance rows={summary} own={desk.balances} />}
        </div>
      )}

      <div>
        {view === 'BALANCE'
          ? <DataGrid storageKey={`floor-${id}-balance`} exportName={`${id}-balance`} rows={rows} columns={balanceColumns} rowKey={(r) => r.id} frozenColumns={2} loading={loading} emptyText="No production entered yet"
              toolbarLeft={<ViewSwitch view={view} onChange={setView} />}
              onRowClick={async (r) => {
                const hits = await api(`/production/styles?q=${encodeURIComponent(r.jobNo)}&process=${desk.entry[0]}`).catch(() => []);
                setEntry({ process: desk.entry[0], style: Array.isArray(hits) ? hits.find((h: StyleHit) => h.styleId === r.styleId) : null });
              }} />
          : <DataGrid storageKey={`floor-${id}-entries`} exportName={`${id}-entries`} rows={entries} columns={entryColumns} rowKey={(r) => r.id} loading={loading} emptyText="No entries in this period"
              toolbarLeft={<><ViewSwitch view={view} onChange={setView} /><span className="fl-bar"><input className="fl-input" type="date" aria-label="From" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></span></>}
              onRowClick={(r) => !r.reversalOfId && !r.reversed && desk.entry.includes(r.process) && setReversing(r)} />}
      </div>

      {entry && <EntryPanel key={entry.process} process={entry.process} initial={entry.style} lines={lines} onClose={closeEntry} onSaved={saved} />}
      {importing && <ImportPanel processes={desk.entry} onClose={() => setImporting(false)} onSaved={saved} />}
      {reversing && <ReversePanel row={reversing} onClose={() => setReversing(null)} onSaved={saved} />}
    </div>
  );
}

function ViewSwitch({ view, onChange }: { view: string; onChange: (v: 'BALANCE' | 'ENTRIES') => void }) {
  return <span className="fl-seg"><button type="button" aria-pressed={view === 'BALANCE'} onClick={() => onChange('BALANCE')}>Balance</button><button type="button" aria-pressed={view === 'ENTRIES'} onClick={() => onChange('ENTRIES')}>Entries</button></span>;
}

/** Where the pieces are now, step by step. */
function StageBalance({ rows, own }: { rows: SummaryRow[]; own: string[] }) {
  const data = (['inCutting', 'atPrint', 'atEmb', 'sewingWip', 'finishingWip', 'packingWip', 'packedStock'] as const).map((k) => ({ key: k, name: BALANCE[k].label, qty: rows.reduce((s, r) => s + Math.max(0, r[k]), 0) }));
  return (
    <Card title="Where the pieces are (pcs)">
      <ResponsiveContainer width="100%" height={210}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 46, left: 12, bottom: 0 }}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" width={96} tick={{ fontSize: 11, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} />
          <Tooltip formatter={(v) => `${fmtNum(Number(v))} pcs`} />
          <Bar {...FX_BAR} dataKey="qty" name="Pieces" maxBarSize={16} label={{ position: 'right', fontSize: 11, fill: 'var(--nos-ink-2)', formatter: (v: any) => fmtNum(Number(v)) }}>
            {data.map((d) => <Cell key={d.key} fill={own.includes(d.key) || (d.key === 'inCutting' && own.includes('readyForInput')) ? '#2563eb' : '#94a3b8'} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}

/** Output of every line by hour against the sewing plan's day target. */
function Hourly({ overview }: { overview: Overview }) {
  const hours = [...new Set(overview.lines.flatMap((l) => Object.keys(l.hours).map(Number)))].sort((a, b) => a - b);
  const made = overview.lines.filter((l) => l.output > 0);
  return (
    <Card title={`Hourly output, ${fmtDate(overview.date)}`}>
      {!made.length ? <div className="nos-empty">No output on this day</div> : (
        <div className="fl-scroll" style={{ maxHeight: 210, overflowY: 'auto' }}>
          <table className="fl-hours">
            <thead><tr><th>Line</th>{hours.map((h) => <th key={h}>{h}</th>)}<th>Total</th><th>Target</th><th>%</th></tr></thead>
            <tbody>{made.map((l) => {
              const pct = l.target ? Math.round((l.output / l.target) * 100) : null;
              return <tr key={l.lineId}><td>{l.line}</td>{hours.map((h) => <td key={h}>{l.hours[h] ? fmtNum(l.hours[h]) : '—'}</td>)}<td><b>{fmtNum(l.output)}</b></td><td>{l.target ? fmtNum(l.target) : '—'}</td><td className={pct === null ? '' : pct >= 100 ? 'g' : pct >= 80 ? 'a' : 'r'}>{pct === null ? '—' : `${pct}%`}</td></tr>;
            })}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export function ReversePanel({ row, onClose, onSaved }: { row: EntryRow; onClose: () => void; onSaved: (t: string) => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError('');
    try { await api(`/production/entries/${row.id}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) }); onSaved('Entry reversed'); onClose(); } catch (err: any) { setError(err.message); setBusy(false); }
  }
  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="fl-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Correct entry">
        <header><h2>{PROCESS[row.process].label}</h2><Button type="button" variant="quiet" size="sm" aria-label="Close" onClick={onClose}>✕</Button></header>
        <div className="body">
          <div className="fl-job fl-wide"><span><b>{displayJobNo(row.jobNo, row.buyer)}</b> · {row.styleNo} · {row.color}<br />{fmtDate(row.date)}{row.lineName ? ` · Line ${row.lineName}` : ''}{row.challanNo ? ` · ${row.challanNo}` : ''}</span><b>{fmtNum(row.qty)} pcs</b></div>
          <label className="fl-f fl-wide">Reason for reversing<input className="fl-input" autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></label>
          {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
        </div>
        <footer><Button type="button" onClick={onClose}>Close</Button><Button type="submit" variant="danger" disabled={busy || !reason.trim()}>Reverse entry</Button></footer>
      </form>
    </div>
  );
}
