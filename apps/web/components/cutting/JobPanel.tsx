'use client';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { daysSince, Job } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, SidePanel } from '../fabric/kit';
import type { Process } from '../production/floor';
import { Alert, Button } from '../ui';
import { colour, pe, PP } from './PlanBoard';

type Made = { bySize: number[]; total: number; noSize: number };
type Detail = { sizes: string[]; orderQty: number; colors: { color: string; order: number[] | null; orderQty: number; toCut: { pct: number; bySize: number[]; total: number } | null; /** cutting is over */ over: boolean; cut: Made; input: Made }[]; party: { kind: string; party: string; sent: number; back: number; reject: number; since: string | null }[] };

/** One job: every colour by size (order, cut, left to cut, given to sewing), the goods outside, and the next entry. */
export default function JobPanel({ rows, today, canPlan, onPlan, onEntry, onClose }: { rows: Job[]; today: string; canPlan: boolean; onPlan: (j: Job) => void; onEntry: (p: Process, j: Job, color?: string) => void; onClose: () => void }) {
  const j = rows[0], [d, setD] = useState<Detail | null>(null), [error, setError] = useState('');
  useEffect(() => { let on = true; api(`/production/cutting/job/${j.styleId}`).then((x) => on && (Array.isArray(x?.colors) ? setD(x) : setError('The ERP server is not connected'))).catch((e) => on && setError(e.message)); return () => { on = false; }; }, [j.styleId]);
  const add = (k: 'atPrint' | 'atEmb' | 'ready' | 'planned' | 'wip') => rows.reduce((a, r) => a + r[k], 0), qty = (n: number) => (n ? `${fmtNum(n)} pcs` : '');
  const cells = (v: number[], tone?: (n: number) => string) => v.map((n, i) => <td key={d!.sizes[i]} className={tone?.(n)}>{n ? fmtNum(n) : '—'}</td>);
  return (
    <SidePanel title={displayJobNo(j.jobNo, j.buyer)} onClose={onClose} extra={canPlan && <><Button type="button" onClick={() => onEntry('CUT', j)}>+ Cutting</Button><Button type="button" onClick={() => onEntry('INPUT', j)}>+ Input</Button></>}>
      <div className="fl-job fl-wide"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span><Link style={{ whiteSpace: 'nowrap' }} href={`/modules/cutting/lay?style=${j.styleId}`}>Lay plan</Link></div>
      <Facts rows={[['Sewing', [j.line && `Line ${j.line}`, fmtDate(j.sewingStart)].filter(Boolean).join(', ') || '—'], ['Ship date', fmtDate(j.ccd) || '—'], ['Fabric received', j.fabricPct === null ? '—' : `${j.fabricPct}%`], ['PP meeting', PP[j.ppMeeting]], ['Print / emb', pe(j)], ['CAD consumption', j.kgDz ? `${j.kgDz} kg / dozen` : '—'], ['Planned', qty(add('planned'))], ['Ready for input', qty(add('ready'))], ['At printer', qty(add('atPrint'))], ['At embroidery', qty(add('atEmb'))], ['On the line', qty(add('wip'))]]} />
      {canPlan && rows.some((r) => r.balance > 0) && <div className="fl-wide fl-chips">{rows.filter((r) => r.balance > 0).map((r) => <button type="button" key={r.id} onClick={() => onPlan(r)}>Plan {colour(r.color)}<small>{fmtNum(r.balance)} left</small></button>)}</div>}
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {d?.colors.map((c) => {
        const goal = c.toCut && !c.over ? c.toCut : c.order ? { bySize: c.order, total: c.orderQty } : null, left = goal?.bySize.map((o, i) => o - c.cut.bySize[i]), loose = c.cut.noSize || c.input.noSize;
        return (
          <div key={c.color} className="fl-wide" style={{ overflowX: 'auto' }}>
            <table className="ct-size"><thead><tr><th>{c.color}</th>{d.sizes.map((s) => <th key={s}>{s}</th>)}{loose ? <th>No size</th> : null}<th>Total</th></tr></thead><tbody>
              {c.order && <tr><td>Order</td>{cells(c.order)}{loose ? <td /> : null}<td>{fmtNum(c.orderQty)}</td></tr>}
              {c.toCut && <tr><td>To cut +{c.toCut.pct}%</td>{cells(c.toCut.bySize)}{loose ? <td /> : null}<td>{fmtNum(c.toCut.total)}</td></tr>}
              <tr><td>Cut</td>{cells(c.cut.bySize)}{loose ? <td>{fmtNum(c.cut.noSize)}</td> : null}<td>{fmtNum(c.cut.total)}</td></tr>
              {left && goal && <tr className="is-sum"><td>Left to cut</td>{c.cut.noSize ? d.sizes.map((s) => <td key={s}>—</td>) : left.map((n, i) => <td key={d.sizes[i]} className={n > 0 ? 'r' : 'g'}>{n > 0 ? fmtNum(n) : n < 0 ? `+${fmtNum(-n)}` : '0'}</td>)}{loose ? <td /> : null}<td className={goal.total > c.cut.total ? 'r' : 'g'}>{goal.total >= c.cut.total ? fmtNum(goal.total - c.cut.total) : `+${fmtNum(c.cut.total - goal.total)}`}</td></tr>}
              <tr><td>Given to sewing</td>{cells(c.input.bySize)}{loose ? <td>{fmtNum(c.input.noSize)}</td> : null}<td>{fmtNum(c.input.total)}</td></tr>
            </tbody></table>
          </div>
        );
      })}
      {d && d.party.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Print and emb</th><th>Sent</th><th>Back</th><th>Outside</th><th>Days</th></tr></thead><tbody>{d.party.map((p) => { const days = daysSince(p.since, today); return <tr key={p.kind + p.party}><td>{p.party}</td><td>{fmtNum(p.sent)}</td><td>{fmtNum(p.back)}</td><td className={p.sent > p.back ? 'r' : 'g'}>{fmtNum(p.sent - p.back)}</td><td className={(days || 0) > 7 ? 'r' : ''}>{days ?? '—'}</td></tr>; })}</tbody></table></div>}
    </SidePanel>
  );
}
