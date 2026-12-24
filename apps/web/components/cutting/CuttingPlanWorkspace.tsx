'use client';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import './cutting.css';

type Kind = 'CUT' | 'RELAX';
type Line = { id: string; kind: Kind; date: string; table: string; styleId: string; jobNo: string; buyer: string; styleNo: string; color: string; qty: number; fabricIn: boolean; cut: number; sewingStart: string | null };
type Job = {
  id: string; styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; print: boolean; emb: boolean; ccd: string | null; floor: string | null; line: string | null; sewingStart: string | null;
  ppMeeting: 'HELD' | 'DUE' | 'NOT_RECORDED'; fabricPct: number | null; layPlan: string | null; color: string; orderQty: number; cut: number; planned: number; relaxed: number; balance: number;
};
type Plan = { today: string; from: string; to: string; tables: { code: string; floor: string }[]; lines: Line[]; jobs: Job[]; can: boolean };
type Slot = { styleId: string; color: string; date: string; table: string; qty: number; jobNo: string; buyer: string; styleNo: string; sewingStart: string | null };
const colour = (c: string) => (c === 'ALL' ? 'All colours' : c);
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const pe = (j: { print: boolean; emb: boolean }) => (j.print && j.emb ? 'Print + emb' : j.print ? 'Print' : j.emb ? 'Embroidery' : 'Solid');

export default function CuttingPlanWorkspace() {
  return <Shell title="Cutting Plan"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const [from, setFrom] = useState(todayDhaka());
  const [kind, setKind] = useState<Kind>('CUT');
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ job?: Job; line?: Line; table?: string; date?: string } | null>(null);
  const [auto, setAuto] = useState(false);
  const load = useCallback(async () => {
    try { const p = await api(`/production/cutting/plan?from=${from}`); if (!Array.isArray(p?.tables)) throw new Error('The ERP server is not connected'); setPlan(p); setError(''); } catch (e: any) { setError(e.message); }
  }, [from]);
  useEffect(() => { load(); }, [load]);
  const columns = useMemo<GridColumn<Job>[]>(() => [
    { key: 'jobNo', header: 'Job', width: 110, value: (r) => displayJobNo(r.jobNo, r.buyer) }, { key: 'color', header: 'Colour', width: 140, value: (r) => colour(r.color) },
    { key: 'styleNo', header: 'Style', width: 130, value: (r) => r.styleNo }, { key: 'buyer', header: 'Buyer', width: 120, value: (r) => r.buyer }, { key: 'floor', header: 'Floor', width: 110, value: (r) => r.floor || '' },
    { key: 'orderQty', header: 'Order', width: 95, numeric: true, total: true, value: (r) => r.orderQty }, { key: 'cut', header: 'Cut', width: 90, numeric: true, total: true, value: (r) => r.cut },
    { key: 'balance', header: 'Balance', width: 100, numeric: true, total: true, value: (r) => r.balance, render: (r) => <b style={{ color: 'var(--nos-balance)' }}>{fmtNum(r.balance)}</b> },
    { key: 'planned', header: 'Planned', width: 95, numeric: true, total: true, value: (r) => r.planned },
    { key: 'fabricPct', header: 'Fabric', width: 95, numeric: true, unit: '%', value: (r) => r.fabricPct, render: (r) => (r.fabricPct === null ? '—' : <span style={{ color: r.fabricPct >= 95 ? 'var(--nos-done)' : r.fabricPct ? 'var(--nos-mid)' : 'var(--nos-balance)', fontWeight: 600 }}>{r.fabricPct}%</span>) },
    { key: 'pe', header: 'Print / emb', width: 115, value: pe },
    { key: 'ppMeeting', header: 'PP meeting', width: 125, value: (r) => ({ HELD: 'Held', DUE: 'Not held', NOT_RECORDED: 'Not recorded' })[r.ppMeeting], render: (r) => <Badge tone={r.ppMeeting === 'HELD' ? 'done' : r.ppMeeting === 'DUE' ? 'balance' : 'quiet'}>{{ HELD: 'Held', DUE: 'Not held', NOT_RECORDED: 'Not recorded' }[r.ppMeeting]}</Badge> },
    { key: 'layPlan', header: 'Lay plan', width: 105, value: (r) => (r.layPlan === 'APPROVED' ? 'Approved' : r.layPlan ? 'Draft' : ''), render: (r) => <Link href={`/modules/cutting/lay?style=${r.styleId}`} onClick={(e) => e.stopPropagation()}>{r.layPlan === 'APPROVED' ? 'Approved' : r.layPlan ? 'Draft' : 'Open'}</Link> },
    { key: 'sewingStart', header: 'Sewing start', width: 115, value: (r) => fmtDate(r.sewingStart) }, { key: 'ccd', header: 'CCD', width: 95, value: (r) => fmtDate(r.ccd) },
  ], []);
  if (!plan) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const today = plan.lines.filter((l) => l.kind === 'CUT' && l.date === plan.today), target = today.reduce((a, l) => a + l.qty, 0), done = today.reduce((a, l) => a + Math.min(l.cut, l.qty), 0);
  const relax = plan.lines.filter((l) => l.kind === 'RELAX');
  const saved = (t: string) => { toast(t); setOpen(null); setAuto(false); load(); };
  const move = async (id: string, table: string, date: string) => { try { await post(`/production/cutting/plan/${id}`, { table, date }, 'PUT'); load(); } catch (e: any) { toast(e.message, 'err'); } };
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: "Today's target", value: target, unit: 'pcs', tone: 'blue' }, { label: 'Cut against target', value: target ? `${Math.round((done / target) * 100)}%` : '—', tone: target && done >= target ? 'green' : 'amber' },
        { label: 'Fabric relaxing', value: relax.filter((l) => l.fabricIn).reduce((a, l) => a + l.qty, 0), unit: 'pcs', tone: 'green' }, { label: 'Fabric asked from store', value: relax.filter((l) => !l.fabricIn).reduce((a, l) => a + l.qty, 0), unit: 'pcs', tone: 'amber' },
        { label: 'Left to cut', value: plan.jobs.reduce((a, j) => a + j.balance, 0), unit: 'pcs', tone: 'red' },
      ]} />
      <Tools>
        <Tabs value={kind} onChange={setKind} items={[['CUT', 'Daily target'], ['RELAX', 'Relaxation']]} />
        <Button size="sm" aria-label="Earlier" onClick={() => setFrom(shift(from, -7))}>‹</Button><Text type="date" aria-label="From" value={from} onText={(v) => v && setFrom(v)} /><Button size="sm" aria-label="Later" onClick={() => setFrom(shift(from, 7))}>›</Button>
        <span className="spacer" />{plan.can && kind === 'CUT' && <Button variant="primary" onClick={() => setAuto(true)}>Auto plan</Button>}
      </Tools>
      <Board plan={plan} kind={kind} onMove={move} onOpen={setOpen} />
      <DataGrid storageKey="cutting-jobs" exportName="to-cut" rows={plan.jobs} columns={columns} rowKey={(r) => r.id} frozenColumns={2} onRowClick={plan.can ? (job) => setOpen({ job }) : undefined} emptyText="Nothing left to cut" />
      {open && <PlanPanel key={open.line?.id || open.job?.id || `${open.table}${open.date}`} at={open} kind={kind} plan={plan} onClose={() => setOpen(null)} onSaved={saved} />}
      {auto && <AutoPanel from={from > plan.today ? from : plan.today} onClose={() => setAuto(false)} onSaved={saved} />}
    </div>
  );
}

function Board({ plan, kind, onMove, onOpen }: { plan: Plan; kind: Kind; onMove: (id: string, table: string, date: string) => void; onOpen: (o: { line?: Line; table?: string; date?: string }) => void }) {
  const [drag, setDrag] = useState(''); const [over, setOver] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => shift(plan.from, i)), lines = plan.lines.filter((l) => l.kind === kind);
  const total = (f: (l: Line) => boolean, k: 'qty' | 'cut' = 'qty') => lines.filter(f).reduce((a, l) => a + l[k], 0);
  return (
    <div className="fb-board">
      <div className="fb-row fb-head"><div className="fb-name">Table</div>{days.map((d) => <div className={`fb-day${d === plan.today ? ' ct-today' : ''}`} style={{ minHeight: 0 }} key={d}><b style={{ fontSize: 13 }}>{fmtDate(d)}</b><small style={{ color: 'var(--nos-ink-3)' }}>{fmtNum(total((l) => l.date === d))} pcs</small></div>)}</div>
      {plan.tables.map((t) => (
        <div className="fb-row" key={t.code}><div className="fb-name">{t.code}<small>{t.floor}</small></div>
          {days.map((d) => {
            const edit = plan.can && d >= plan.today;
            return (
              <div key={d} className={`fb-day${over === t.code + d ? ' over' : ''}`} onDragOver={(e) => { if (edit) { e.preventDefault(); setOver(t.code + d); } }} onDragLeave={() => setOver('')} onDrop={(e) => { e.preventDefault(); setOver(''); if (drag && edit) onMove(drag, t.code, d); setDrag(''); }}>
                {lines.filter((l) => l.table === t.code && l.date === d).map((l) => (
                  <button type="button" key={l.id} className={`fb-batch${kind === 'CUT' ? (l.cut >= l.qty ? ' ok' : d < plan.today ? ' ct-late' : '') : l.fabricIn ? ' ok' : ' ct-wait'}`} draggable={edit} onDragStart={(e) => { setDrag(l.id); e.dataTransfer.setData('text/plain', l.id); }} onClick={() => onOpen({ line: l })}>
                    <b>{displayJobNo(l.jobNo, l.buyer)}</b>{colour(l.color)}<br />{kind === 'CUT' ? <>{fmtNum(l.cut)} / {fmtNum(l.qty)}<i className="ct-bar"><i style={{ width: `${Math.min(100, (l.cut / l.qty) * 100)}%` }} /></i></> : <>{fmtNum(l.qty)} · {l.fabricIn ? 'Relaxing' : 'Asked'}</>}
                  </button>
                ))}
                {edit && <button type="button" className="ct-add" aria-label={`Plan on ${t.code}, ${fmtDate(d)}`} onClick={() => onOpen({ table: t.code, date: d })}>+</button>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

type PanelProps = { onClose: () => void; onSaved: (t: string) => void };
function PlanPanel({ at, kind, plan, onClose, onSaved }: { at: { job?: Job; line?: Line; table?: string; date?: string }; kind: Kind; plan: Plan } & PanelProps) {
  const { line } = at;
  const [job, setJob] = useState<Job | null>(at.job || null);
  const own = (j: Job | null) => plan.tables.find((t) => t.floor === j?.floor)?.code || '';
  const free = (j: Job | null) => (j ? String(Math.max(0, j.balance - j.planned) || j.balance) : '');
  const [f, setF] = useState({ table: line?.table || at.table || own(job), date: line?.date || at.date || plan.today, qty: line ? String(line.qty) : free(job), color: line?.color || job?.color || '' });
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = plan.jobs.filter((j) => { const t = `${displayJobNo(j.jobNo, j.buyer)} ${j.styleNo} ${j.color} ${j.buyer}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 30);
  const pick = (j: Job) => { setJob(j); setF({ ...f, qty: free(j), color: j.color, table: f.table || own(j) }); };
  const past = !!line && line.date < plan.today, edit = plan.can && !past;
  const save = async () => {
    const body = { table: f.table, date: f.date, qty: Math.round(N(f.qty)) };
    if (line) await post(`/production/cutting/plan/${line.id}`, body, 'PUT'); else await post('/production/cutting/plan', { lines: [{ kind, styleId: job!.styleId, color: f.color, ...body }] });
    onSaved(line ? 'Plan changed' : kind === 'CUT' ? 'Planned' : 'Fabric asked from the store');
  };
  const act = (fn: () => Promise<unknown>, text: string) => async () => { try { await fn(); onSaved(text); } catch (e: any) { setFail(e.message); } };
  const [fail, setFail] = useState('');
  const shown = line || job;
  return (
    <SidePanel title={kind === 'CUT' ? 'Cutting target' : 'Fabric relaxation'} onClose={onClose} onSave={edit ? save : undefined} saveLabel={kind === 'RELAX' && !line ? 'Ask for fabric' : 'Save'} disabled={!shown}
      extra={line && edit && <><Button type="button" variant="danger" onClick={act(() => api(`/production/cutting/plan/${line.id}`, { method: 'DELETE' }), 'Removed')}>Remove</Button>{kind === 'RELAX' && <Button type="button" onClick={act(() => post(`/production/cutting/plan/${line.id}`, { fabricIn: !line.fabricIn }, 'PUT'), line.fabricIn ? 'Marked as not received' : 'Fabric received')}>{line.fabricIn ? 'Not received' : 'Fabric received'}</Button>}</>}>
      {!shown && <div className="fl-f fl-wide">Job / colour<input className="fl-input" autoFocus aria-label="Job / colour" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /><div className="fl-hits">{hits.map((j) => <button type="button" key={j.id} onClick={() => pick(j)}><span><b>{displayJobNo(j.jobNo, j.buyer)}</b> {colour(j.color)}</span><span>{fmtNum(j.balance)}</span></button>)}{!hits.length && <button type="button" disabled>Nothing found</button>}</div></div>}
      {shown && <div className="fl-job fl-wide"><span><b>{displayJobNo(shown.jobNo, shown.buyer)}</b> · {shown.styleNo}<br />{shown.buyer} · {colour(shown.color)}</span>{!line && !at.job && <Button type="button" size="sm" onClick={() => setJob(null)}>Change</Button>}</div>}
      {job && <Facts rows={[['Balance', `${fmtNum(job.balance)} pcs`], ['Already planned', `${fmtNum(job.planned)} pcs`], ['Fabric received', job.fabricPct === null ? '—' : `${job.fabricPct}%`], ['PP meeting', { HELD: 'Held', DUE: 'Not held', NOT_RECORDED: 'Not recorded' }[job.ppMeeting]], ['Sewing start', fmtDate(job.sewingStart) || '—'], ['Print / emb', pe(job)]]} />}
      {line && kind === 'CUT' && <Facts rows={[['Cut', `${fmtNum(line.cut)} pcs`], ['Sewing start', fmtDate(line.sewingStart) || '—']]} />}
      {job?.color === 'ALL' && <Field label="Colour" wide><Text maxLength={80} value={f.color === 'ALL' ? '' : f.color} placeholder="All colours" onText={(c) => setF({ ...f, color: c || 'ALL' })} /></Field>}
      {shown && <><Field label="Table"><Pick required disabled={!edit} value={f.table} onText={(table) => setF({ ...f, table })} empty="" options={plan.tables.map((t): [string, string] => [t.code, `${t.code} · ${t.floor}`])} /></Field>
        <Field label="Date"><Text required disabled={!edit} type="date" min={plan.today} value={f.date} onText={(date) => setF({ ...f, date })} /></Field>
        <Field label="Pieces"><Num required disabled={!edit} min={1} step={1} value={f.qty} onText={(qty) => setF({ ...f, qty })} /></Field></>}
      {fail && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)' }}>{fail}</div>}
    </SidePanel>
  );
}

function AutoPanel({ from, onClose, onSaved }: { from: string } & PanelProps) {
  const [capacity, setCapacity] = useState('2500');
  const [r, setR] = useState<{ slots: Slot[]; left: { why: string; qty: number }[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => api(`/production/cutting/auto?from=${from}&days=7&capacity=${capacity}`).then((x) => on && (setR(x), setError(''))).catch((e) => on && setError(e.message)), 300);
    return () => { on = false; clearTimeout(t); };
  }, [from, capacity]);
  const why = new Map<string, { n: number; qty: number }>(); for (const l of r?.left || []) { const x = why.get(l.why) || { n: 0, qty: 0 }; x.n++; x.qty += l.qty; why.set(l.why, x); }
  return (
    <SidePanel title="Auto plan, 7 days" onClose={onClose} disabled={!r?.slots.length} saveLabel="Accept plan" onSave={async () => { await post('/production/cutting/plan', { lines: r!.slots.map((s) => ({ kind: 'CUT', date: s.date, table: s.table, styleId: s.styleId, color: s.color, qty: s.qty })) }); onSaved(`${r!.slots.length} lines planned`); }}>
      <Field label="Pieces per table per day" wide><Num min={100} step={100} value={capacity} onText={setCapacity} /></Field>
      {error && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)' }}>{error}</div>}
      {r && <div className="fl-wide" style={{ overflowX: 'auto' }}>
        <table className="fl-hours"><thead><tr><th>Date</th><th>Table</th><th>Job</th><th>Pcs</th><th>Sewing</th></tr></thead><tbody>{r.slots.map((s) => <tr key={`${s.date}${s.table}${s.styleId}${s.color}`}><td>{fmtDate(s.date)}</td><td>{s.table}</td><td>{displayJobNo(s.jobNo, s.buyer)}{s.color === 'ALL' ? '' : ` ${s.color}`}</td><td>{fmtNum(s.qty)}</td><td>{fmtDate(s.sewingStart)}</td></tr>)}</tbody></table>
        {!r.slots.length && <div className="nos-empty">Nothing can be planned</div>}
        {why.size > 0 && <><h3 className="fb-h">Not planned</h3><table className="fl-hours"><tbody>{[...why].map(([k, v]) => <tr key={k}><td>{k}</td><td>{fmtNum(v.n)} jobs</td><td>{fmtNum(v.qty)} pcs</td></tr>)}</tbody></table></>}
      </div>}
    </SidePanel>
  );
}
