'use client';
import { X } from 'lucide-react';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmtDate, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { ColourView, completionOf, resultOf, TaRow } from '../../lib/tna-view';
import { Button } from '../ui';

export type Anchor = { x: number; top: number; bottom: number };
export type Waiting = { name: string; text: string }[];
const span = (a: string | null, b: string | null) => (a && b && a !== b ? `${fmtDate(a)} to ${fmtDate(b)}` : fmtDate(a || b || ''));

/** One section of the order completion chart, opened: its days, its quantity and where every colour stands. Under the mouse it only shows; a click or a tap keeps it open. */
export function StepPopup({ row: r, colours, waiting, today, at, pinned, onClose, onOpen }: { row: TaRow; colours: ColourView | null; /** items the step still waits for, where it is not counted by colour */ waiting: Waiting; today: string; at: Anchor; pinned: boolean; onClose: () => void; onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null), [place, setPlace] = useState<React.CSSProperties>({ visibility: 'hidden', left: 0, top: 0 });
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    if (window.innerWidth <= 760) return setPlace({ left: 8, right: 8, bottom: 8, maxHeight: '70vh' });
    const { width, height } = el.getBoundingClientRect(), below = window.innerHeight - at.bottom - 12, up = height > below && at.top > below;
    setPlace({ left: Math.max(8, Math.min(at.x - width / 2, window.innerWidth - width - 8)), maxHeight: Math.max(160, up ? at.top - 12 : below), ...(up ? { bottom: window.innerHeight - at.top + 4 } : { top: at.bottom + 4 }) });
  }, [at, r.key]);
  useEffect(() => {
    if (!pinned) return;
    const before = document.activeElement as HTMLElement | null; box.current?.querySelector('button')?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }, out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    window.addEventListener('keydown', key); window.addEventListener('pointerdown', out);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', out); before?.focus?.({ preventScroll: true }); };
  }, [pinned, onClose]);
  const res = resultOf(r, today), pct = completionOf(r), q = r.qty, sum = (f: (i: number) => number) => fmtNum(colours!.rows.reduce((a, _, i) => a + f(i), 0)), more = colours?.rows.some((x) => x.more.length);
  const from = r.actualStart || r.actualEnd, facts: [string, React.ReactNode][] = [[r.byCcd ? 'CCD' : 'T&A', span(r.start, r.end)], ['First plan', r.first && fmtDate(r.first)], ['Actual', from && (r.actualEnd ? span(r.actualStart, r.actualEnd) : `${fmtDate(from)} to today`)], ['Quantity', q && (q.made > 0 || !r.done) && `${fmtNum(q.made)} of ${fmtNum(q.need)} ${q.unit}`], ['Reason', r.reason], ['Outside', r.outside], ['Note', !r.done && r.note]];
  return createPortal(
    <div ref={box} data-no-export="" className={`oc-pop${pinned ? ' is-pinned' : ''}`} role={pinned ? 'dialog' : 'tooltip'} aria-label={r.label} style={place}>
      <header><b>{r.label}</b>{pct !== null && <span>{pct}%</span>}<em className={`t-${res.tone || 'none'}`}>{label(res.text)}</em>{pinned && <><Button size="sm" onClick={onOpen}>Details</Button><Button size="sm" variant="quiet" aria-label="Close" onClick={onClose}><X size={16} /></Button></>}</header>
      <dl>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd>{v}</dd></div>)}</dl>
      {colours && <table><thead><tr><th>{label('Colour')}</th><th>{label('Order')}{colours.unit === 'kg' && ' (kg)'}</th>{colours.heads.map((h) => <th key={h}>{label(h)}</th>)}<th>{label('Balance')}</th><th className="pct">%</th><th>{label('Present Status')}</th></tr></thead>
        <tbody>{colours.rows.map((x) => <tr key={x.color}><td>{x.color}</td><td>{fmtNum(Math.round(x.need))}</td>{x.cells.map((n, i) => <td key={i}>{n ? fmtNum(Math.round(n)) : ''}</td>)}<td className={x.left && x.tone !== 'done' ? 't-late' : undefined}>{x.left ? fmtNum(x.left) : ''}</td><td className="pct">{x.pct === null ? '' : `${x.pct}%`}</td><td className={`t-${x.tone || 'none'}`}>{label(x.word)}{more && x.more.length > 0 && <small className="t-late">{x.more.join(', ')}</small>}</td></tr>)}</tbody>
        {colours.rows.length > 1 && <tfoot><tr><td>{label('Total')}</td><td>{sum((i) => Math.round(colours.rows[i].need))}</td>{colours.heads.map((h, k) => <td key={h}>{sum((i) => Math.round(colours.rows[i].cells[k]))}</td>)}<td>{sum((i) => colours.rows[i].left)}</td><td className="pct" /><td /></tr></tfoot>}</table>}
      {waiting.length > 0 && <table><tbody>{waiting.map((w, i) => <tr key={i}><td>{w.name}</td><td className="t-late">{w.text}</td></tr>)}</tbody></table>}
    </div>, document.body);
}
