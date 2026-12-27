/** The lists as this browser knows them. The server keeps them; the copy here fills a drop-down at once, also on pages without a server. */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { listKeyOf, ListKey, LISTS, listValues } from './lists';

type Known = { values: Record<ListKey, string[]>; /** the lists this user may change; BUYER too */ can: string[] };
const KEY = 'nos-lists', START: Known = { values: Object.fromEntries(Object.keys(LISTS).map((k) => [k, listValues(k, [])])), can: [] };
let known = START, read = false;
const listeners = new Set<() => void>();
const clean = (v: any): Known => ({ values: { ...START.values, ...Object.fromEntries(Object.entries(v?.values || {}).filter((x): x is [string, string[]] => Array.isArray(x[1]))) }, can: Array.isArray(v?.can) ? v.can : [] });
function current() {
  if (!read && typeof window !== 'undefined') { read = true; try { const v = localStorage.getItem(KEY); if (v) known = clean(JSON.parse(v)); } catch { /* storage is off */ } }
  return known;
}
export function keepLists(v: unknown) {
  const next = clean(v); if (JSON.stringify(next) === JSON.stringify(current())) return;
  known = next; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage is off */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; }, onServer = () => START;

/** Sorted names without doubles: of two spellings the first one stays. */
export const oneOfEach = (names: (string | null | undefined)[]) => { const seen = new Set<string>(); return names.map((n) => String(n || '').trim()).filter((n) => { const k = n && listKeyOf(n); return !!k && !seen.has(k) && !!seen.add(k); }); };
/** The values of a list, then names that were used before without being in it. */
export function useList(key: ListKey, used?: (string | null | undefined)[]): string[] {
  const values = useSyncExternalStore(subscribe, current, onServer).values[key];
  return useMemo(() => (used?.length ? oneOfEach([...(values || []), ...used]) : values || []), [values, used]);
}
/** Names typed in saved records that are not in the list. Asked for once a list is opened, then known until the list changes. */
const loose = new Map<ListKey, Promise<string[]>>(), NONE: string[] = [];
export function useLoose(key: ListKey, wanted: boolean): string[] {
  const [names, setNames] = useState(NONE);
  useEffect(() => {
    if (!wanted) return;
    let here = true;
    if (!loose.has(key)) loose.set(key, api(`/masters/lists/${key}`).then((r) => (Array.isArray(r?.rows) ? r.rows.filter((x: { active: boolean | null }) => x.active === null).map((x: { value: string }) => x.value) : NONE)).catch(() => { loose.delete(key); return NONE; }));
    loose.get(key)!.then((n) => { if (here) setNames(n); });
    return () => { here = false; };
  }, [key, wanted]);
  return names;
}
export const useMayChange = (key: string) => useSyncExternalStore(subscribe, current, onServer).can.includes(key);

/** Adds values and keeps the answer, so every open drop-down has them at once. */
export async function addToList(key: ListKey, values: string[]) {
  const r = await api(`/masters/lists/${key}`, { method: 'POST', body: JSON.stringify({ values }) });
  if (!Array.isArray(r?.values)) throw new Error('The ERP server is not connected');
  setList(key, r.values);
}
export function setList(key: ListKey, values: string[]) { loose.delete(key); const now = current(); keepLists({ ...now, values: { ...now.values, [key]: values } }); }
