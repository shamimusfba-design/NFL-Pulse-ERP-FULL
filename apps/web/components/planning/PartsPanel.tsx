'use client';
import { X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { describe, ITEM_PARTS, PartKind, PartRow } from '../../lib/garment-parts';
import { Facts, Field, LoadError, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Button, SkeletonTable } from '../ui';
import './planning.css';

export type PartWords = { items: string[]; parts: string[]; types: Record<PartKind, string[]> };
export type JobParts = { id: string; item: string; desc: string; type: string | null; colors: string[]; saved: boolean; by: string | null; at: string | null; /** the words of the T&A report */ text: string; rows: PartRow[] };
export type PartsData = { can: boolean; words: PartWords; jobs: JobParts[] };

const KIND: [PartKind, string][] = [['PRINT', 'Print'], ['EMB', 'Embroidery']], NEW: PartRow = { kind: 'PRINT', part: '', type: '', clr: null, colors: [], note: '' };
const flip = (l: string[], v: string) => (l.includes(v) ? l.filter((x) => x !== v) : [...l, v]);
/** A drop-down whose value may be a word that the list has no more. */
const keep = (list: string[], value: string) => (value && !list.includes(value) ? [...list, value] : list);

/** Item, description, and the print and embroidery by part of one job. Everything but the description is chosen from a list. */
export function PartsPanel({ styleId, title, onClose, onSaved }: { styleId: string; title: string; onClose: () => void; onSaved: (t: string) => void }) {
  const [data, setData] = useState<PartsData | null>(null), [error, setError] = useState(''), [item, setItem] = useState(''), [desc, setDesc] = useState(''), [rows, setRows] = useState<PartRow[]>([]);
  const load = useCallback(async () => {
    try { const d: PartsData = await api(`/planning/parts?style=${styleId}`), j = d?.jobs?.[0]; if (!j) throw new Error('The ERP server is not connected'); setData(d); setItem(j.item); setDesc(j.desc); setRows(j.rows); setError(''); } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const j = data?.jobs[0], words = data?.words, usual = (ITEM_PARTS[item] || []).filter((p) => words?.parts.includes(p) || rows.some((r) => r.part === p)), line = useMemo(() => describe(rows.filter((r) => r.part && r.type)), [rows]);
  if (!j || !words) return <SidePanel title={title} onClose={onClose}><div className="fl-wide">{error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={5} />}</div></SidePanel>;
  const set = (i: number, x: Partial<PartRow>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...x } : r))), open = rows.some((r) => !r.part || !r.type);
  const save = async () => { await post(`/planning/parts/${styleId}`, { item, desc, rows: rows.map((r) => ({ ...r, clr: r.clr || undefined })) }, 'PUT'); onSaved(`${title}: ${rows.length ? 'print and embroidery saved' : 'saved without print or embroidery'}`); };
  return (
    <SidePanel title={title} onClose={onClose} onSave={data.can ? save : undefined} disabled={!item || open} saveLabel={rows.length ? 'Save' : 'Save, no print or emb'}>
      <div className="fl-wide pt-form"><fieldset disabled={!data.can}>
        <div className="pt-head"><Field label="Item"><Pick required value={item} onText={setItem} empty="Select" options={keep(words.items, item)} /></Field><Field label="Item description"><Text maxLength={300} value={desc} onText={setDesc} /></Field></div>
        {j.text && <Facts rows={[['T&A report', j.text]]} />}
        {rows.map((r, i) => <section key={i} className="pt-row" aria-label={`Row ${i + 1}`}>
          <Field label="Print / emb"><Pick value={r.kind} onText={(kind) => set(i, { kind: kind as PartKind, type: '' })} options={KIND} /></Field>
          <Field label="Part"><select required className="fl-input" value={r.part} onChange={(e) => set(i, { part: e.target.value })}><option value="">Select</option>
            {usual.length > 0 && <optgroup label={item}>{usual.map((p) => <option key={p}>{p}</option>)}</optgroup>}
            <optgroup label="Other parts">{keep(words.parts, r.part).filter((p) => !usual.includes(p)).map((p) => <option key={p}>{p}</option>)}</optgroup>
          </select></Field>
          <Field label="Type"><Pick required value={r.type} onText={(type) => set(i, { type })} empty="Select" options={keep(words.types[r.kind], r.type)} /></Field>
          <Field label="No. of colours"><Num step={1} max={30} value={r.clr ?? ''} onText={(v) => set(i, { clr: Number(v) || null })} /></Field>
          <Field label="Description"><Text maxLength={200} value={r.note} onText={(note) => set(i, { note })} /></Field>
          {data.can && <Button type="button" size="sm" variant="quiet" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(rows.filter((_, k) => k !== i))}><X size={14} /></Button>}
          {j.colors.length > 1 && <div className="fl-chips" role="group" aria-label="Garment colours"><button type="button" aria-pressed={!r.colors.length} onClick={() => set(i, { colors: [] })}>All colours</button>{j.colors.map((c) => <button type="button" key={c} aria-pressed={r.colors.includes(c)} onClick={() => set(i, { colors: flip(r.colors, c) })}>{c}</button>)}</div>}
        </section>)}
        {data.can && <Button type="button" size="sm" onClick={() => setRows([...rows, { ...NEW, ...(rows.length ? { kind: rows[rows.length - 1].kind, colors: rows[rows.length - 1].colors } : {}) }])}>+ Print or emb</Button>}
      </fieldset>
      {(line || j.saved) && <Facts rows={[['Result', line], ['Saved', j.saved && [j.by, fmtDate(j.at)].filter(Boolean).join(', ')]]} />}</div>
    </SidePanel>
  );
}
