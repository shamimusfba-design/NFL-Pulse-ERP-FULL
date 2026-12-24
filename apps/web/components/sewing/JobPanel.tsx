'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { pct, SewJob } from '../../lib/sewing';
import { Facts, SidePanel, Status, StatusMap } from '../fabric/kit';
import { Alert, Button } from '../ui';

type Made = { input: number; sewn: number; reject: number; last: string | null };
type Detail = { orderQty: number; colors: (Made & { color: string; orderQty: number | null })[]; lines: (Made & { line: string })[]; days: (Made & { date: string })[] };
const q = (n: number) => (n ? fmtNum(n) : '—');

/** One job: the plan against the floor, every colour, every line and the last days. */
export default function JobPanel({ job: j, states, canSew, canInput, onEntry, onClose }: { job: SewJob; states: StatusMap; canSew: boolean; canInput: boolean; onEntry: (p: 'SEW' | 'INPUT', j: SewJob) => void; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null), [error, setError] = useState('');
  useEffect(() => { let on = true; api(`/production/sewing/job/${j.styleId}`).then((x) => on && (Array.isArray(x?.colors) ? setD(x) : setError('The ERP server is not connected'))).catch((e) => on && setError(e.message)); return () => { on = false; }; }, [j.styleId]);
  const reject = d ? d.colors.reduce((a, c) => a + c.reject, 0) : 0, table = (name: string, rows: (Made & { id: string; order?: number | null })[], order = false) => rows.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>{name}</th>{order && <th>Order</th>}<th>Input</th><th>Sewn</th><th>Reject</th><th>On line</th>{order && <th>Left</th>}</tr></thead><tbody>
    {rows.map((r) => { const wip = r.input - r.sewn - r.reject; return <tr key={r.id}><td>{r.id}</td>{order && <td>{r.order ? fmtNum(r.order) : '—'}</td>}<td>{q(r.input)}</td><td>{q(r.sewn)}</td><td className={r.reject ? 'r' : ''}>{q(r.reject)}</td><td className={wip < 0 ? 'r' : ''}>{q(wip)}</td>{order && <td className={r.order && r.order > r.sewn ? 'r' : 'g'}>{r.order ? fmtNum(Math.max(0, r.order - r.sewn)) : '—'}</td>}</tr>; })}
  </tbody></table></div>;
  return (
    <SidePanel title={displayJobNo(j.jobNo, j.buyer)} onClose={onClose} extra={<>{canSew && <Button type="button" onClick={() => onEntry('SEW', j)}>+ Output</Button>}{canInput && <Button type="button" onClick={() => onEntry('INPUT', j)}>+ Input</Button>}<Button type="button" onClick={() => { window.location.href = `/jobs/${encodeURIComponent(j.jobNo)}`; }}>Job 360</Button></>}>
      <div className="fl-job fl-wide"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span><Status map={states} value={j.state} /></div>
      <Facts rows={[['Line plan', [j.lineName && `Line ${j.lineName}`, j.start && `${fmtDate(j.start)} to ${fmtDate(j.finish)}`].filter(Boolean).join(', ') || 'No line'], ['Ship date', fmtDate(j.ccd) || '—'], ['Started', fmtDate(j.started) || '—'], ['Sewing will end', j.state === 'DONE' ? 'Sewn' : j.state === 'LATE' ? <b style={{ color: 'var(--nos-balance)' }}>{fmtDate(j.forecast)}</b> : fmtDate(j.forecast) || '—'],
        ['Order', `${fmtNum(j.orderQty)} pcs`], ['Sewn', `${fmtNum(j.sewn)} pcs`], ['Target / day', j.dailyTarget ? `${fmtNum(j.dailyTarget)} pcs` : '—'], ['Output / day', j.rate ? `${fmtNum(j.rate)} pcs` : '—'], ['Behind the plan', j.behind ? <b style={{ color: 'var(--nos-balance)' }}>{fmtNum(j.behind)} pcs</b> : '—'], ['Ready for input', j.ready ? `${fmtNum(j.ready)} pcs` : '—'], ['Reject', reject ? `${pct(reject, j.sewn + reject)}%` : '—']]} />
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {d && <>{table('Colour', d.colors.map((c) => ({ ...c, id: c.color, order: c.orderQty })), true)}{table('Line', d.lines.map((l) => ({ ...l, id: l.line })))}
        {d.days.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Date</th><th>Input</th><th>Sewn</th><th>Reject</th></tr></thead><tbody>{d.days.slice(0, 14).map((x) => <tr key={x.date}><td>{fmtDate(x.date)}</td><td>{q(x.input)}</td><td>{q(x.sewn)}</td><td className={x.reject ? 'r' : ''}>{q(x.reject)}</td></tr>)}</tbody></table></div>}</>}
    </SidePanel>
  );
}
