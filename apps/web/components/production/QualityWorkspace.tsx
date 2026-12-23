'use client';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { FX_BAR, FX_SERIES, FxResponsiveContainer as ResponsiveContainer } from '../fx';
import Shell from '../Shell';
import { Alert, Badge, Button, Card, DataGrid, GridColumn, ToastProvider, useToast } from '../ui';
import type { LineOption } from './EntryPanel';
import { StyleHit, todayDhaka } from './floor';
import { StylePicker } from './StylePicker';
import './production.css';

type CheckType = 'END_LINE' | 'IN_LINE' | 'AUDIT';
const TYPE: Record<CheckType, string> = { END_LINE: 'End line', IN_LINE: 'In line', AUDIT: 'Final audit' };
type Check = {
  id: string; date: string; checkType: CheckType; jobNo: string; buyer: string; styleNo: string; color: string | null; lineName: string | null; checkedQty: number; defectiveQty: number; totalDefects: number;
  defects: { name: string; qty: number }[]; result: 'PASS' | 'FAIL' | null; remarks: string | null; voidedAt: string | null; voidReason: string | null; createdByName: string | null;
};
const DEFECTS = ['Broken stitch', 'Skip stitch', 'Open seam', 'Uneven stitch', 'Puckering', 'Raw edge', 'Oil spot', 'Dirty spot', 'Hole', 'Shade variation', 'Measurement out', 'Label mistake', 'Print defect', 'Embroidery defect', 'Loose thread', 'Down stitch'];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const show = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
const int = (v: string) => Math.max(0, Math.round(Number(v) || 0));

export default function QualityWorkspace() {
  return <Shell title="Garments Quality"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const [data, setData] = useState<{ dhu: number | null; oql: number | null; rows: Check[] } | null>(null);
  const [from, setFrom] = useState(todayDhaka(-13));
  const [to, setTo] = useState(todayDhaka());
  const [lines, setLines] = useState<LineOption[]>([]);
  const [panel, setPanel] = useState<CheckType | null>(null);
  const [opened, setOpened] = useState<Check | null>(null);
  const [error, setError] = useState('');

  const asked = useRef(0);
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older date range is dropped
    try {
      const d = await api(`/production/quality?from=${from}&to=${to}`);
      if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected');
      if (n !== asked.current) return;
      setData(d); setError('');
    } catch (e: any) { if (n === asked.current) setError(e.message); }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api('/masters/lines').then((r) => Array.isArray(r) && setLines(r.filter((l: any) => l.floor?.section?.code !== 'SEW-TNA').map((l: any) => ({ id: l.id, label: `${l.floor.section.factory.code} · ${l.name}` })))).catch(() => {}); }, []);

  const live = useMemo(() => (data?.rows || []).filter((r) => !r.voidedAt), [data]);
  const line = live.filter((r) => r.checkType !== 'AUDIT'), audits = live.filter((r) => r.checkType === 'AUDIT');
  const sum = (rows: Check[], k: 'checkedQty' | 'defectiveQty' | 'totalDefects') => rows.reduce((s, r) => s + r[k], 0);
  const trend = useMemo(() => [...new Set(line.map((r) => r.date))].sort().map((d) => { const day = line.filter((r) => r.date === d); return { date: d, dhu: pct(sum(day, 'totalDefects'), sum(day, 'checkedQty')) }; }), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = useMemo(() => { const m = new Map<string, number>(); for (const r of live) for (const d of r.defects) m.set(d.name, (m.get(d.name) || 0) + d.qty); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, qty]) => ({ name, qty })); }, [live]);

  const columns: GridColumn<Check>[] = [
    { key: 'date', header: 'Date', width: 90, value: (r) => fmtDate(r.date) },
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo },
    { key: 'buyer', header: 'Buyer', width: 130, value: (r) => r.buyer },
    { key: 'checkType', header: 'Check', width: 110, value: (r) => TYPE[r.checkType] },
    { key: 'lineName', header: 'Line', width: 80, value: (r) => r.lineName || '' },
    { key: 'checkedQty', header: 'Checked', width: 100, numeric: true, value: (r) => r.checkedQty },
    { key: 'defectiveQty', header: 'Defective', width: 105, numeric: true, value: (r) => r.defectiveQty },
    { key: 'totalDefects', header: 'Defects', width: 100, numeric: true, value: (r) => r.totalDefects },
    { key: 'dhu', header: 'DHU', width: 80, align: 'right', value: (r) => (r.checkType === 'AUDIT' ? '' : show(pct(r.totalDefects, r.checkedQty))) },
    { key: 'oql', header: 'OQL', width: 80, align: 'right', value: (r) => (r.checkType === 'AUDIT' ? show(pct(r.defectiveQty, r.checkedQty)) : '') },
    { key: 'top', header: 'Main defect', width: 160, value: (r) => [...r.defects].sort((a, b) => b.qty - a.qty)[0]?.name || '' },
    { key: 'result', header: 'Result', width: 100, value: (r) => (r.voidedAt ? 'Cancelled' : r.result === 'PASS' ? 'Pass' : r.result === 'FAIL' ? 'Fail' : ''), render: (r) => (r.voidedAt ? <Badge>Cancelled</Badge> : r.result ? <Badge tone={r.result === 'PASS' ? 'done' : 'balance'}>{r.result === 'PASS' ? 'Pass' : 'Fail'}</Badge> : '') },
    { key: 'createdByName', header: 'Entered by', width: 130, value: (r) => r.createdByName || '' },
  ];
  const axis = { fontSize: 11, fill: 'var(--nos-ink-3)' };

  return (
    <div className="fl-page">
      <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>
        {(Object.keys(TYPE) as CheckType[]).map((t, i) => <Button key={t} variant={i ? 'secondary' : 'primary'} onClick={() => setPanel(t)}>+ {TYPE[t]}</Button>)}
        <span className="spacer" />
        <input className="fl-input" type="date" aria-label="From" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <input className="fl-input" type="date" aria-label="To" value={to} min={from} max={todayDhaka()} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>
      {error && <Alert tone="danger" action={<Button size="sm" onClick={load}>Retry</Button>}>{error}</Alert>}
      <div className="fl-kpis">
        <div className="fl-kpi fl-amber"><span>DHU</span><strong data-fx-count>{show(data?.dhu)}</strong></div>
        <div className="fl-kpi fl-red"><span>OQL</span><strong data-fx-count>{show(data?.oql)}</strong></div>
        <div className="fl-kpi fl-blue"><span>Checked</span><strong data-fx-count>{fmtNum(sum(line, 'checkedQty'))}</strong><small>pcs</small></div>
        <div className="fl-kpi fl-red"><span>Defective</span><strong data-fx-count>{fmtNum(sum(line, 'defectiveQty'))}</strong><small>pcs</small></div>
        <div className="fl-kpi fl-green"><span>Audits passed</span><strong data-fx-count>{audits.filter((r) => r.result === 'PASS').length}</strong><small>of {audits.length}</small></div>
      </div>
      {live.length > 0 && (
        <div className="fl-charts">
          <Card title="DHU by day (%)">
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={trend} margin={{ top: 8, right: 12, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--nos-line)" />
                <XAxis dataKey="date" tickFormatter={(d) => fmtDate(d).slice(0, 5)} tick={axis} tickLine={false} axisLine={false} />
                <YAxis tick={axis} tickLine={false} axisLine={false} />
                <Tooltip labelFormatter={(d) => fmtDate(String(d))} formatter={(v) => `${v}%`} />
                <Line {...FX_SERIES} dataKey="dhu" name="DHU" stroke="#d97706" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </Card>
          <Card title="Top defects">
            <ResponsiveContainer width="100%" height={210}>
              <BarChart data={top} layout="vertical" margin={{ top: 0, right: 40, left: 12, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="name" width={112} tick={{ fontSize: 11, fill: 'var(--nos-ink-2)' }} tickLine={false} axisLine={false} />
                <Tooltip />
                <Bar {...FX_BAR} dataKey="qty" name="Defects" fill="#dc2626" maxBarSize={16} label={{ position: 'right', fontSize: 11, fill: 'var(--nos-ink-2)' }} />
              </BarChart>
            </ResponsiveContainer>
          </Card>
        </div>
      )}
      <DataGrid storageKey="garment-quality" exportName="garment-quality" rows={data?.rows || []} columns={columns} rowKey={(r) => r.id} loading={!data && !error} emptyText="No quality checks in this period" onRowClick={(r) => !r.voidedAt && setOpened(r)} />
      {panel && <CheckPanel type={panel} lines={lines} onClose={() => setPanel(null)} onSaved={() => { toast('Quality check saved'); load(); }} />}
      {opened && <VoidPanel row={opened} onClose={() => setOpened(null)} onSaved={() => { toast('Quality check cancelled'); load(); }} />}
    </div>
  );
}

function CheckPanel({ type, lines, onClose, onSaved }: { type: CheckType; lines: LineOption[]; onClose: () => void; onSaved: () => void }) {
  const [style, setStyle] = useState<StyleHit | null>(null);
  const [f, setF] = useState({ date: todayDhaka(), lineId: '', color: '', checkedQty: '', defectiveQty: '', result: '', remarks: '' });
  const [defects, setDefects] = useState<{ name: string; qty: string }[]>([{ name: '', qty: '' }]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const found = defects.filter((d) => d.name.trim() && int(d.qty) > 0);
  const total = found.reduce((s, d) => s + int(d.qty), 0);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!style) return setError('Select the job');
    setBusy(true); setError('');
    try {
      await api('/production/quality', { method: 'POST', body: JSON.stringify({
        date: f.date, checkType: type, styleId: style.styleId, color: f.color || undefined, lineId: f.lineId || undefined, checkedQty: int(f.checkedQty), defectiveQty: int(f.defectiveQty),
        defects: found.map((d) => ({ name: d.name.trim(), qty: int(d.qty) })), result: f.result || undefined, remarks: f.remarks || undefined,
      }) });
      onSaved();
      setF((x) => ({ ...x, checkedQty: '', defectiveQty: '', result: '', remarks: '' })); setDefects([{ name: '', qty: '' }]);
    } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }
  const edit = (i: number, patch: Partial<{ name: string; qty: string }>) => setDefects((xs) => { const next = xs.map((x, j) => (j === i ? { ...x, ...patch } : x)); return next[next.length - 1].name ? [...next, { name: '', qty: '' }] : next; });

  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="fl-panel" onSubmit={save} role="dialog" aria-modal="true" aria-label={TYPE[type]}>
        <header><h2>{TYPE[type]}</h2><Button type="button" variant="quiet" size="sm" aria-label="Close" onClick={onClose}>✕</Button></header>
        <div className="body">
          <StylePicker value={style} onChange={setStyle} />
          {style && <>
            <label className="fl-f">Date<input className="fl-input" type="date" max={todayDhaka()} required value={f.date} onChange={set('date')} /></label>
            {type === 'AUDIT'
              ? <label className="fl-f">Result<select className="fl-input" required value={f.result} onChange={set('result')}><option value="">Select</option><option value="PASS">Pass</option><option value="FAIL">Fail</option></select></label>
              : <label className="fl-f">Line<select className="fl-input" required value={f.lineId} onChange={set('lineId')}><option value="">Select</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>}
            {style.colors.length > 0 && <label className="fl-f fl-wide">Colour<select className="fl-input" value={f.color} onChange={set('color')}><option value="">All</option>{style.colors.map((c) => <option key={c.color}>{c.color}</option>)}</select></label>}
            <label className="fl-f">{type === 'AUDIT' ? 'Audited' : 'Checked'} (pcs)<input className="fl-input fl-num" type="number" min={1} required inputMode="numeric" value={f.checkedQty} onWheel={(e) => e.currentTarget.blur()} onChange={set('checkedQty')} /></label>
            <label className="fl-f">Defective (pcs)<input className="fl-input fl-num" type="number" min={0} required inputMode="numeric" value={f.defectiveQty} onWheel={(e) => e.currentTarget.blur()} onChange={set('defectiveQty')} /></label>
            <div className="fl-f fl-wide">Defects
              <datalist id="fl-defects">{DEFECTS.map((d) => <option key={d} value={d} />)}</datalist>
              {defects.map((d, i) => (
                <span key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 6 }}>
                  <input className="fl-input" list="fl-defects" aria-label="Defect" placeholder="Defect" value={d.name} onChange={(e) => edit(i, { name: e.target.value })} />
                  <input className="fl-input fl-num" type="number" min={0} inputMode="numeric" aria-label="Defect quantity" value={d.qty} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => edit(i, { qty: e.target.value })} />
                </span>
              ))}
            </div>
            <div className="fl-job fl-wide">{type === 'AUDIT' ? <><span>OQL</span><b>{show(pct(int(f.defectiveQty), int(f.checkedQty)))}</b></> : <><span>DHU</span><b>{show(pct(total, int(f.checkedQty)))}</b></>}</div>
            <label className="fl-f fl-wide">Remarks<input className="fl-input" value={f.remarks} onChange={set('remarks')} maxLength={300} /></label>
          </>}
          {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
        </div>
        <footer><Button type="button" onClick={onClose}>Close</Button><Button type="submit" variant="primary" disabled={busy || !style}>{busy ? 'Saving…' : 'Save'}</Button></footer>
      </form>
    </div>
  );
}

function VoidPanel({ row, onClose, onSaved }: { row: Check; onClose: () => void; onSaved: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    try { await api(`/production/quality/${row.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }); onSaved(); onClose(); } catch (err: any) { setError(err.message); }
  }
  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="fl-panel" onSubmit={submit} role="dialog" aria-modal="true" aria-label="Quality check">
        <header><h2>{TYPE[row.checkType]}</h2><Button type="button" variant="quiet" size="sm" aria-label="Close" onClick={onClose}>✕</Button></header>
        <div className="body">
          <div className="fl-job fl-wide"><span><b>{displayJobNo(row.jobNo, row.buyer)}</b> · {row.styleNo}{row.lineName ? ` · Line ${row.lineName}` : ''}<br />{fmtDate(row.date)} · {fmtNum(row.checkedQty)} checked · {fmtNum(row.defectiveQty)} defective</span></div>
          {row.defects.map((d) => <div key={d.name} className="fl-job fl-wide"><span>{d.name}</span><b>{fmtNum(d.qty)}</b></div>)}
          {row.remarks && <div className="fl-wide">{row.remarks}</div>}
          <label className="fl-f fl-wide">Reason for cancelling<input className="fl-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></label>
          {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
        </div>
        <footer><Button type="button" onClick={onClose}>Close</Button><Button type="submit" variant="danger" disabled={!reason.trim()}>Cancel check</Button></footer>
      </form>
    </div>
  );
}
