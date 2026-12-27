'use client';
import { useSearchParams, useRouter } from 'next/navigation';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { allowedPct, targetOf } from '../../../api/src/cutting/cutting.rules';
import type { Work } from '../../../api/src/cutting/extra-cut.rules';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Field, LoadError, N, Num, Pick, post, Text, Tools } from '../fabric/kit';
import type { StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Alert, Badge, Button, Card, SkeletonTable, ToastProvider, useToast } from '../ui';
import './cutting.css';

type Goal = 'balanced' | 'runs' | 'overcut' | 'ratio';
type Row = { color: string; ratio: number[]; ply: number; locked?: boolean };
type Plan = { sizes: string[]; qty: Record<string, number[]>; allowance: { mode: 'matrix' | 'pct' | 'pcs' | 'none'; value: number; work?: Work }; maxPly: number; minPly: number; maxGarments: number; tolerancePct: number; goal: Goal; ratio: number[]; rows: Row[] };
type Lay = { styleId: string; jobNo: string; buyer: string; styleNo: string; item: string | null; work: Work; orderQty: number; order: { sizes: string[]; qty: Record<string, number[]> } | null; outdated: boolean; plan: Plan | null; status: string | null; revision: number; version: number; approvedByName: string | null; approvedAt: string | null; issues: string[]; can: boolean };
type Compare = Partial<Record<Goal, { cuttings: number; pcs: number; over: number; short: number }>>;
const GOAL: [Goal, string][] = [['balanced', 'Balanced'], ['runs', 'Fewest cuttings'], ['overcut', 'Least overcut'], ['ratio', 'Fixed ratio']];
const START: Omit<Plan, 'sizes' | 'qty'> = { allowance: { mode: 'matrix', value: 0 }, maxPly: 80, minPly: 10, maxGarments: 6, tolerancePct: 1, goal: 'balanced', ratio: [], rows: [] };
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const planned = (rows: Row[], sizes: number) => Array.from({ length: sizes }, (_, k) => sum(rows.map((r) => (r.ratio[k] || 0) * r.ply)));

export default function LayPlanWorkspace() {
  return <Shell title="Lay Plan"><ToastProvider><Chooser /></ToastProvider></Shell>;
}

function Chooser() {
  const id = useSearchParams().get('style'); const router = useRouter();
  if (!id) return <div style={{ maxWidth: 520 }}><StylePicker value={null} onChange={(s: StyleHit | null) => s && router.replace(`/modules/cutting/lay?style=${s.styleId}`)} /></div>;
  return <Editor key={id} styleId={id} onChange={() => router.replace('/modules/cutting/lay')} />;
}

function Editor({ styleId, onChange }: { styleId: string; onChange: () => void }) {
  const { show: toast } = useToast();
  const [lay, setLay] = useState<Lay | null>(null); const [p, setP] = useState<Plan | null>(null);
  const [compare, setCompare] = useState<Compare>({}); const [issues, setIssues] = useState<string[]>([]);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [dirty, setDirty] = useState(false);
  const load = useCallback(async () => {
    try {
      const l: Lay = await api(`/production/cutting/lay/${styleId}`); if (!l?.styleId) throw new Error('The ERP server is not connected');
      const start = { ...START, allowance: { ...START.allowance, work: l.work } };
      setLay(l); setP(l.plan || (l.order ? { ...start, ...l.order } : { ...start, sizes: ['S', 'M', 'L', 'XL'], qty: { 'ALL COLOURS': [0, 0, 0, 0] } })); setIssues(l.issues); setDirty(false); setError('');
    } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  if (!lay || !p) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const edit = (next: Partial<Plan>) => { setP({ ...p, ...next }); setDirty(true); };
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(''); try { await fn(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const solve = (goal: Goal) => run(async () => { const plan = { ...p, goal }; const r = await post('/production/cutting/lay/solve', { plan }); setP({ ...plan, rows: r.rows }); setCompare(r.compare); setIssues(r.issues); setDirty(true); });
  const save = (approve: boolean) => run(async () => { await post(`/production/cutting/lay/${styleId}`, { plan: p, version: lay.version, approve }, 'PUT'); toast(approve ? 'Lay plan approved' : 'Lay plan saved'); await load(); });
  const colours = Object.keys(p.qty), can = lay.can, own = !lay.order;
  const rowsOf = (c: string) => p.rows.map((r, i) => ({ ...r, i })).filter((r) => r.color === c);
  const setRow = (i: number, next: Partial<Row> | null) => edit({ rows: next ? p.rows.map((r, j) => (j === i ? { ...r, ...next } : r)) : p.rows.filter((_, j) => j !== i) });
  const setSizes = (text: string) => { const sizes = text.split(',').map((s) => s.trim()).filter(Boolean); edit({ sizes, qty: Object.fromEntries(colours.map((c) => [c, sizes.map((_, k) => p.qty[c][k] || 0)])), rows: [], ratio: [] }); };
  const total = sum(colours.map((c) => sum(p.qty[c])));
  return (
    <div className="fl-page">
      <div className="fl-job"><span><b>{displayJobNo(lay.jobNo, lay.buyer)}</b> · {lay.styleNo} · {lay.buyer}<br />{lay.item} · {fmtNum(lay.orderQty)} pcs</span><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>{lay.status && <Badge tone={lay.status === 'APPROVED' && !dirty ? 'done' : 'mid'}>{lay.status === 'APPROVED' && !dirty ? `Approved · revision ${lay.revision}` : `Draft · revision ${lay.revision}`}</Badge>}<Button size="sm" onClick={onChange}>Change</Button></span></div>
      {lay.approvedByName && !dirty && <div className="wf-meta">{lay.approvedByName} · {fmtDate(lay.approvedAt)}</div>}
      {error && <Alert tone="danger">{error}</Alert>}
      {lay.outdated && lay.order && <Alert tone="warn" action={can && <Button size="sm" onClick={() => edit({ ...lay.order!, rows: [] })}>Take order quantities</Button>}>The order quantity changed after this plan.</Alert>}
      <div className="ct-lay">
        <Card title="Order by size">
          <div style={{ overflowX: 'auto' }}>
            {own && can && <Field label="Sizes"><Text defaultValue={p.sizes.join(', ')} onText={() => {}} onBlur={(e) => e.target.value !== p.sizes.join(', ') && setSizes(e.target.value)} /></Field>}
            <table className="ct-table" data-no-export><thead><tr><th>Colour</th>{p.sizes.map((s) => <th key={s}>{s}</th>)}<th>Total</th></tr></thead>
              <tbody>{colours.map((c) => <tr key={c}><td>{c}</td>{p.sizes.map((s, k) => <td key={s}>{own && can ? <Num aria-label={`${c} ${s}`} step={1} value={String(p.qty[c][k] || '')} onText={(v) => edit({ qty: { ...p.qty, [c]: p.qty[c].map((x, j) => (j === k ? Math.round(N(v)) : x)) } })} /> : fmtNum(p.qty[c][k])}</td>)}<td><b>{fmtNum(sum(p.qty[c]))}</b></td></tr>)}
                <tr className="ct-sum"><td>Total</td>{p.sizes.map((s, k) => <td key={s}>{fmtNum(sum(colours.map((c) => p.qty[c][k])))}</td>)}<td>{fmtNum(total)}</td></tr></tbody></table>
            {own && can && <AddColour onAdd={(c) => !(c in p.qty) && edit({ qty: { ...(total ? p.qty : {}), [c]: p.sizes.map(() => 0) } })} />}
          </div>
        </Card>
        <Card title="Limits">
          <div className="ct-form">
            <Field label="Extra cutting"><Pick disabled={!can} value={p.allowance.mode} onText={(m) => edit({ allowance: { mode: m as Plan['allowance']['mode'], value: m === 'pct' || m === 'pcs' ? p.allowance.value : 0, work: p.allowance.work || lay.work } })} options={[['matrix', 'Cutting matrix'], ['pct', 'Percent'], ['pcs', 'Pieces per size'], ['none', 'None']]} /></Field>
            {p.allowance.mode === 'matrix' ? <div className="ct-work">{([['aop', 'AOP'], ['fabricWash', 'Fabric wash']] as const).map(([k, name]) => <label key={k}><input type="checkbox" disabled={!can} checked={!!p.allowance.work?.[k]} onChange={(e) => edit({ allowance: { ...p.allowance, work: { ...p.allowance.work, [k]: e.target.checked } } })} /> {name}</label>)}</div> : p.allowance.mode !== 'none' ? <Field label={p.allowance.mode === 'pct' ? 'Extra %' : 'Extra pieces'}><Num disabled={!can} value={String(p.allowance.value)} onText={(v) => edit({ allowance: { ...p.allowance, value: N(v) } })} /></Field> : <span />}
            <Field label="Highest plies"><Num disabled={!can} step={1} min={1} value={String(p.maxPly || '')} onText={(v) => edit({ maxPly: Math.round(N(v)) })} /></Field>
            <Field label="Lowest plies"><Num disabled={!can} step={1} min={1} value={String(p.minPly || '')} onText={(v) => edit({ minPly: Math.round(N(v)) })} /></Field>
            <Field label="Garments per marker"><Num disabled={!can} step={1} min={1} value={String(p.maxGarments || '')} onText={(v) => edit({ maxGarments: Math.round(N(v)) })} /></Field>
            <Field label="Overcut limit %"><Num disabled={!can} value={String(p.tolerancePct)} onText={(v) => edit({ tolerancePct: N(v) })} /></Field>
            <Field label={`Ratio ${p.sizes.join(':')}`} wide><Text disabled={!can} defaultValue={p.ratio.join(':')} key={p.sizes.join()} placeholder={p.sizes.map(() => 1).join(':')} onText={(v) => edit({ ratio: v.split(':').map((x) => Math.round(N(x))) })} /></Field>
          </div>
        </Card>
        {can && <Card title="Plan the cuttings"><div className="ct-goals">{GOAL.map(([g, label]) => <button type="button" key={g} disabled={busy || !total || (g === 'ratio' && p.ratio.length !== p.sizes.length)} aria-pressed={p.goal === g && p.rows.length > 0} onClick={() => solve(g)}><b>{label}</b><small>{compare[g] ? `${compare[g]!.cuttings} cuttings` : ''}</small><small>{compare[g] ? `+${fmtNum(compare[g]!.over)} pcs` : ''}</small></button>)}</div></Card>}
      </div>
      {p.rows.length > 0 && <Card title={`Cuttings (${p.rows.length})`}>
        <div style={{ overflowX: 'auto' }}><table className="ct-table"><thead><tr><th>Colour</th><th>No.</th><th>Ratio</th><th>Plies</th>{p.sizes.map((s) => <th key={s}>{s}</th>)}<th>Total</th>{can && <th className="ct-noprint" />}</tr></thead><tbody>
          {colours.map((c) => {
            const rows = rowsOf(c), have = planned(rows, p.sizes.length), target = targetOf(p.qty[c], p.allowance);
            return <React.Fragment key={c}>
              {rows.map((r, n) => <tr key={r.i}><td>{n ? '' : <b>{c}</b>}</td><td>{n + 1}</td>
                <td>{can && !r.locked ? <Text key={r.ratio.join(':')} className="ct-ratio" aria-label={`Ratio of cutting ${n + 1}`} defaultValue={r.ratio.join(':')} onText={() => {}} onBlur={(e) => { const v = e.target.value.split(':').map((x) => Math.round(N(x))); if (v.length === p.sizes.length && v.some((x) => x > 0)) { if (v.join() !== r.ratio.join()) setRow(r.i, { ratio: v }); } else e.target.value = r.ratio.join(':'); }} /> : r.ratio.join(':')}</td>
                <td>{can && !r.locked ? <Num aria-label={`Plies of cutting ${n + 1}`} step={1} min={1} value={String(r.ply || '')} onText={(v) => setRow(r.i, { ply: Math.round(N(v)) })} /> : r.ply}</td>
                {r.ratio.map((v, k) => <td key={k}>{v ? fmtNum(v * r.ply) : '—'}</td>)}<td><b>{fmtNum(sum(r.ratio) * r.ply)}</b></td>
                {can && <td className="ct-noprint"><Button size="sm" variant="quiet" onClick={() => setRow(r.i, { locked: !r.locked })}>{r.locked ? 'Unlock' : 'Lock'}</Button><Button size="sm" variant="quiet" aria-label={`Remove cutting ${n + 1}`} disabled={r.locked} onClick={() => setRow(r.i, null)}>✕</Button></td>}</tr>)}
              <tr className="ct-sum"><td /><td colSpan={3}>To cut{allowedPct(p.qty[c], p.allowance) ? ` +${allowedPct(p.qty[c], p.allowance)}%` : ''}</td>{target.map((t, k) => <td key={k}>{fmtNum(t)}</td>)}<td>{fmtNum(sum(target))}</td>{can && <td className="ct-noprint" />}</tr>
              <tr className="ct-sum"><td /><td colSpan={3}>Difference</td>{target.map((t, k) => { const d = have[k] - t; return <td key={k} className={d < 0 ? 'r' : d > 0 ? 'a' : 'g'}>{d > 0 ? '+' : ''}{fmtNum(d)}</td>; })}<td>{fmtNum(sum(have) - sum(target))}</td>{can && <td className="ct-noprint"><Button size="sm" variant="quiet" onClick={() => edit({ rows: [...p.rows, { color: c, ratio: p.sizes.map(() => 1), ply: p.minPly || 1 }] })}>+ Cutting</Button></td>}</tr>
            </React.Fragment>;
          })}
        </tbody></table></div>
      </Card>}
      {issues.length > 0 && !dirty && <Alert tone="warn">{issues.slice(0, 6).join(' · ')}{issues.length > 6 ? ` · and ${issues.length - 6} more` : ''}</Alert>}
      <Tools>{p.rows.length > 0 && <Button onClick={() => window.print()}>Print</Button>}<span className="spacer" />{can && p.rows.length > 0 && <><Button data-enter="save" disabled={busy || !dirty} onClick={() => save(false)}>Save draft</Button><Button variant="primary" disabled={busy || (lay.status === 'APPROVED' && !dirty)} onClick={() => save(true)}>Approve</Button></>}</Tools>
    </div>
  );
}

function AddColour({ onAdd }: { onAdd: (c: string) => void }) {
  const [c, setC] = useState('');
  return <div style={{ display: 'flex', gap: 6, marginTop: 8 }}><Text aria-label="Colour" placeholder="Colour" maxLength={80} value={c} onText={setC} /><Button disabled={!c.trim()} onClick={() => { onAdd(c.trim().toUpperCase()); setC(''); }}>+ Colour</Button></div>;
}
