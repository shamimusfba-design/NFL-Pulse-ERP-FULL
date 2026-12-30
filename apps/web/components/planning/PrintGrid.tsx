'use client';
import { X } from 'lucide-react';
import React, { useRef, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { coloursIn, copyTo, type Grid, type Kind, type Line, namesOf, typesIn } from '../../lib/print-grid';
import { focusBox } from '../shell/keyboard';
import { Num, Pick, Text } from '../fabric/kit';
import { Button } from '../ui';

const keep = (list: string[], value: string) => (value && !list.includes(value) ? [...list, value] : list);

/** Print and embroidery as a sheet: garment colours above, a line for every part, a column for every print type in use, the number of print colours in the cells. */
export function PrintGrid({ grid, onGrid, colours, qty = {}, item, usual, words, can }: { grid: Grid; onGrid: (g: Grid) => void; colours: string[]; qty?: Record<string, number>; item: string; /** where this item usually has print */ usual: string[]; words: { parts: string[]; types: Record<'PRINT' | 'EMB', string[]> }; can: boolean }) {
  const names = namesOf(colours), [at, setAt] = useState(names[0]), c = names.includes(at) ? at : names[0], lines = grid[c] || [], box = useRef<HTMLDivElement>(null);
  /** A column stays while the page is open, also when its last figure is taken out. */
  const [own, setOwn] = useState<string[]>(() => typesIn(grid, words.types.PRINT)), used = typesIn(grid, words.types.PRINT), cols = [...own, ...used.filter((t) => !own.includes(t))];
  const put = (next: Line[]) => onGrid({ ...grid, [c]: next }), set = (i: number, x: Partial<Line>) => put(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const go = (what: string) => setTimeout(() => { const el = box.current?.querySelector<HTMLElement>(what); if (el) focusBox(el); }, 30);
  const cell = (i: number, type: string, text: string) => { const v = text.replace(/[^\d?]/g, ''), rest = lines[i].print.filter((t) => t.type !== type), to: Kind[] = v === '' ? [] : [{ type, clr: /\d/.test(v) ? Math.min(30, Math.max(1, parseInt(v.replace(/\?/g, ''), 10))) : null }], pos = lines[i].print.findIndex((t) => t.type === type); set(i, { print: pos < 0 ? [...rest, ...to] : lines[i].print.flatMap((t) => (t.type === type ? to : [t])) }); };
  const rename = (to: string) => { if (!to) return; setOwn(cols.flatMap((t) => (t === '' ? (cols.includes(to) ? [] : [to]) : [t]))); go(`[data-cell="${Math.max(0, lines.findIndex((l) => l.print.some((t) => !t.type)))}-${to}"]`); onGrid(Object.fromEntries(Object.entries(grid).map(([k, l]) => [k, l.map((x) => ({ ...x, print: x.print.flatMap((t) => (t.type ? [t] : x.print.some((y) => y.type === to) ? [] : [{ ...t, type: to }])) }))]))); };
  const parts = (value: string) => <>{usual.length > 0 && <optgroup label={item}>{usual.map((p) => <option key={p}>{p}</option>)}</optgroup>}<optgroup label="Other parts">{keep(words.parts, value).filter((p) => !usual.includes(p)).map((p) => <option key={p}>{p}</option>)}</optgroup></>;
  /** Enter goes on to the next cell, as in a sheet; the arrows work as everywhere. */
  const next = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key !== 'Enter' || e.ctrlKey) return; e.preventDefault(); const all = [...box.current!.querySelectorAll<HTMLElement>('[data-cell]')], to = all[all.indexOf(e.currentTarget) + 1]; if (to) focusBox(to); };
  return <div className="pg" ref={box}>
    {names.length > 1 && <div className="fl-chips" role="group" aria-label="Garment colours">{names.map((n) => <button key={n} type="button" aria-pressed={n === c} onClick={() => setAt(n)}>{n}{!!qty[n] && <small>{fmtNum(qty[n])} pcs</small>}{(grid[n] || []).length > 0 && <em>{grid[n].length}</em>}</button>)}</div>}
    <div className="ap-scroll" data-no-export><table className="pg-tab"><thead hidden={!lines.length}><tr><th>Part</th>
      {cols.map((t) => <th key={t || 'open'}>{t ? <>{t}{can && !used.includes(t) && <button type="button" className="pg-x" aria-label={`Remove ${t}`} onClick={() => setOwn(cols.filter((x) => x !== t))}><X size={12} /></button>}</> : <Pick required aria-label="Print type" value="" onText={rename} empty="Print type" options={words.types.PRINT.filter((x) => !cols.includes(x))} />}</th>)}
      {lines.length > 0 && <><th>Print colours</th><th>Embroidery</th><th>Pcs</th><th>Description</th><th /></>}
    </tr></thead><tbody>
      {lines.map((l, i) => { const name = `${c} ${l.part || `line ${i + 1}`}`.trim(); return <tr key={i}>
        <td><select required className="fl-input" aria-label={`Part, line ${i + 1}`} value={l.part} onChange={(e) => set(i, { part: e.target.value })}><option value="">Select part</option>{parts(l.part)}</select></td>
        {cols.map((t) => { const x = l.print.find((y) => y.type === t); return <td key={t || 'open'}><input className="fl-input pg-n" type="text" inputMode="numeric" data-cell={`${i}-${t}`} aria-label={`${name}, ${t || 'print'}, print colours`} title={x && x.clr === null ? 'Number of print colours not given' : undefined} value={x ? (x.clr ?? '?') : ''} onChange={(e) => cell(i, t, e.target.value)} onKeyDown={next} /></td>; })}
        <td><b>{coloursIn(l) || ''}</b></td>
        <td><div className="pg-emb">{[...l.emb, ...(can ? [null] : [])].map((t, k) => <span key={k}><Pick aria-label={`${name}, embroidery ${k + 1}`} className={`fl-input${t ? '' : ' pg-add'}`} required={!!t} value={t?.type || ''} onText={(v) => set(i, { emb: t ? l.emb.flatMap((y, n) => (n !== k ? [y] : v ? [{ ...y, type: v }] : [])) : [...l.emb, { type: v, clr: null }] })} empty={t ? (t.type ? 'No embroidery' : 'Embroidery type') : '+ Emb'} options={keep(words.types.EMB, t?.type || '').filter((x) => x === t?.type || !l.emb.some((y) => y.type === x))} />{t && <Num className="pg-n" step={1} max={30} placeholder="Clr" aria-label={`${name}, colours of embroidery ${k + 1}`} value={t.clr ?? ''} onText={(v) => set(i, { emb: l.emb.map((y, n) => (n === k ? { ...y, clr: Number(v) || null } : y)) })} />}</span>)}</div></td>
        <td><Num className="pg-q" step={1} max={10_000_000} placeholder={qty[c] ? fmtNum(qty[c]) : 'All'} aria-label={`${name}, pcs`} value={l.pcs ?? ''} onText={(v) => set(i, { pcs: Number(v) || null })} /></td>
        <td><Text maxLength={200} aria-label={`${name}, description`} value={l.note} onText={(note) => set(i, { note })} /></td>
        <td>{can && <Button type="button" size="sm" variant="quiet" aria-label={`Remove ${name}`} onClick={() => { put(lines.filter((_, k) => k !== i)); go('.pg-part'); }}><X size={14} /></Button>}</td>
      </tr>; })}
      {can && <tr><td><select className="fl-input pg-add pg-part" aria-label="Add a part" value="" onChange={(e) => { const part = e.target.value; if (!part) return; /* a line that waits for its part gets it */ const open = lines.findIndex((l) => !l.part), at = open < 0 ? lines.length : open; put(open < 0 ? [...lines, { part, note: '', pcs: null, print: [], emb: [] }] : lines.map((l, k) => (k === open ? { ...l, part } : l))); go(cols.includes('') ? 'thead select' : !cols.length ? '.pg-foot .pg-add' : `[data-cell="${at}-${cols[0]}"]`); }}><option value="">+ Part</option>{parts('')}</select></td>{lines.length > 0 && <td colSpan={cols.length + 5} style={{ textAlign: 'left' }}><span className="pg-foot">{!cols.includes('') && <Pick className="fl-input pg-add" aria-label="Add a print type" value="" onText={(t) => { setOwn([...cols, t]); go(`[data-cell="0-${t}"]`); }} empty="+ Print type" options={words.types.PRINT.filter((x) => !cols.includes(x))} />}{names.length > 1 && <Button type="button" size="sm" onClick={() => onGrid(copyTo(grid, c))}>Copy to all colours</Button>}</span></td>}</tr>}
    </tbody></table></div>
  </div>;
}
