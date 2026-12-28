'use client';
/**
 * A text box with the values of a list from Settings > Lists. A name that is not in the list can be typed all the same, and who may
 * change the list adds it from here. Keys, as in every drop-down: Enter in the empty box (or F4) opens the list, the arrows go through it, Enter takes the marked value; closed, the arrows go on to the next box; typed text stays as it is.
 */
import { Check, ChevronDown, Plus } from 'lucide-react';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { addToList, oneOfEach, useList, useLoose, useMayChange } from '../../lib/list-store';
import { listKeyOf, ListKey } from '../../lib/lists';
import { placeAt } from './place';

const MOST = 100;
type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'list'> & {
  list: ListKey; onText: (v: string) => void;
  /** other names to offer; those in saved records come by themselves */ used?: (string | null | undefined)[];
  /** inside an entry sheet Enter does not open the list; it opens while typing or with F4 */ cell?: boolean;
};
export default function Choice({ list, used, value, onText, cell, className = '', disabled, readOnly, onPaste, ...rest }: Props) {
  const [open, setOpen] = useState(false), [asked, setAsked] = useState(false), inList = useList(list, used), typedBefore = useLoose(list, asked), values = useMemo(() => (typedBefore.length ? oneOfEach([...inList, ...typedBefore]) : inList), [inList, typedBefore]);
  const may = useMayChange(list), id = useId(), text = String(value ?? ''), typed = text.trim(), off = disabled || readOnly;
  const [all, setAll] = useState(true), [at, setAt] = useState(-1), [place, setPlace] = useState<React.CSSProperties>({}), [note, setNote] = useState('');
  const box = useRef<HTMLInputElement>(null), pop = useRef<HTMLDivElement>(null);
  const words = all ? [] : typed.toLowerCase().split(/\s+/).filter(Boolean), found = words.length ? values.filter((v) => words.every((w) => v.toLowerCase().includes(w))) : values, shown = found.slice(0, MOST);
  const add = may && typed && !inList.some((v) => listKeyOf(v) === listKeyOf(typed)), count = shown.length + (add ? 1 : 0), here = open && !off && (count > 0 || !!note);

  const show = () => { setAll(true); setNote(''); setAt(values.slice(0, MOST).findIndex((v) => v === typed)); setOpen(true); }, close = () => setOpen(false);
  const pick = (v: string) => { onText(v); close(); };
  // The name stays in the box whether or not the list could be saved.
  const save = async () => { try { await addToList(list, [typed]); close(); } catch (e: any) { setNote(e.message || 'Could not add it to the list'); } };
  const take = (i: number) => (i < shown.length ? pick(shown[i]) : void save());

  useLayoutEffect(() => {
    if (!here) return;
    const put = (e?: Event) => { if (box.current && !pop.current?.contains(e?.target as Node)) setPlace(placeAt(box.current)); }, away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(false); };
    put(); window.addEventListener('resize', put); window.addEventListener('scroll', put, true); // a phone scrolls the box into view while its keyboard opens
    document.addEventListener('mousedown', away); document.addEventListener('touchstart', away);
    return () => { window.removeEventListener('resize', put); window.removeEventListener('scroll', put, true); document.removeEventListener('mousedown', away); document.removeEventListener('touchstart', away); };
  }, [here]);
  useEffect(() => { if (here) pop.current?.querySelector('[data-at=true]')?.scrollIntoView({ block: 'nearest' }); }, [here, at]);

  const onKey = (e: React.KeyboardEvent) => {
    if (off) return;
    const way = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!here) { if (e.key === 'F4' || (e.key === 'Enter' && !typed && !cell && !e.ctrlKey && values.length)) { e.preventDefault(); show(); } return; }
    if (way) { e.preventDefault(); setAt((n) => (n < 0 ? (way > 0 ? 0 : count - 1) : (n + way + count) % count)); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Enter' && at >= 0 && at < count) { e.preventDefault(); take(at); }
    else if (e.key === 'Tab' || e.key === 'Enter') close();
  };
  return <>
    <span className="nos-choice">
      <input autoComplete="off" {...rest} ref={box} value={value} disabled={disabled} readOnly={readOnly} className={`fl-input ${className}`} role="combobox" aria-expanded={here} aria-controls={here ? id : undefined} aria-autocomplete="list" aria-activedescendant={here && at >= 0 ? `${id}${at}` : undefined}
        onPaste={onPaste} onChange={(e) => { onText(e.target.value); setAll(false); setNote(''); setAt(-1); setOpen(true); }} onClick={() => !off && (here ? close() : show())} onKeyDown={onKey} onFocus={(e) => { setAsked(true); rest.onFocus?.(e); }} onBlur={close} />
      {!off && <ChevronDown size={14} aria-hidden />}
    </span>
    {here && createPortal(
      <div ref={pop} id={id} className="flt-pop" style={place} onMouseDown={(e) => e.preventDefault()}>
        <div role="listbox" aria-label={rest['aria-label'] || 'Values'}>
          {shown.map((v, i) => <button type="button" role="option" tabIndex={-1} key={v} id={`${id}${i}`} aria-selected={v === typed} data-at={i === at} onMouseMove={() => i !== at && setAt(i)} onClick={(e) => { e.preventDefault(); pick(v); }}><span>{v}</span>{v === typed && <Check size={15} aria-hidden />}</button>)}
          {found.length > MOST && <p>{found.length - MOST} more, type to find them</p>}
          {add && <button type="button" role="option" tabIndex={-1} id={`${id}${shown.length}`} aria-selected={false} data-at={at === shown.length} className="nos-choice-add" onMouseMove={() => at !== shown.length && setAt(shown.length)} onClick={(e) => { e.preventDefault(); void save(); }}><span><Plus size={14} aria-hidden /> Add “{typed}” to the list</span></button>}
          {note && <p role="alert">{note}</p>}
        </div>
      </div>, document.body)}
  </>;
}
