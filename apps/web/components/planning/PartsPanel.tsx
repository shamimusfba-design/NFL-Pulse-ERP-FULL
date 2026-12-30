'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { describe, ITEM_PARTS, type PartKind, type PartRow, PROCESSES } from '../../lib/garment-parts';
import { type Grid, toGrid, toRows } from '../../lib/print-grid';
import { Facts, Field, LoadError, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Button, SkeletonTable } from '../ui';
import { PrintGrid } from './PrintGrid';
import './planning.css';

export type PartWords = { items: string[]; parts: string[]; types: Record<PartKind, string[]> };
export type JobParts = { id: string; item: string; desc: string; type: string | null; colors: string[]; /** pieces of every colour */ qty?: Record<string, number>; saved: boolean; by: string | null; at: string | null; /** the words of the T&A report */ text: string; rows: PartRow[]; processes?: string[] };
export type PartsData = { can: boolean; words: PartWords; jobs: JobParts[] };

const flip = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
/** A drop-down whose value may be a word that the list has no more. */
const keep = (list: string[], value: string) => (value && !list.includes(value) ? [...list, value] : list);

/** Item, description, and the print and embroidery by part of one job; with `steps` its processes too. Everything but the description is chosen from a list. */
export function usePartsForm(styleId: string, steps = false) {
  const [data, setData] = useState<PartsData | null>(null), [error, setError] = useState(''), [item, setItem] = useState(''), [desc, setDesc] = useState(''), [grid, setGrid] = useState<Grid>({}), [on, setOn] = useState<string[]>([]);
  const load = useCallback(async () => {
    try { const d: PartsData = await api(`/planning/parts?style=${styleId}`), j = d?.jobs?.[0]; if (!j) throw new Error('The ERP server is not connected'); setData(d); setItem(j.item); setDesc(j.desc); setGrid(toGrid(j.rows, j.colors, j.qty)); setOn(j.processes || []); setError(''); } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const j = data?.jobs[0], rows = useMemo(() => toRows(grid, j?.colors || []), [grid, j]), was = useMemo(() => JSON.stringify(j ? toRows(toGrid(j.rows, j.colors, j.qty), j.colors) : []), [j]), words = data?.words, usual = (ITEM_PARTS[item] || []).filter((p) => words?.parts.includes(p) || rows.some((r) => r.part === p)), line = useMemo(() => describe(rows.filter((r) => r.part && r.type)), [rows]);
  /** a line without its part or without any type */ const open = Object.values(grid).flat().some((l) => !l.part || !(l.print.length + l.emb.length) || [...l.print, ...l.emb].some((t) => !t.type));
  const save = async () => { await post(`/planning/parts/${styleId}`, { item, desc, rows: rows.map((r) => ({ ...r, clr: r.clr || undefined, pcs: r.pcs || undefined })), ...(steps ? { processes: on } : {}) }, 'PUT'); await load(); };
  /** The T&A stands on these: other steps need other days. */
  const stepped = !!j && (JSON.stringify([...on].sort()) !== JSON.stringify([...(j.processes || [])].sort()) || line !== describe(JSON.parse(was)));
  return {
    can: !!data?.can, rows, ready: !!j && !!item && !open, dirty: !!j && (!j.saved || stepped || item !== j.item || desc !== j.desc || JSON.stringify(rows) !== was), stepped, save, /** what still has to be chosen */ missing: j ? [!item && 'Item', open && 'Part and type of the print or embroidery'].filter(Boolean).join(', ') : '',
    view: !j || !words ? (error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={5} />) : <div className="pt-form"><fieldset disabled={!data!.can}>
      <div className="pt-head"><Field label="Item"><Pick required value={item} onText={setItem} empty="Select" options={keep(words.items, item)} /></Field><Field label="Item description"><Text maxLength={300} value={desc} onText={setDesc} /></Field></div>
      {j.text && <Facts rows={[['T&A report', j.text]]} />}
      <PrintGrid key={`${styleId}${j.at}`} grid={grid} onGrid={setGrid} colours={j.colors} qty={j.qty} item={item} usual={usual} words={words} can={data!.can} />
      {steps && <div><h3>Extra processes</h3><div className="fl-chips" role="group" aria-label="Extra processes">{PROCESSES.map(([k, name]) => <button type="button" key={k} aria-pressed={on.includes(k)} onClick={() => setOn(flip(on, k))}>{name}</button>)}</div></div>}
    </fieldset>
    {j.saved && <Facts rows={[['Saved', j.saved && [j.by, fmtDate(j.at)].filter(Boolean).join(', ')]]} />}</div>,
  };
}
export function PartsPanel({ styleId, title, onClose, onSaved }: { styleId: string; title: string; onClose: () => void; onSaved: (t: string) => void }) {
  const f = usePartsForm(styleId), save = async () => { await f.save(); onSaved(`${title}: ${f.rows.length ? 'print and embroidery saved' : 'saved without print or embroidery'}`); };
  return <SidePanel title={title} onClose={onClose} onSave={f.can ? save : undefined} disabled={!f.ready} saveLabel={f.rows.length ? 'Save' : 'Save, no print or emb'}><div className="fl-wide">{f.view}</div></SidePanel>;
}
