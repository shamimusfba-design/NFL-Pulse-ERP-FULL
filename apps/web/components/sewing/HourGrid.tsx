'use client';
import { PageSheet } from '../ui/PageSheet';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { toneOf } from '../../lib/ie';
import { HourRow, sum, typedEntries } from '../../lib/sewing';
import { post } from '../fabric/kit';
import { Alert, Button } from '../ui';

const CLASS = { done: 'g', mid: 'a', due: 'r', '': '' };
/** All lines of a day in one sheet. Empty hours are typed like in Excel: Enter goes down, Tab goes right, one Save for everything. */
export default function HourGrid({ rows, date, normalHours, can, typed, setTyped, onSaved, onCell }: {
  rows: HourRow[]; date: string; normalHours: number; can: boolean; typed: Record<string, string>; setTyped: React.Dispatch<React.SetStateAction<Record<string, string>>>; onSaved: (text: string) => void; onCell: (ids: string[]) => void;
}) {
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<string[]>([]), [extra, setExtra] = useState(0);
  const last = Math.max(normalHours, ...rows.flatMap((r) => Object.keys(r.hours).map(Number)), ...Object.keys(typed).map((k) => Number(k.split('#')[1]) || 0)), hours = Array.from({ length: Math.min(16, last + extra) }, (_, i) => i + 1), loose = rows.some((r) => r.day);
  const list = useMemo(() => typedEntries(rows, typed, date), [rows, typed, date]), pieces = sum(list, (x) => x.entry.qty);
  const set = (k: string, v: string) => setTyped((t) => { const next = { ...t }; if (v) next[k] = v; else delete next[k]; return next; });
  const down = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault(); const same = [...e.currentTarget.closest('table')!.querySelectorAll<HTMLInputElement>(`input[data-c="${e.currentTarget.dataset.c}"]`)]; same[same.indexOf(e.currentTarget) + (e.key === 'ArrowUp' ? -1 : 1)]?.focus();
  };
  async function save() {
    setBusy(true); setErrors([]);
    const entries = list.map((x) => x.entry), named = (t: string) => t.replace(/^Row (\d+): /, (_m, n) => { const x = list[Number(n) - 1]; return `Line ${x.row.lineName}${x.entry.hour ? `, hour ${x.entry.hour}` : ''}. `; });
    try {
      const check = await post('/production/entries', { entries, dryRun: true });
      if (check.errors?.length) { setErrors(check.errors.map(named)); return; }
      const res = await post('/production/entries', { entries });
      setTyped({}); onSaved([`${fmtNum(pieces)} pcs saved on ${new Set(list.map((x) => x.row.key)).size} lines`, ...(res.warnings || []).slice(0, 3).map(named)].join('. '));
    } catch (e: any) { setErrors([e.message]); } finally { setBusy(false); }
  }
  const total = (h: number) => sum(rows, (r) => r.hours[h]?.qty || 0);
  if (!rows.length) return <div className="nos-empty">No line has pieces to sew. Enter the sewing input first.</div>;
  return <>
    {errors.length > 0 && <Alert tone="danger">{errors.slice(0, 8).map((e) => <div key={e}>{e}</div>)}{errors.length > 8 && <div>{errors.length - 8} more</div>}</Alert>}
    <PageSheet className="sw-sheet">
      <table>
        <thead><tr><th>Line</th><th>Job</th><th>Colour</th><th>On line</th><th>Target / h</th>{hours.map((h) => <th key={h}>{h}{h > normalHours ? '*' : ''}</th>)}{loose && <th>Day</th>}<th>Reject</th><th>Total</th></tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id} className={i && rows[i - 1].floor !== r.floor ? 'is-floor' : ''}>
          <td title={r.floor || ''}>{i && rows[i - 1].key === r.key ? '' : r.lineName}</td><td title={`${r.styleNo} · ${r.buyer}`}>{displayJobNo(r.jobNo, r.buyer)}</td><td title={r.color}>{r.color}</td><td>{fmtNum(r.wip)}</td><td>{r.perHour ? fmtNum(r.perHour) : '—'}</td>
          {hours.map((h) => { const c = r.hours[h], k = `${r.id}#${h}`, live = !!c && !c.ids.length && c.qty > 0; return <td key={h}>{c && !(live && can) ? <button type="button" className={CLASS[toneOf(r.perHour ? (c.qty / r.perHour) * 100 : null)]} disabled={!can || !c.ids.length} onClick={() => onCell(c.ids)}>{fmtNum(c.qty)}</button>
            : can ? <input data-c={h} type="text" inputMode="numeric" placeholder={live ? fmtNum(c!.qty) : undefined} title={live ? 'NFL Live' : undefined} aria-label={`Line ${r.lineName}, ${r.jobNo} ${r.color}, hour ${h}`} value={typed[k] || ''} onKeyDown={down} onChange={(e) => set(k, e.target.value.replace(/\D/g, '').slice(0, 6))} /> : '—'}</td>; })}
          {loose && <td>{r.day ? <button type="button" disabled={!can || !r.day.ids.length} onClick={() => onCell(r.day!.ids)}>{fmtNum(r.day.qty)}</button> : ''}</td>}
          <td>{can ? <span className="sw-reject">{r.reject ? <em>{fmtNum(r.reject)}</em> : null}<input data-c="R" type="text" inputMode="numeric" aria-label={`Line ${r.lineName}, ${r.jobNo} ${r.color}, reject`} value={typed[`${r.id}#R`] || ''} onKeyDown={down} onChange={(e) => set(`${r.id}#R`, e.target.value.replace(/\D/g, '').slice(0, 6))} /></span> : r.reject ? fmtNum(r.reject) : '—'}</td>
          <td><b>{fmtNum(r.total + sum(hours, (h) => { const v = Number(typed[`${r.id}#${h}`]) || 0; return v ? v - (r.hours[h]?.qty || 0) : 0; }))}</b></td>
        </tr>)}</tbody>
        <tfoot><tr><td>Total</td><td /><td /><td>{fmtNum(sum(rows, (r) => r.wip))}</td><td />{hours.map((h) => <td key={h}>{total(h) ? fmtNum(total(h)) : ''}</td>)}{loose && <td>{fmtNum(sum(rows, (r) => r.day?.qty || 0))}</td>}<td>{fmtNum(sum(rows, (r) => r.reject))}</td><td>{fmtNum(sum(rows, (r) => r.total) + pieces)}</td></tr></tfoot>
      </table>
    </PageSheet>
    {can && <div className="sw-save">
      <span>{list.length ? <><b>{fmtNum(pieces)}</b> pcs typed in {fmtNum(list.length)} {list.length === 1 ? 'entry' : 'entries'}</> : ''}</span>
      {hours.length < 16 && <Button size="sm" variant="quiet" onClick={() => setExtra(extra + 1)}>+ Overtime hour</Button>}
      {list.length > 0 && <Button size="sm" variant="quiet" disabled={busy} onClick={() => { setTyped({}); setErrors([]); }}>Clear</Button>}
      <Button variant="primary" disabled={busy || !list.length} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
    </div>}
  </>;
}
