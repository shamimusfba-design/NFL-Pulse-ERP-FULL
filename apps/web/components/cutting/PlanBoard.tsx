'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { CuttingData, Job, PlanLine } from '../../lib/cutting';
import { displayJobNo, jobWithBuyer, jobSearch } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Field, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Alert, Button } from '../ui';
import './cutting.css';

export type Kind = PlanLine['kind'];
export type PlanTarget = { job?: Job; line?: PlanLine; table?: string; date?: string };
type Slot = { styleId: string; color: string; date: string; table: string; qty: number; jobNo: string; buyer: string; styleNo: string; sewingStart: string | null };
export const colour = (c: string) => (c === 'ALL' ? 'All colours' : c);
export const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
export const pe = (j: { print: boolean; emb: boolean }) => (j.print && j.emb ? 'Print + emb' : j.print ? 'Print' : j.emb ? 'Embroidery' : 'Solid');
export const PP: Record<Job['ppMeeting'], string> = { HELD: 'Held', DUE: 'Not held', NOT_RECORDED: 'Not recorded' };

/** Seven days of the cutting tables. A line can be dragged to another table or day. */
export function PlanBoard({ plan, kind, onMove, onOpen }: { plan: CuttingData; kind: Kind; onMove: (id: string, table: string, date: string) => void; onOpen: (o: PlanTarget) => void }) {
  const [drag, setDrag] = useState(''); const [over, setOver] = useState('');
  const days = Array.from({ length: 7 }, (_, i) => shift(plan.from, i)), lines = plan.lines.filter((l) => l.kind === kind);
  const total = (f: (l: PlanLine) => boolean, k: 'qty' | 'cut' = 'qty') => lines.filter(f).reduce((a, l) => a + l[k], 0);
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
                    <b>{jobWithBuyer(l.jobNo, l.buyer)}</b>{colour(l.color)}<br />{kind === 'CUT' ? <>{fmtNum(l.cut)} / {fmtNum(l.qty)}<i className="ct-bar"><i style={{ width: `${Math.min(100, (l.cut / l.qty) * 100)}%` }} /></i></> : <>{fmtNum(l.qty)} · {l.fabricIn ? 'Relaxing' : 'Asked'}</>}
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
export function PlanPanel({ at, kind, plan, onClose, onSaved }: { at: PlanTarget; kind: Kind; plan: CuttingData } & PanelProps) {
  const { line } = at;
  const [job, setJob] = useState<Job | null>(at.job || null);
  const own = (j: Job | null) => plan.tables.find((t) => t.floor === j?.floor)?.code || '';
  const free = (j: Job | null) => (j ? String(Math.max(0, j.balance - j.planned) || j.balance) : '');
  const [f, setF] = useState({ table: line?.table || at.table || own(job), date: line?.date || at.date || plan.today, qty: line ? String(line.qty) : free(job), color: line?.color || job?.color || '' });
  const [q, setQ] = useState('');
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = plan.jobs.filter((j) => { const t = `${jobSearch(j.jobNo, j.buyer)} ${j.styleNo} ${j.color} ${j.buyer}`.toLowerCase(); return words.every((w) => t.includes(w)); }).slice(0, 30);
  const pick = (j: Job) => { setJob(j); setF({ ...f, qty: free(j), color: j.color, table: f.table || own(j) }); };
  const past = !!line && line.date < plan.today, edit = plan.can && !past;
  const save = async () => {
    const body = { table: f.table, date: f.date, qty: Math.round(N(f.qty)) };
    if (line) await post(`/production/cutting/plan/${line.id}`, body, 'PUT'); else await post('/production/cutting/plan', { lines: [{ kind, styleId: job!.styleId, color: f.color, ...body }] });
    onSaved(line ? 'Plan changed' : kind === 'CUT' ? 'Planned' : 'Fabric asked from the store');
  };
  const act = (fn: () => Promise<unknown>, text: string) => async () => { try { await fn(); onSaved(text); } catch (e: any) { setFail(e.message); } };
  const [fail, setFail] = useState(''), [why, setWhy] = useState<string | null>(null);
  // More than the cutting matrix leaves for this colour.
  const above = job && kind === 'CUT' ? Math.round(N(f.qty)) + job.planned - job.balance : 0;
  const shown = line || job;
  return (
    <SidePanel title={kind === 'CUT' ? 'Cutting target' : 'Fabric relaxation'} onClose={onClose} onSave={why !== null ? async () => { await post(`/production/cutting/plan/${line!.id}`, { reason: why }, 'DELETE'); onSaved('Removed'); } : edit ? save : undefined} tone={why !== null ? 'danger' : 'primary'} saveLabel={why !== null ? 'Remove from plan' : kind === 'RELAX' && !line ? 'Ask for fabric' : 'Save'} disabled={!shown}
      extra={line && edit && <><Button type="button" variant={why === null ? 'danger' : undefined} onClick={() => setWhy(why === null ? '' : null)}>{why === null ? 'Remove' : 'Back'}</Button>{kind === 'RELAX' && <Button type="button" onClick={act(() => post(`/production/cutting/plan/${line.id}`, { fabricIn: !line.fabricIn }, 'PUT'), line.fabricIn ? 'Marked as not received' : 'Fabric received')}>{line.fabricIn ? 'Not received' : 'Fabric received'}</Button>}</>}>
      {!shown && <div className="fl-f fl-wide">Job / colour<input className="fl-input" autoFocus aria-label="Job / colour" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} /><div className="fl-hits">{hits.map((j) => <button type="button" key={j.id} onClick={() => pick(j)}><span><b>{jobWithBuyer(j.jobNo, j.buyer)}</b> {colour(j.color)}</span><span>{fmtNum(j.balance)}</span></button>)}{!hits.length && <button type="button" disabled>Nothing found</button>}</div></div>}
      {shown && <div className="fl-job fl-wide"><span><b>{displayJobNo(shown.jobNo)}</b> · {shown.styleNo}<br />{shown.buyer} · {colour(shown.color)}</span>{!line && !at.job && <Button type="button" size="sm" onClick={() => setJob(null)}>Change</Button>}</div>}
      {job && <Facts rows={[['To cut', `${fmtNum(job.toCut)} pcs (+${job.cutPct}%)`], ['Balance', `${fmtNum(job.balance)} pcs`], ['Already planned', `${fmtNum(job.planned)} pcs`], ['Fabric received', job.fabricPct === null ? '—' : `${job.fabricPct}%`], ['PP meeting', PP[job.ppMeeting]], ['Sewing start', fmtDate(job.sewingStart) || '—'], ['Print / emb', pe(job)]]} />}
      {line && kind === 'CUT' && <Facts rows={[['Cut', `${fmtNum(line.cut)} pcs`], ['Sewing start', fmtDate(line.sewingStart) || '—']]} />}
      {job?.color === 'ALL' && <Field label="Colour" wide><Text maxLength={80} value={f.color === 'ALL' ? '' : f.color} placeholder="All colours" onText={(c) => setF({ ...f, color: c || 'ALL' })} /></Field>}
      {shown && <><Field label="Table"><Pick required disabled={!edit} value={f.table} onText={(table) => setF({ ...f, table })} empty="" options={plan.tables.map((t): [string, string] => [t.code, `${t.code} · ${t.floor}`])} /></Field>
        <Field label="Date"><Text required disabled={!edit} type="date" min={plan.today} value={f.date} onText={(date) => setF({ ...f, date })} /></Field>
        <Field label="Pieces"><Num required disabled={!edit} min={1} step={1} value={f.qty} onText={(qty) => setF({ ...f, qty })} /></Field></>}
      {why !== null && <Field label="Why is it removed?" wide><Text autoFocus required maxLength={300} value={why} onText={setWhy} /></Field>}
      {above > 0 && <div className="fl-wide"><Alert tone="warn">{fmtNum(above)} pcs over the cutting limit</Alert></div>}
      {fail && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)' }}>{fail}</div>}
    </SidePanel>
  );
}

export function AutoPanel({ from, onClose, onSaved }: { from: string } & PanelProps) {
  const [capacity, setCapacity] = useState('2500');
  const [r, setR] = useState<{ slots: Slot[]; left: { why: string; qty: number }[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    const t = setTimeout(() => api(`/production/cutting/auto?from=${from}&days=7&capacity=${capacity}`).then((x) => on && (setR(x), setError(''))).catch((e) => on && setError(e.message)), 300);
    return () => { on = false; clearTimeout(t); };
  }, [from, capacity]);
  const why = new Map<string, { n: number; qty: number }>(); for (const l of r?.left || []) { const x = why.get(l.why) || { n: 0, qty: 0 }; x.n++; x.qty += l.qty; why.set(l.why, x); }
  const late = r?.slots.filter((s) => s.sewingStart && s.date >= s.sewingStart).length || 0;
  return (
    <SidePanel title="Auto plan, 7 days" onClose={onClose} disabled={!r?.slots.length} saveLabel="Accept plan" onSave={async () => { await post('/production/cutting/plan', { lines: r!.slots.map((s) => ({ kind: 'CUT', date: s.date, table: s.table, styleId: s.styleId, color: s.color, qty: s.qty })) }); onSaved(`${r!.slots.length} lines planned`); }}>
      <Field label="Pieces per table per day" wide><Num min={100} step={100} value={capacity} onText={setCapacity} /></Field>
      {error && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)' }}>{error}</div>}
      {late > 0 && <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontWeight: 600 }}>{fmtNum(late)} of {fmtNum(r!.slots.length)} are cut on or after the sewing start</div>}
      {r && <div className="fl-wide" style={{ overflowX: 'auto' }}>
        <table className="fl-hours"><thead><tr><th>Date</th><th>Table</th><th>Job</th><th>Pcs</th><th>Sewing</th></tr></thead><tbody>{r.slots.map((s) => <tr key={`${s.date}${s.table}${s.styleId}${s.color}`}><td>{fmtDate(s.date)}</td><td>{s.table}</td><td>{jobWithBuyer(s.jobNo, s.buyer)}{s.color === 'ALL' ? '' : ` ${s.color}`}</td><td>{fmtNum(s.qty)}</td><td className={s.sewingStart && s.date >= s.sewingStart ? 'r' : ''}>{fmtDate(s.sewingStart)}</td></tr>)}</tbody></table>
        {!r.slots.length && <div className="nos-empty">Nothing can be planned</div>}
        {why.size > 0 && <><h3 className="fb-h">Not planned</h3><table className="fl-hours"><tbody>{[...why].map(([k, v]) => <tr key={k}><td>{k}</td><td>{fmtNum(v.n)} jobs</td><td>{fmtNum(v.qty)} pcs</td></tr>)}</tbody></table></>}
      </div>}
    </SidePanel>
  );
}
