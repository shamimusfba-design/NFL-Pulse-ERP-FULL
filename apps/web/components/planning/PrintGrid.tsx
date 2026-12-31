'use client';
import { X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { coloursIn, copyTo, type Grid, type Line, nameType, namesOf } from '../../lib/print-grid';
import { focusBox } from '../shell/keyboard';
import { Num, Pick, Text } from '../fabric/kit';
import { Button } from '../ui';

const keep = (list: string[], value: string) => (value && !list.includes(value) ? [...list, value] : list);
type Side = 'print' | 'emb';
const WORDS = { print: { kind: 'PRINT', name: 'print', add: '+ Print', none: 'No print', open: 'Print type' }, emb: { kind: 'EMB', name: 'embroidery', add: '+ Emb', none: 'No embroidery', open: 'Embroidery type' } } as const;

/** Print and embroidery as a sheet: garment colours above, one line for every part with its prints and its embroidery side by side. A second print of a part goes into the same line. */
export function PrintGrid({ grid, onGrid, colours, qty = {}, item, usual, words, can }: { grid: Grid; onGrid: (g: Grid) => void; colours: string[]; qty?: Record<string, number>; item: string; /** where this item usually has print */ usual: string[]; words: { parts: string[]; types: Record<'PRINT' | 'EMB', string[]> }; can: boolean }) {
  const names = namesOf(colours), [at, setAt] = useState(names[0]), c = names.includes(at) ? at : names[0], lines = grid[c] || [], box = useRef<HTMLDivElement>(null);
  const put = (next: Line[]) => onGrid({ ...grid, [c]: next }), set = (i: number, x: Partial<Line>) => put(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const go = (what: string) => setTimeout(() => { const el = box.current?.querySelector<HTMLElement>(what); if (el) focusBox(el); }, 30);
  const parts = (value: string) => <>{usual.length > 0 && <optgroup label={item}>{usual.map((p) => <option key={p}>{p}</option>)}</optgroup>}<optgroup label="Other parts">{keep(words.parts, value).filter((p) => !usual.includes(p)).map((p) => <option key={p}>{p}</option>)}</optgroup></>;
  /** Enter goes on to the next box of the sheet; the arrows work as everywhere. */
  const next = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key !== 'Enter' || e.ctrlKey) return; e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>('tbody :is(input,select)')], to = all[all.indexOf(e.currentTarget) + 1]; if (to) focusBox(to); };
  const choose = (i: number, side: Side, k: number, type: string) => {
    const l = lines[i], t = l[side][k];
    if (!type) set(i, { [side]: l[side].filter((_, n) => n !== k) });
    else if (t && !t.type) onGrid(nameType(grid, side, l.part, type));
    else set(i, { [side]: t ? l[side].map((y, n) => (n === k ? { ...y, type } : y)) : [...l[side], { type, clr: null }] });
    go(type ? `[data-cell="${i}-${side}-${k}"]` : `[data-add="${i}-${side}"]`);
  };
  /** The colours of each artwork, 1 to 30, beside its type. */
  const colourBoxes = (name: string, i: number, side: Side) => <div className="pg-clrs">{lines[i][side].map((t, k) => <Num key={k} className="pg-n" step={1} min={1} max={30} placeholder="Clr" data-cell={`${i}-${side}-${k}`} aria-label={`${name}, colours of ${WORDS[side].name} ${k + 1}`} value={t.clr ?? ''} onText={(v) => set(i, { [side]: lines[i][side].map((y, n) => (n === k ? { ...y, clr: Math.min(30, Math.trunc(Number(v))) || null } : y)) })} onKeyDown={next} />)}</div>;
  const types = (name: string, i: number, side: Side) => { const l = lines[i][side], w = WORDS[side]; return <div className="pg-kinds">{[...l, ...(can ? [null] : [])].map((t, k) => <Pick key={k} data-add={t ? undefined : `${i}-${side}`} aria-label={`${name}, ${t ? '' : 'add '}${w.name} ${k + 1}`} className={`fl-input${t ? '' : l.length ? ' pg-add pg-more' : ' pg-add'}`} required={!!t} value={t?.type || ''} onText={(v) => choose(i, side, k, v)} empty={t ? (t.type ? w.none : w.open) : l.length ? '+' : w.add} options={keep(words.types[w.kind], t?.type || '').filter((x) => x === t?.type || !l.some((y) => y.type === x))} />)}</div>; };
  return <div className="pg" ref={box}>
    {names.length > 1 && <div className="fl-chips" role="group" aria-label="Garment colours">{names.map((n) => <button key={n} type="button" aria-pressed={n === c} onClick={() => setAt(n)}>{n}{!!qty[n] && <small>{fmtNum(qty[n])} pcs</small>}{(grid[n] || []).length > 0 && <em>{grid[n].length}</em>}</button>)}</div>}
    {can && <div className="pg-top"><select className="fl-input pg-add pg-part" aria-label="Add a part" value="" onChange={(e) => { const part = e.target.value; if (!part) return; /* a line that waits for its part gets it */ const open = lines.findIndex((l) => !l.part), at = open < 0 ? lines.length : open; put(open < 0 ? [...lines, { part, note: '', pcs: null, print: [], emb: [] }] : lines.map((l, k) => (k === open ? { ...l, part } : l))); go(`[data-add="${at}-print"]`); }}><option value="">+ Part</option>{parts('')}</select>
      {names.length > 1 && lines.length > 0 && <Button type="button" size="sm" onClick={() => onGrid(copyTo(grid, c))}>Copy to all colours</Button>}</div>}
    {lines.length > 0 && <div className="ap-scroll" data-no-export><table className="pg-tab"><thead><tr><th>Part</th><th>Print type</th><th>Colours</th><th>Embroidery</th><th>Colours</th><th>Pcs</th><th>Description</th><th /></tr></thead><tbody>
      {lines.map((l, i) => { const name = `${c} ${l.part || `line ${i + 1}`}`.trim(); return <tr key={i}>
        <td><select required className="fl-input" aria-label={`Part, line ${i + 1}`} value={l.part} onChange={(e) => set(i, { part: e.target.value })}><option value="">Select part</option>{parts(l.part)}</select></td>
        <td>{types(name, i, 'print')}</td>
        <td>{colourBoxes(name, i, 'print')}{l.print.length > 1 && <small>Total <b>{coloursIn(l)}</b></small>}</td>
        <td>{types(name, i, 'emb')}</td>
        <td>{colourBoxes(name, i, 'emb')}</td>
        <td><Num className="pg-q" step={1} max={10_000_000} placeholder={qty[c] ? fmtNum(qty[c]) : 'All'} aria-label={`${name}, pcs`} value={l.pcs ?? ''} onText={(v) => set(i, { pcs: Number(v) || null })} /></td>
        <td><Text maxLength={200} aria-label={`${name}, description`} value={l.note} onText={(note) => set(i, { note })} /></td>
        <td>{can && <Button type="button" size="sm" variant="quiet" aria-label={`Remove ${name}`} onClick={() => { put(lines.filter((_, k) => k !== i)); go('.pg-part'); }}><X size={14} /></Button>}</td>
      </tr>; })}
    </tbody></table></div>}
  </div>;
}
