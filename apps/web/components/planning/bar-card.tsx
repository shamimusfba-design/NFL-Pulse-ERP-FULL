'use client';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../ui';

type At<T> = { id: string; row: T; box: DOMRect; el: HTMLElement };
/** A job bar on every plan: one click shows its card, a double click opens the panel for changing it. With the keys: Enter, and Enter again; Down goes into the card. */
export function useBarCard<T>(change: (row: T) => void) {
  const [card, setCard] = useState<At<T> | null>(null), timer = useRef(0), now = useRef(card), act = useRef(change); now.current = card; act.current = change;
  const close = () => { window.clearTimeout(timer.current); setCard(null); };
  const open = () => { const c = now.current; close(); if (c) act.current(c.row); };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!card) return;
    const mine = (t: EventTarget | null) => t instanceof Node && (card.el.contains(t) || !!(t as Element).closest?.('.gantt-card'));
    const away = (e: Event) => { if (!mine(e.target)) setCard(null); }, key = (e: KeyboardEvent) => {
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Escape') { stop(); setCard(null); card.el.focus({ preventScroll: true }); return; }
      // From the bar, Down or Tab goes into the card; there the arrows stay between its buttons.
      const all = [...document.querySelectorAll<HTMLElement>('.gantt-card button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement), way = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (document.activeElement === card.el ? e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) : i >= 0 && way) { stop(); all[Math.max(0, Math.min(all.length - 1, i < 0 ? 0 : i + way))]?.focus(); }
    };
    document.addEventListener('pointerdown', away, true); document.addEventListener('focusin', away); document.addEventListener('scroll', away, true); document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('focusin', away); document.removeEventListener('scroll', away, true); document.removeEventListener('keydown', key, true); };
  }, [card]);
  const click = (e: React.MouseEvent<HTMLElement>, id: string, row: T) => {
    const el = e.currentTarget, show = () => setCard({ id, row, el, box: el.getBoundingClientRect() }); window.clearTimeout(timer.current); el.focus({ preventScroll: true });
    if (e.detail > 1 || (!e.detail && now.current?.id === id)) { setCard(null); act.current(row); }
    else if (!e.detail) show();
    // A click waits a moment, so that a double click does not show the card first.
    else timer.current = window.setTimeout(show, 250);
  };
  /** Enter held down must not run through the card into the panel. */
  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); };
  const shut = () => { const c = now.current; close(); c?.el.focus({ preventScroll: true }); };
  return { card, close: shut, open, click, onKeyDown };
}

/** The card beside the bar, never outside the screen. */
export function CardBox({ box, label, onClose, onChange, changeText = 'Change', children }: { box: DOMRect; label: string; onClose: () => void; onChange?: () => void; changeText?: string; children: React.ReactNode }) {
  const { clientWidth: wide, clientHeight: high } = document.documentElement, up = box.bottom > high / 2, room = (up ? box.top : high - box.bottom) - 14;
  return <div className="gantt-card" role="dialog" aria-label={label} style={{ left: Math.max(8, Math.min(box.left, wide - 388)), maxHeight: Math.max(160, room), ...(up ? { top: box.top - 6, transform: 'translateY(-100%)' } : { top: box.bottom + 6 }) }}>
    {children}
    <footer>{onChange && <Button size="sm" variant="primary" onClick={onChange}>{changeText}</Button>}<Button size="sm" onClick={onClose}>Close</Button></footer>
  </div>;
}
