'use client';
import React, { useCallback, useRef, useState } from 'react';
import { fmtDay } from '../../lib/format';
import { label } from '../../lib/labels';
import { ColourView, completionOf, resultOf, scaleOf, TA_STATE, TaRow, TaState, taState, wordOf } from '../../lib/tna-view';
import { useFxScope } from '../fx';
import { Card, EmptyState } from '../ui';
import { Anchor, StepPopup, Waiting } from './StepPopup';
import './order-completion.css';

type Tab = 'ta' | 'production' | 'sewing' | 'fabric' | 'quality' | 'materials';
/** The view of Job 360 that holds the entries of a section. */
const VIEW: Record<string, Tab> = { yarn: 'fabric', yarnDyeing: 'fabric', knitting: 'fabric', dyeing: 'fabric', aop: 'fabric', trims: 'materials', cutting: 'production', printing: 'production', stone: 'production', embroidery: 'production', sewing: 'sewing', garmentWash: 'production', finishing: 'production', preFinal: 'quality', final: 'quality', exFactory: 'production' };
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const next = (d: string) => new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10), days = (a: string | null, b: string | null) => (a && b && a !== b ? `${fmtDay(a)} to ${fmtDay(b)}` : fmtDay(a || b || ''));

/** One job as a staircase: the sections downwards, time to the right, the finished part in every bar. A bar stands on the T&A days, or on the real days where the T&A has none; the thin line under it is what really happened, red from the day the T&A was over. */
export function OrderCompletion({ title, rows, today, colours, waiting, onOpen }: { title: string; rows: TaRow[]; today: string; colours: (r: TaRow) => ColourView | null; waiting: (r: TaRow) => Waiting; onOpen: (tab: Tab) => void }) {
  const fx = useFxScope(), s = scaleOf(rows, today), [pop, setPop] = useState<{ key: string; at: Anchor; pinned: boolean } | null>(null), wait = useRef(0);
  const close = useCallback(() => setPop(null), []);
  if (!s) return <Card title={title}><EmptyState title="No T&A and no entry for this job yet" /></Card>;
  const day = 100 / s.days, span = (a: string, b: string) => ({ left: `${s.at(a)}%`, width: `${Math.max(day, s.at(b) - s.at(a) + day)}%` }), order = (a: string, b: string) => (a < b ? [a, b] : [b, a]) as [string, string];
  const states = rows.map((r) => taState(r, today)), used = (Object.keys(TA_STATE) as TaState[]).filter((k) => states.includes(k)), open = rows.find((r) => r.key === pop?.key);
  // The pop-up stands at the bar of the row, not at the middle of the page.
  const show = (el: HTMLElement, key: string, pinned: boolean) => { const r = el.getBoundingClientRect(), b = (el.querySelector('.bar,.mile,.oc-word') || el).getBoundingClientRect(); setPop({ key, pinned, at: { x: b.left + b.width / 2, top: r.top, bottom: r.bottom } }); };
  const over = (e: React.PointerEvent<HTMLElement>, key: string) => { if (e.pointerType !== 'mouse' || pop?.pinned) return; const el = e.currentTarget; window.clearTimeout(wait.current); wait.current = window.setTimeout(() => show(el, key, false), pop ? 0 : 120); };
  const out = () => { window.clearTimeout(wait.current); setPop((p) => (p?.pinned ? p : null)); };
  return (
    <Card title={title}>
      <div className="oc" ref={fx.ref} data-fx={fx['data-fx']} data-fx-ignore="">
        <div className="oc-key">{used.map((k) => <span key={k}><i className={`is-${k}`} />{label(TA_STATE[k])}</span>)}<span><i className="ta" />{label('T&A')}</span><span><i className="act" />{label('Actual')}</span><span><i className="act over" />{label('After T&A')}</span></div>
        <div className="oc-row oc-top"><b>{label('Process')}</b><span className="ta">{label('T&A')}</span><span className="real">{label('Actual')}</span><span className="res">{label('Result')}</span><div>{s.months.map((m) => <span key={m.day} className="mon" style={{ left: `${m.left}%`, width: `${m.width}%` }}>{m.width > 7 && MONTH[Number(m.day.slice(5, 7)) - 1]}{m.width > 24 && <small> {m.day.slice(0, 4)}</small>}</span>)}{s.ticks.map((t) => <span key={t} className="tick" style={{ left: `${s.at(t) + day / 2}%` }}>{Number(t.slice(8))}</span>)}</div></div>
        <div className="oc-rows" onPointerLeave={out}>
          {rows.map((r, i) => {
            const st = states[i], from = r.actualStart || r.actualEnd, to = r.actualEnd || (r.actualStart && !r.done ? today : r.actualStart), real = from && to ? order(from, to) : null, plan = r.start && r.end ? order(r.start, r.end) : null;
            // Without T&A days the bar stands on the real ones.
            const bar = plan || (!r.end && !r.start ? real : null), mile = bar ? null : r.end || r.start, pct = completionOf(r), text = pct === null ? wordOf(r) : `${pct}%`, at = mile ? s.at(mile) + day / 2 : 0, res = resultOf(r, today);
            const inTime: [string, string] | null = real && (!r.end || real[0] <= r.end) ? [real[0], r.end && real[1] > r.end ? r.end : real[1]] : null, past: [string, string] | null = real && r.end && real[1] > r.end ? [real[0] > r.end ? real[0] : next(r.end), real[1]] : null;
            const planned = r.end || r.start ? days(r.start, r.end) : '', done = from ? (r.actualEnd ? days(r.actualStart, r.actualEnd) : r.done ? fmtDay(from) : `${fmtDay(from)} to today`) : '';
            return <button type="button" key={r.key} className={`oc-row is-${st}`} aria-haspopup="dialog" aria-label={`${r.label}: ${label(res.text)}${pct === null ? '' : `, ${pct}%`}`} onPointerEnter={(e) => over(e, r.key)} onClick={(e) => { window.clearTimeout(wait.current); show(e.currentTarget, r.key, true); }}>
              <b>{r.label}</b><span className="ta">{planned && r.byCcd ? <><small>CCD </small>{planned}</> : planned}</span><span className="real">{done}</span><span className={`res t-${res.tone || 'none'}`}>{label(res.text)}</span><div>
              {bar && <span className="bar" style={span(...bar)}><em>{text}</em><i style={{ clipPath: `inset(0 ${100 - (pct ?? 0)}% 0 0)`, '--fx-i': i } as React.CSSProperties}><em>{text}</em></i></span>}
              {!bar && !mile && <em className="oc-word no-day">{text}</em>}
              {mile && <><span className="mile" style={{ left: `${at}%` }} /><em className="oc-word" style={at > 72 ? { right: `calc(${100 - at}% + 11px)` } : { left: `calc(${at}% + 11px)` }}>{text}</em></>}
              {bar !== real && inTime && <span className="act" style={span(...inTime)} />}{bar !== real && past && <span className="act over" style={span(...past)} />}
            </div></button>;
          })}
          {s.today !== null && <div className="oc-now"><div><span style={{ left: `${s.today}%` }}><small style={{ transform: `translateX(-${s.today}%)` }}>Today {fmtDay(today)}</small></span></div></div>}
        </div>
      </div>
      {pop && open && <StepPopup row={open} colours={colours(open)} waiting={waiting(open)} today={today} at={pop.at} pinned={pop.pinned} onClose={close} onOpen={() => { close(); onOpen(VIEW[open.key] || 'ta'); }} />}
    </Card>
  );
}
