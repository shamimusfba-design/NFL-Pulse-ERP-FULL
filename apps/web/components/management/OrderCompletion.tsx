'use client';
import React from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { completionOf, scaleOf, TA_STATE, TaRow, TaState, taState, wordOf } from '../../lib/tna-view';
import { useFxScope } from '../fx';
import { Card, EmptyState } from '../ui';
import './order-completion.css';

type Tab = 'ta' | 'production' | 'sewing' | 'fabric' | 'quality' | 'materials';
/** The view of Job 360 that holds the entries of a section. */
const VIEW: Record<string, Tab> = { yarn: 'fabric', yarnDyeing: 'fabric', knitting: 'fabric', dyeing: 'fabric', aop: 'fabric', trims: 'materials', cutting: 'production', printing: 'production', stone: 'production', embroidery: 'production', sewing: 'sewing', garmentWash: 'production', finishing: 'production', preFinal: 'quality', final: 'quality', exFactory: 'production' };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One job as a staircase: the sections downwards, time to the right, the finished part in every bar. A bar stands on the T&A days, or on the real days where the T&A has none; the thin line under it is what really happened. */
export function OrderCompletion({ title, rows, today, onOpen }: { title: string; rows: TaRow[]; today: string; onOpen: (tab: Tab) => void }) {
  const fx = useFxScope(), s = scaleOf(rows, today);
  if (!s) return <Card title={title}><EmptyState title="No T&A and no entry for this job yet" /></Card>;
  const day = 100 / s.days, span = (a: string, b: string) => ({ left: `${s.at(a)}%`, width: `${Math.max(day, s.at(b) - s.at(a) + day)}%` }), order = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];
  const states = rows.map((r) => taState(r, today)), used = (Object.keys(TA_STATE) as TaState[]).filter((k) => states.includes(k));
  return (
    <Card title={title}>
      <div className="oc" ref={fx.ref} data-fx={fx['data-fx']} data-fx-ignore="">
        <div className="oc-key">{used.map((k) => <span key={k}><i className={`is-${k}`} />{label(TA_STATE[k])}</span>)}<span><i className="act" />{label('Actual')}</span></div>
        <div className="oc-row oc-top"><b /><div>{s.months.map((m) => <span key={m.day} className="mon" style={{ left: `${m.left}%`, width: `${m.width}%` }}>{m.width > 7 && MONTH[Number(m.day.slice(5, 7)) - 1]}{m.width > 24 && <small> {m.day.slice(0, 4)}</small>}</span>)}{s.ticks.map((t) => <span key={t} className="tick" style={{ left: `${s.at(t) + day / 2}%` }}>{Number(t.slice(8))}</span>)}</div></div>
        <div className="oc-rows">
          {rows.map((r, i) => {
            const st = states[i], from = r.actualStart || r.actualEnd, to = r.actualEnd || (r.actualStart && !r.done ? today : r.actualStart), real = from && to ? order(from, to) : null, plan = r.start && r.end ? order(r.start, r.end) : null;
            // Without T&A days the bar stands on the real ones.
            const bar = plan || (!r.end && !r.start ? real : null), mile = bar ? null : r.end || r.start, pct = completionOf(r), text = pct === null ? wordOf(r) : `${pct}%`, at = mile ? s.at(mile) + day / 2 : 0;
            const tip = [`${r.label}: ${label(wordOf(r) || TA_STATE[st])}`, r.qty && (r.qty.made > 0 || !r.done) && `${fmtNum(r.qty.made)} of ${fmtNum(r.qty.need)} ${r.qty.unit}`, r.end && `T&A ${r.start ? `${fmtDate(r.start)} to ` : ''}${fmtDate(r.end)}`, from && `Actual ${fmtDate(from)}${r.actualEnd && r.actualEnd !== from ? ` to ${fmtDate(r.actualEnd)}` : ''}`, r.late > 0 && `${r.late} days late`].filter(Boolean).join(' · ');
            return <button type="button" key={r.key} className={`oc-row is-${st}`} title={tip} aria-label={tip} onClick={() => onOpen(VIEW[r.key] || 'ta')}><b>{r.label}</b><div>
              {bar && <span className="bar" style={span(...bar)}><em>{text}</em><i style={{ clipPath: `inset(0 ${100 - (pct ?? 0)}% 0 0)`, '--fx-i': i } as React.CSSProperties}><em>{text}</em></i></span>}
              {!bar && !mile && <em className="oc-word no-day">{text}</em>}
              {mile && <><span className="mile" style={{ left: `${at}%` }} /><em className="oc-word" style={at > 72 ? { right: `calc(${100 - at}% + 11px)` } : { left: `calc(${at}% + 11px)` }}>{text}</em></>}
              {real && bar !== real && <span className="act" style={span(...real)} />}
            </div></button>;
          })}
          {s.today !== null && <div className="oc-now"><div><span style={{ left: `${s.today}%` }}><small style={{ transform: `translateX(-${s.today}%)` }}>Today {fmtDay(today)}</small></span></div></div>}
        </div>
      </div>
    </Card>
  );
}
