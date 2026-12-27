'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { leftOf, levelOf, TONE } from '../../lib/quota';
import { monthText } from '../../lib/week';
import { Pick, post, Text } from '../fabric/kit';
import { Alert, Badge } from '../ui';
import './quota.css';

type Limit = { used: number; adding: number; after: number; quota: number | null; left: number | null; over: boolean };
export type Check = { lineId: string | null; line: string | null; pick: boolean; over: boolean; months?: (Limit & { month: string; projected: number })[]; limits?: (Limit & { name: string; coll: string })[]; reason?: string; by?: string | null };
/** What the list of an approval shows in one word. */
export const quotaState = (q?: Check | null) => (!q ? '' : q.pick ? 'No sub-brand' : q.over ? 'Over quota' : q.line && [...(q.months || []), ...(q.limits || [])].some((x) => x.quota !== null) ? 'In quota' : 'No quota');
export const QuotaBadge = ({ check }: { check?: Check | null }) => { const s = quotaState(check); return s ? <Badge tone={s === 'Over quota' ? 'balance' : s === 'In quota' ? 'done' : s === 'No sub-brand' ? 'mid' : 'quiet'}>{s}</Badge> : null; };

/** Before Planning says yes: the quota of the sub-brand, what it has already, and what this order or sample makes of it. Over the quota it asks for the reason. */
export function QuotaCheck({ of, id, reason, onReason, onState }: { of: 'job' | 'sheet'; id: string; reason: string; onReason: (v: string) => void; /** may it be approved as it stands? */ onState: (ok: boolean) => void }) {
  const [d, setD] = useState<{ check: Check | null; lines: { id: string; name: string }[] } | null>(null), [error, setError] = useState(''), [edit, setEdit] = useState(false);
  const load = useCallback(async () => { try { const x = await api(`/quota/check/${of}/${id}`); setD({ check: x?.check || null, lines: Array.isArray(x?.lines) ? x.lines : [] }); setError(''); } catch (e: any) { setError(e.message); } }, [of, id]);
  useEffect(() => { load(); }, [load]);
  const c = d?.check, ok = !!d && !c?.pick && (!c?.over || !!reason.trim());
  useEffect(() => { onState(ok); }, [ok, onState]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!c || (!c.line && !c.pick)) return null;
  const pick = async (lineId: string) => { if (!lineId) return; try { if (of === 'sheet') await post('/quota/pick', { sheet: id, lineId }, 'PUT'); else await post('/quota/pick', { style: id, lineId }, 'PUT'); setEdit(false); await load(); } catch (e: any) { setError(e.message); } };
  const rows = [...(c.months || []).map((m) => ({ ...m, key: m.month, name: monthText(m.month), unit: 'pcs' })), ...(c.limits || []).map((l) => ({ ...l, key: l.name, name: l.coll ? `${l.name}, coll ${l.coll}` : l.name, unit: 'styles' }))];
  return (
    <div className="qt-box" data-quota>
      <div className="qt-top"><b>{c.line || 'Which sub-brand?'}</b>{c.line && <span><QuotaBadge check={c} />{d!.lines.length > 1 && !edit && <button type="button" className="nos-btn nos-btn-quiet nos-btn-sm" onClick={() => setEdit(true)}>Change</button>}</span>}</div>
      {(c.pick || edit) && <Pick aria-label="Sub-brand" value={c.lineId || ''} onText={pick} empty="Select" options={d!.lines.map((l) => [l.id, l.name])} />}
      {rows.length > 0 && <table className="qt-tab"><thead><tr><th>{of === 'job' ? 'Month' : 'Sample'}</th><th>Quota</th><th>Accepted</th><th>This</th><th>Left</th></tr></thead><tbody>
        {rows.map((r) => { const left = leftOf(r.after, r.quota); return <tr key={r.key}><td>{r.name}</td><td>{r.quota === null ? '—' : fmtNum(r.quota)}</td><td>{fmtNum(r.used)}</td><td>{fmtNum(r.adding)}</td><td><Badge tone={TONE[levelOf(r.after, r.quota)]}>{left === null ? '—' : left < 0 ? `${fmtNum(-left)} over` : fmtNum(left)}</Badge></td></tr>; })}
      </tbody></table>}
      {c.over && <Text aria-label="Reason to go over the quota" placeholder="Reason to go over the quota" maxLength={300} value={reason} onText={onReason} />}
    </div>
  );
}

type Choice = { id: string; name: string; team: string; /** its merchandisers, most jobs first */ people?: { id: string; name: string }[]; buyers: string[]; devQuota: number | null; smsQuota: number | null; otherQuota: number | null; dev: number; other: number; colls: { coll: string; used: number }[]; months: Record<string, { quota: number | null; ordered: number; projected: number }> };
/** Sub-brands to choose from where an order or a sample is entered. */
export function useSubBrands() {
  const [rows, setRows] = useState<Choice[]>([]);
  useEffect(() => { api('/quota/lines').then((x) => Array.isArray(x?.rows) && setRows(x.rows)).catch(() => null); }, []);
  return rows;
}
/** The room of a sub-brand in the months of a typed order. */
export function OrderRoom({ line, months }: { line: Choice; months: [string, number][] }) {
  if (!months.length) return null;
  return <p className="qt-months">{months.map(([m, qty]) => { const c = line.months[m]; if (!c || c.quota === null) return null; const left = c.quota - c.ordered - qty; return <span key={m}><b>{monthText(m)}</b> Quota {fmtNum(c.quota)} · Ordered {fmtNum(c.ordered)} · This {fmtNum(qty)} · <span className={`qt-left is-${levelOf(c.ordered + qty, c.quota)}`}>{left < 0 ? `${fmtNum(-left)} over` : `${fmtNum(left)} left`}</span></span>; })}</p>;
}
/** The room of a sub-brand for one more sample. */
export function SampleRoom({ line, kind }: { line: Choice; kind: string }) {
  const [name, used, quota] = kind === 'SMS' ? ['SMS, this collection', line.colls[0]?.used || 0, line.smsQuota] as const : kind === 'Proto' ? ['Offer / Development, this month', line.dev, line.devQuota] as const : ['Others, this month', line.other, line.otherQuota] as const;
  if (quota === null) return null; const left = quota - used - 1;
  return <p className="qt-months fl-wide"><span><b>{name}</b> Quota {fmtNum(quota)} · Used {fmtNum(used)} · <span className={`qt-left is-${levelOf(used + 1, quota)}`}>{left < 0 ? 'Over with this one' : `${fmtNum(left)} left after this one`}</span></span></p>;
}
