'use client';
/**
 * The one filter list of the ERP. It takes the same children as a <select>, so any filter can use it:
 *   <FilterSelect aria-label="Buyer" value={buyer} onChange={(e) => setBuyer(e.target.value)}><option value="">All buyers</option>…
 * The option with the value '' or 'ALL' means "no filter". Closed it shows the name, and the chosen value with a cross to take it away.
 */
import { Check, ChevronDown, Search, X } from 'lucide-react';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Option = { value: string; text: string; group?: string; disabled?: boolean };
type Props = { 'aria-label'?: string; value: string | number; onChange: (e: { target: { value: string } }) => void; children: React.ReactNode; className?: string; title?: string; disabled?: boolean };

const textOf = (n: React.ReactNode): string => (Array.isArray(n) ? n.map(textOf).join('') : n === null || n === undefined || typeof n === 'boolean' ? '' : React.isValidElement(n) ? textOf((n.props as any).children) : String(n));
function optionsOf(children: React.ReactNode, group?: string): Option[] {
  return React.Children.toArray(children).flatMap((c): Option[] => {
    if (!React.isValidElement(c)) return [];
    const p = c.props as any;
    if (c.type === 'option') { const text = textOf(p.children); return [{ value: String(p.value ?? text), text, group, disabled: p.disabled }]; }
    return optionsOf(p.children, c.type === 'optgroup' ? p.label : group);
  });
}
const isAny = (o: Option) => o.value === '' || o.value === 'ALL';
const SEARCH_FROM = 9, GAP = 4;

export default function FilterSelect({ value, onChange, children, className = '', title, disabled, 'aria-label': name }: Props) {
  const options = useMemo(() => optionsOf(children), [children]);
  const any = options.find(isAny), chosen = options.find((o) => o.value === String(value)), on = Boolean(any && chosen && chosen !== any);
  const [open, setOpen] = useState(false), [q, setQ] = useState(''), [at, setAt] = useState(0), [place, setPlace] = useState<React.CSSProperties>({});
  const wrap = useRef<HTMLSpanElement>(null), pop = useRef<HTMLDivElement>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length ? options.filter((o) => !isAny(o) && words.every((w) => o.text.toLowerCase().includes(w))) : options;

  const show = () => { setQ(''); setAt(Math.max(0, options.findIndex((o) => o.value === String(value)))); setOpen(true); };
  const close = (back = true) => { setOpen(false); if (back) wrap.current?.querySelector('button')?.focus({ preventScroll: true }); };
  const pick = (o: Option) => { if (o.disabled) return; close(); if (o.value !== String(value)) onChange({ target: { value: o.value } }); };

  useLayoutEffect(() => {
    if (!open) return;
    const put = () => {
      const r = wrap.current?.getBoundingClientRect(); if (!r) return;
      const width = Math.min(Math.max(r.width, 220), window.innerWidth - 16), below = window.innerHeight - r.bottom - GAP - 8, up = below < 240 && r.top > below;
      setPlace({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width, maxHeight: Math.min(380, up ? r.top - GAP - 8 : below), ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }) });
    };
    put();
    const el = pop.current; (el?.querySelector<HTMLElement>(window.matchMedia('(pointer:fine)').matches ? 'input' : 'none') || el)?.focus({ preventScroll: true });
    el?.querySelector('[data-at=true]')?.scrollIntoView({ block: 'nearest' });
    const away = (e: Event) => { const t = e.target as Node; if (!wrap.current?.contains(t) && !pop.current?.contains(t)) close(false); };
    window.addEventListener('resize', put); window.addEventListener('scroll', away, true); document.addEventListener('mousedown', away); document.addEventListener('touchstart', away);
    return () => { window.removeEventListener('resize', put); window.removeEventListener('scroll', away, true); document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close();
    else if (e.key === 'Enter' && shown[at]) { e.preventDefault(); pick(shown[at]); }
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && shown.length) {
      e.preventDefault(); const n = (at + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length;
      setAt(n); pop.current?.querySelectorAll('[role=option]')[n]?.scrollIntoView({ block: 'nearest' });
    }
  };
  const label = name || any?.text || '';
  return (
    <span ref={wrap} className={`flt ${on ? 'is-on' : ''} ${open ? 'is-open' : ''} ${className}`}>
      <button type="button" className="flt-btn" disabled={disabled} title={title} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${chosen?.text ?? ''}`} onClick={() => (open ? close() : show())} onKeyDown={(e) => { if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); show(); } }}>
        {any && <span>{label}</span>}{(on || !any) && <b>{chosen?.text ?? ''}</b>}{!on && <ChevronDown size={14} aria-hidden />}
      </button>
      {on && <button type="button" className="flt-x" aria-label={`Clear ${label}`} title={`Clear ${label}`} onClick={() => any && pick(any)}><X size={14} aria-hidden /></button>}
      {open && createPortal(
        <div ref={pop} className="flt-pop" style={place} tabIndex={-1} onKeyDown={onKey}>
          {options.length >= SEARCH_FROM && <label className="flt-q"><Search size={14} aria-hidden /><input value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder={`Search ${label.includes('&') ? label : label.toLowerCase()}`} aria-label={`Search ${label}`} /></label>}
          <div role="listbox" aria-label={label}>
            {shown.map((o, i) => (
              <React.Fragment key={o.value}>
                {o.group && o.group !== shown[i - 1]?.group && <h4>{o.group}</h4>}
                <button type="button" role="option" aria-selected={o.value === String(value)} data-at={i === at} disabled={o.disabled} onMouseMove={() => i !== at && setAt(i)} onClick={() => pick(o)}><span>{o.text}</span>{o.value === String(value) && <Check size={15} aria-hidden />}</button>
              </React.Fragment>
            ))}
            {!shown.length && <p>Nothing found</p>}
          </div>
        </div>, document.body)}
    </span>
  );
}
