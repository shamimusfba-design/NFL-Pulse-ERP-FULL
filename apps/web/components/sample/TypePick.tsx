import React, { useRef } from 'react';
import { useList } from '../../lib/list-store';

/** "Fit + PP": the sample types that are made together, ticked in one drop-down. The names come from Settings > Lists. */
export function TypePick({ value, onText, only }: { value: string; onText: (v: string) => void; /** just these, and the first one always stays */ only?: string[] }) {
  const box = useRef<HTMLDetailsElement>(null), on = value.split(' + ').filter(Boolean), all = useList('SAMPLE_TYPE', on), names = only || all;
  const turn = (t: string) => onText(names.filter((n) => (n === t ? !on.includes(n) : on.includes(n))).join(' + ')), close = () => { if (box.current) box.current.open = false; };
  return ( // no Field here: it is a <label>, and a tick box cannot sit in two labels
    <div className="fl-f">Sample type<details ref={box} className="sf-types" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) close(); }} onKeyDown={(e) => { if (e.key === 'Escape' && box.current?.open) { e.stopPropagation(); close(); box.current.querySelector('summary')?.focus(); } }}>
      <summary className="fl-input" aria-label="Sample type">{value || <span className="sd-none">Select</span>}</summary>
      <div tabIndex={-1}>{names.map((n) => <label key={n}><input type="checkbox" checked={on.includes(n)} disabled={!!only && n === only[0]} onChange={() => turn(n)} />{n}</label>)}</div>
    </details></div>
  );
}
