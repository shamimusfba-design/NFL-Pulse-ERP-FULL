'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { Line, paperLines, scaleOf, TA_STATE, TaRow, TaState, taState, totalDays, wordOf } from '../../lib/tna-view';
import { LoadError } from '../fabric/kit';
import { useFxScope } from '../fx';
import { Badge, Button, EmptyState } from '../ui';
import './tna-popup.css';

type Ta = { today: string; jobNo: string; buyer: string; styleNo: string; qty: number; item: string | null; print: string | null; fabric: string | null; fabricKg: number | null; issued: string | null; poReceived: string | null; taStatus: string | null; pos: { no: string; qty: number; date: string | null }[]; rows: TaRow[] };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const date = (d: string | null) => (d ? fmtDate(d) : '');

/** The T&A of one job over the page: the graph, and under it the planned days beside the real ones. To look at only. */
export function TnaPopup({ styleId, onClose }: { styleId: string; onClose: () => void }) {
  const [d, setD] = useState<Ta | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { try { const x = await api(`/merch/bulk/jobs/${styleId}/ta`); if (!Array.isArray(x?.rows)) throw new Error('The ERP server is not connected'); setD(x); setError(''); } catch (e: any) { setError(e.message); } }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc); }, [onClose]);
  useEffect(() => () => before?.focus?.({ preventScroll: true }), [before]);
  return (
    <div className="tp-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="tp" role="dialog" aria-modal="true" aria-label="T&A">
        <header><h2>T&A{d && ` · ${displayJobNo(d.jobNo, d.buyer)} · ${d.styleNo}`}</h2>{d?.taStatus === 'APPROVED' && <Badge tone="done">Approved</Badge>}<span className="sp" /><Button variant="quiet" size="sm" aria-label="Close" autoFocus onClick={onClose}><X size={18} /></Button></header>
        <div className="tp-body"><LoadError error={error} retry={load} />{d ? <Body d={d} /> : !error && <p className="tp-wait">Loading</p>}</div>
      </section>
    </div>
  );
}

function Body({ d }: { d: Ta }) {
  const lines = paperLines(d.rows), total = totalDays(d.rows), real = d.pos.filter((p) => p.no && !/^IMPORT/.test(p.no));
  if (!d.rows.length) return <EmptyState title="No T&A is made for this job yet" />;
  const facts: [string, React.ReactNode][] = [['Issued', date(d.issued)], ['PO received', date(d.poReceived)], ['Order qty', `${fmtNum(d.qty)} pcs`], ['Ship date', date(d.pos.map((p) => p.date).filter(Boolean).sort()[0] || null)], ['Fabric', d.fabricKg ? `${fmtNum(Math.round(d.fabricKg))} kg` : ''], ['Print / Emb', d.print], ['Garment', d.item], ['Fabric description', d.fabric], ['PO', real.map((p) => `${p.no} (${fmtNum(p.qty)} pcs, ${date(p.date)})`).join(', ')]];
  return <><Gantt lines={lines} today={d.today} />
    <Dates lines={lines} today={d.today} total={total} />
    <dl className="tp-facts">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd>{v}</dd></div>)}</dl></>;
}

function Gantt({ lines, today }: { lines: Line[]; today: string }) {
  const fx = useFxScope(), shown = lines.filter((l) => l.start || l.end || l.actualStart || l.actualEnd), s = scaleOf(shown, today);
  if (!s) return null;
  const day = 100 / s.days, span = (a: string, b: string) => ({ left: `${s.at(a)}%`, width: `${Math.max(day, s.at(b) - s.at(a) + day)}%` });
  return (
    <div className="tp-chart" ref={fx.ref} data-fx={fx['data-fx']} data-fx-ignore="">
      <div className="tp-key">{(Object.keys(TA_STATE) as TaState[]).map((k) => <span key={k}><i className={`is-${k}`} />{label(TA_STATE[k])}</span>)}<span><i className="act" />{label('Actual')}</span></div>
      <div className="tp-row tp-top"><b /><div>{s.months.map((m) => <span key={m.day} className="mon" style={{ left: `${m.left}%`, width: `${m.width}%` }}>{m.width > 5 && `${MONTH[Number(m.day.slice(5, 7)) - 1]}${m.width > 24 ? ` ${m.day.slice(0, 4)}` : ''}`}</span>)}{s.ticks.map((t) => <span key={t} className="tick" style={{ left: `${s.at(t) + day / 2}%` }}>{Number(t.slice(8))}</span>)}</div></div>
      <div className="tp-rows">
        {shown.map((l, i) => {
          const st = taState(l, today), a = l.start || l.end, from = l.actualStart || l.actualEnd, to = l.actualEnd || (l.actualStart && !l.done ? today : l.actualStart), end = [l.end, to].filter(Boolean).sort().pop()!;
          const tip = `${l.name}: ${label(TA_STATE[st])}${l.pct !== null && !l.done ? ` ${l.pct}%` : ''}${a ? `, T&A ${l.start ? `${fmtDate(l.start)} to ` : ''}${date(l.end)}` : ''}${from ? `, actual ${fmtDate(from)}${l.actualEnd && l.actualEnd !== from ? ` to ${fmtDate(l.actualEnd)}` : ''}` : ''}`;
          return <div key={l.key} className={`tp-row is-${st}`} title={tip}><b>{l.name}</b><div>
            {a && (l.start && l.end ? <span className="bar" style={span(l.start < l.end ? l.start : l.end, l.end)}><i className="fx-hbar" style={{ width: `${l.pct ?? 0}%`, '--fx-i': i } as React.CSSProperties} /></span> : <span className="mile" style={{ left: `${s.at(l.end || l.start!) + day / 2}%` }} />)}
            {from && to && <span className="act" style={span(from, to < from ? from : to)} />}
            <em style={{ left: `calc(${s.at(end) + day}% + 6px)` }}>{l.done ? '✓' : l.pct ? `${l.pct}%` : ''}</em>
          </div></div>;
        })}
        {s.today !== null && <div className="tp-now"><div><span style={{ left: `${s.today}%` }}><small>Today {fmtDay(today)}</small></span></div></div>}
      </div>
    </div>
  );
}

/** The steps this job does not need stand together in one line, so that the table stays short. */
function Dates({ lines, today, total }: { lines: Line[]; today: string; total: number | null }) {
  const has = (l: Line) => l.start || l.end || l.actualStart || l.actualEnd || l.days !== null, shown = lines.filter(has), not = lines.filter((l) => !has(l) && l.key !== 'slack'), reasons = shown.some((l) => l.reason || l.outside), n = (v: number) => (v ? fmtNum(v) : '0');
  return <div className="tp-scroll"><table className="tp-table"><thead>
    <tr><th rowSpan={2} className="l">{label('Activity / Work')}</th><th colSpan={3} className="g">{label('T&A')}</th><th colSpan={2} className="g">{label('Actual')}</th><th rowSpan={2} className="g">{label('Late (days)')}</th><th colSpan={4} className="g">{label('Quantity')} {fmtDay(today)}</th><th rowSpan={2} className="g">{label('Status')}</th>{reasons && <th rowSpan={2}>{label('Reason')}</th>}</tr>
    <tr><th className="g">{label('Start')}</th><th>{label('End')}</th><th>{label('Days')}</th><th className="g">{label('Start')}</th><th>{label('End')}</th><th className="g">{label('Order')}</th><th>{label('Production')}</th><th>{label('Balance')}</th><th>%</th></tr>
  </thead><tbody>{shown.map((l) => {
    // Finished because a later step is finished, but never entered itself: the quantity is not known
    const st = taState(l, today), late = l.late, q = l.qty, known = q && (q.made > 0 || !l.done), left = q ? Math.max(0, q.need - q.made) : 0;
    return <tr key={l.key} className={`is-${st}`}><td className="l">{l.name}</td><td className="g">{date(l.start)}</td><td title={l.first ? `First plan ${fmtDate(l.first)}` : undefined}>{date(l.end)}</td><td>{l.days ?? ''}</td>
      <td className="g">{date(l.actualStart)}</td><td>{date(l.actualEnd)}</td><td className={late > 0 ? 'g bad' : late < 0 ? 'g good' : 'g'}>{late > 0 ? `+${late}` : late || ''}</td>
      <td className="g">{q && <>{n(q.need)}{q.unit === 'kg' && <small> kg</small>}</>}</td><td>{known && n(q.made)}</td><td className={left && !l.done ? 'bad' : undefined}>{known && n(left)}</td><td>{l.pct !== null && (q || !l.done) ? `${l.pct}%` : ''}</td>
      <td className="g">{l.key !== 'slack' && <span className="st">{label(wordOf(l))}</span>}</td>{reasons && <td>{[l.reason, l.outside].filter(Boolean).join(', ')}</td>}</tr>;
  })}</tbody><tfoot>{total !== null && <tr><td className="l">{label('Total Production Time')}</td><td className="g" colSpan={2} /><td>{total}</td><td className="g" colSpan={reasons ? 9 : 8} /></tr>}</tfoot></table>
    {not.length > 0 && <p className="tp-not">{label('Not in this T&A')}: {not.map((l) => l.name).join(', ')}</p>}</div>;
}
