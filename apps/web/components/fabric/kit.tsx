'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { focusFirst } from '../shell/keyboard';
import { fmtDate } from '../../lib/format';
import { label as own } from '../../lib/labels';
import { Alert, Badge, Button, FilterSelect, useUnsaved } from '../ui';
import '../production/production.css';
import './fabric.css';

/** Small shared parts of the yarn → finished fabric screens. */
export const N = (v: unknown) => Number(v) || 0;
export const kg = (v: unknown) => Math.round(N(v)).toLocaleString('en-US');
export const day = (v: unknown) => (v ? String(v).slice(0, 10) : '');
export type Tone = 'blue' | 'green' | 'amber' | 'red';
export const TONE: Record<Tone, 'info' | 'done' | 'mid' | 'balance'> = { blue: 'info', green: 'done', amber: 'mid', red: 'balance' };
export type StatusMap = Record<string, [label: string, tone: Tone | null]>;
export const statusText = (map: StatusMap, v: string | null | undefined) => (v ? own(map[v]?.[0] ?? v) : '');
export function Status({ map, value }: { map: StatusMap; value: string | null | undefined }) {
  if (!value) return null;
  const [label, tone] = map[value] || [value, null];
  return <Badge tone={tone ? TONE[tone] : 'quiet'}>{own(label)}</Badge>;
}

export type Kpi = { label: string; value: number | string; unit?: string; tone: Tone; /** the key of the button that lists what this card counts */ pick?: string };
/** With `onPick` (useCross) a click on a card that has a `pick` filters the page. */
export function Kpis({ items, picked = '', onPick }: { items: Kpi[]; picked?: string; onPick?: (key: string) => void }) {
  const one = items.some((k) => k.pick && k.pick === picked);
  return <div className="fl-kpis">{items.map((k) => { const pick = k.pick, on = one && pick === picked, look = `fl-kpi fl-${k.tone}${one && !on ? ' is-pale' : ''}`, body = <><span>{own(k.label)}</span><strong data-fx-count>{typeof k.value === 'number' ? kg(k.value) : k.value}</strong>{k.unit && <small>{k.unit}</small>}</>; return pick && onPick ? <button key={k.label} type="button" aria-pressed={on} className={look} onClick={() => onPick(pick)}>{body}</button> : <div key={k.label} className={look}>{body}</div>; })}</div>;
}
export function Tabs<T extends string>({ items, value, onChange }: { items: [T, string, number?][]; value: T; onChange: (v: T) => void }) {
  return <div className="fl-seg fb-tabs">{items.map(([id, label, count]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{own(label)}{count ? <em>{count}</em> : null}</button>)}</div>;
}
export function Tools({ children }: { children: React.ReactNode }) { return <div className="nos-cmdbar fl-bar" style={{ margin: 0, padding: 0 }}>{children}</div>; }
export function Field({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) { return <label className={`fl-f${wide ? ' fl-wide' : ''}`}>{own(label)}{children}</label>; }
type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { onText: (v: string) => void };
export function Text({ onText, className = '', ...p }: InputProps) { return <input {...p} data-date={p.type === 'date' && p.value ? fmtDate(String(p.value)) : undefined} className={`fl-input ${p.type === 'number' ? 'fl-num ' : ''}${className}`} onWheel={(e) => p.type === 'number' && e.currentTarget.blur()} onChange={(e) => onText(e.target.value)} />; }
export function Num(p: InputProps) { return <Text type="number" min={0} step="any" inputMode="decimal" {...p} />; }
export function Pick({ value, onText, options, empty, ...p }: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & { onText: (v: string) => void; options: (string | [string, string])[]; empty?: string }) {
  return <select className="fl-input" {...p} value={value} onChange={(e) => onText(e.target.value)}>{empty !== undefined && <option value="">{empty}</option>}{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</select>;
}
/** The same list for the bar above a page: it looks and works like every other filter. */
export function PickList({ value, onText, options, empty, 'aria-label': label }: { value: string; onText: (v: string) => void; options: (string | [string, string])[]; empty?: string; 'aria-label': string }) {
  return <FilterSelect aria-label={label} value={value} onChange={(e) => onText(e.target.value)}>{empty !== undefined && <option value="">{empty}</option>}{options.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return <option key={v} value={v}>{l}</option>; })}</FilterSelect>;
}
export function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return <dl className="fb-facts fl-wide">{rows.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false).map(([k, v]) => <div key={k}><dt>{own(k)}</dt><dd>{v}</dd></div>)}</dl>;
}

/** Right-side panel with one Save. onSave may throw: the message is shown and everything typed stays. */
export function SidePanel({ title, children, onClose, onSave, saveLabel = 'Save', disabled, extra, tone = 'primary' }: {
  title: string; children: React.ReactNode; onClose: () => void; onSave?: () => Promise<unknown>; saveLabel?: string; disabled?: boolean; extra?: React.ReactNode; tone?: 'primary' | 'danger';
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { leave, clean, watch, ask } = useUnsaved(onClose, !!onSave), body = useRef<HTMLDivElement>(null), [before] = useState(() => document.activeElement as HTMLElement | null);
  // The cursor starts in the first box, and goes back to the row that opened the panel.
  useEffect(() => { focusFirst(body.current); return () => before?.focus?.({ preventScroll: true }); }, [before]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!onSave || busy) return;
    setBusy(true); setError('');
    try { await onSave(); clean(); } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(false); }
  }
  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <form className="fl-panel" onSubmit={submit} {...watch} role="dialog" aria-modal="true" aria-label={title}>
        <header><h2>{title}</h2><Button type="button" variant="quiet" size="sm" aria-label="Close" onClick={leave}>✕</Button></header>
        <div className="body" ref={body}>{children}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}</div>
        <footer>{ask || <>{extra}<span style={{ flex: 1 }} /><Button type="button" onClick={leave}>Close</Button>{onSave && <Button type="submit" variant={tone} disabled={busy || disabled}>{busy ? 'Saving…' : saveLabel}</Button>}</>}</footer>
      </form>
    </div>
  );
}

/** Loads several lists together. A reload keeps the old rows on screen until the new ones arrive. */
export function useLists<T extends Record<string, string>>(paths: T) {
  const ref = useRef(paths), asked = useRef(0), address = Object.values(paths).join(' '); // a changed address, such as another factory, is read again
  ref.current = paths;
  const [data, setData] = useState<Partial<Record<keyof T, any>>>({});
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const n = ++asked.current; // a slow answer for an older address is dropped
    try {
      const keys = Object.keys(ref.current) as (keyof T)[];
      const res = await Promise.all(keys.map((k) => api(ref.current[k])));
      // Hosting without the ERP server answers with a page or a sample reply.
      if (res.some((r) => !r || (!Array.isArray(r) && ((typeof r.message === 'string' && r.message.trimStart().startsWith('<')) || (r.status === 'ok' && r.path))))) throw new Error('The ERP server is not connected');
      if (n !== asked.current) return;
      setData(Object.fromEntries(keys.map((k, i) => [k, res[i]])) as any); setError(''); setReady(true);
    } catch (e: any) { if (n === asked.current) setError(e.message || 'The ERP server is not connected'); }
  }, []);
  useEffect(() => { load(); }, [load, address]);
  return { data, ready, error, load };
}
export const LoadError = ({ error, retry }: { error: string; retry: () => void }) => (error ? <Alert tone="danger" action={<Button size="sm" onClick={retry}>Retry</Button>}>{error}</Alert> : null);
export const post = (path: string, body: unknown = {}, method = 'POST') => api(path, { method, body: JSON.stringify(body) });

type Slices = Record<string, { version: number; data: any }>;
/** Greige, dyeing and finished fabric desks: report lines plus versioned working records. A save sends only the records that changed. */
export function useDesk<L>(base: string) {
  const [boot, setBoot] = useState<{ user: { uiRoles: string[] }; asOf: string; lines: L; jobs?: Record<string, { ship?: string; mr?: string }>; sms?: Record<string, string>; machines?: any[] } | null>(null);
  const [state, setState] = useState<Slices>({});
  const [error, setError] = useState('');
  /** The last answer as text, and when it came */
  const last = useRef({ text: '', at: new Date() });
  const load = useCallback(async () => {
    try {
      const b = await api(`${base}/bootstrap`);
      if (!b?.state) throw new Error('The ERP server is not connected');
      const text = JSON.stringify(b); setError('');
      if (text !== last.current.text) { setBoot(b); setState(b.state); } // nothing new: a TV does not draw its board again
      last.current = { text, at: new Date() };
    } catch (e: any) { setError(e.message); }
  }, [base]);
  useEffect(() => { load(); }, [load]);
  const latest = useRef(state); latest.current = state;
  const save = useCallback(async (change: (s: Record<string, any>) => Record<string, any>) => {
    // Always work on what the server has now, so two people on the same desk do not block each other.
    const fresh: Slices = (await api(`${base}/state`)).state;
    const next = change(Object.fromEntries(Object.entries(fresh).map(([k, v]) => [k, v.data])));
    const res = await post(`${base}/state`, { slices: Object.fromEntries(Object.entries(next).map(([k, data]) => [k, { version: fresh[k].version, data }])) }, 'PUT');
    for (const [k, data] of Object.entries(next)) fresh[k] = { version: res.versions[k], data };
    setState(fresh);
  }, [base]);
  const s = (k: string) => latest.current[k]?.data;
  return { boot, state, s, save, error, load, loadedAt: last.current.at, can: (...roles: string[]) => roles.some((r) => boot?.user.uiRoles.includes(r)) };
}
export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
/** 7 → "GR-0007" */
export const docNo = (prefix: string, seq: number) => `${prefix}-${String(seq).padStart(4, '0')}`;

/** Search box over long lists of job / colour lines. */
export function LinePicker<T>({ rows, value, onPick, text, sub, id, label = 'Job / colour' }: { rows: T[]; value: T | null; onPick: (r: T | null) => void; text: (r: T) => string; sub: (r: T) => string; id: (r: T) => string; label?: string }) {
  const [q, setQ] = useState('');
  if (value) return <div className="fl-job fl-wide"><span><b>{text(value)}</b><br />{sub(value)}</span><Button type="button" size="sm" onClick={() => { onPick(null); setQ(''); }}>Change</Button></div>;
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: T[] = [];
  for (const r of rows) { const t = `${text(r)} ${sub(r)}`.toLowerCase(); if (words.every((w) => t.includes(w))) hits.push(r); if (hits.length === 40) break; }
  return (
    <div className="fl-f fl-wide">{label}
      <input type="search" className="fl-input" autoFocus aria-label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
      <div className="fl-hits">{hits.map((r) => <button type="button" key={id(r)} onClick={() => onPick(r)}><b>{text(r)}</b><span>{sub(r)}</span></button>)}{!hits.length && <button type="button" disabled>Nothing found</button>}</div>
    </div>
  );
}
