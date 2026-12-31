'use client';
/**
 * Screens: a TV or computer that runs a page by itself, chosen from another PC. While a PC is connected to a screen, the page, its tab and its
 * filters go there; after Done the screen goes on alone. Only the address and the chosen filters travel, never figures: each screen reads its own.
 * The other monitor of the same PC is a window of this browser and needs no network. Other computers meet in a Firebase database that holds
 * locked text only: the place in it and the key come from the factory's data (demo-site/sw.ts), so only a device that is signed in has them.
 */
import { usePathname } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from './api';
import { isTv } from './tv';

export type View = { path: string; state: Record<string, unknown> };
export type Screen = { id: string; name: string; seen: number; view: View | null; /** the only pages this weak TV can open */ pages?: string[] };
type Row = { n?: string; v?: string; s?: number };
export type Tree = Record<string, Row>;

export const MONITOR = 'nfl-monitor';
const OWN = 'nfl_screen', SEEN = 'nfl_monitor_seen', TARGET = 'nfl_screen_target', BEAT = 60_000;
const inBrowser = typeof window !== 'undefined';
const read = <T,>(key: string, from: () => Storage = () => localStorage): T | null => { try { return JSON.parse(from().getItem(key) || 'null'); } catch { return null; } };
const write = (key: string, value: unknown, to: () => Storage = () => localStorage) => { try { if (value === null) to().removeItem(key); else to().setItem(key, JSON.stringify(value)); } catch { /* storage is off */ } };

/** A page of this site and nothing else, without the full screen that every screen has by itself. */
export function cleanPath(path: unknown): string {
  if (typeof path !== 'string' || !/^\/(?![/\\])/.test(path)) return '/';
  const url = new URL(path, 'https://erp.invalid'); url.searchParams.delete('full');
  return url.pathname + url.search;
}
const addressNow = () => cleanPath(window.location.pathname + window.location.search);
export const canOpen = (s: Pick<Screen, 'pages'>, path: string) => !s.pages || s.pages.includes(path.split('?')[0]);
/** Seen in the last two and a half minutes. `heard`: when this PC last got word of it, for a PC whose clock is wrong. */
export const isOnline = (seen: number, heard = 0, now = Date.now()) => now - Math.max(seen, heard) < 2.5 * BEAT;

// ---------- what a page shows ----------
const state: Record<string, unknown> = {}, setters = new Map<string, { set: (v: any) => void; start: () => unknown }>();
const watchers = new Set<() => void>(), tell = () => watchers.forEach((f) => f());
export const onScreens = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };

/** What this window is: the other monitor of a PC, a screen of its own, or neither. */
let role: '' | 'monitor' | 'device' = !inBrowser || window.top !== window ? '' : window.name === MONITOR ? 'monitor' : read(OWN) ? 'device' : '';
/** The screen that this PC is connected to. */
let target: Screen | null = inBrowser && !role ? read<Screen>(TARGET, () => sessionStorage) : null;
export const isScreen = () => role !== '';
export const screenRole = () => role;
export const targetScreen = () => target;

/**
 * Like useState, for a tab or a filter: a connected screen gets it too. `name` is used once on a page. A value as the page starts with is not
 * sent: the screen takes its own, so that "today" is not the day somebody was connected.
 */
export function useScreenState<T>(name: string, start: T | (() => T)) {
  const key = `${usePathname()}|${name}`, [value, set] = useState<T>(start), first = useRef(start);
  useLayoutEffect(() => { first.current = start; });
  useLayoutEffect(() => {
    // Once more after the page has read its address
    const there = (role || target) && key in state, wanted = state[key] as T, take = () => { if (there) set(() => wanted); };
    const own = { set, start: () => valueOf(first.current) };
    take(); const later = setTimeout(take); setters.set(key, own);
    return () => { clearTimeout(later); if (setters.get(key) === own) setters.delete(key); };
  }, [key]);
  useEffect(() => { if (same(value, valueOf(first.current))) delete state[key]; else state[key] = value; if (target) send(); }, [key, value]);
  return [value, set] as const;
}
const valueOf = <T,>(start: T | (() => T)) => (typeof start === 'function' ? (start as () => T)() : start), same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function viewNow(): View {
  const path = addressNow(), own = `${window.location.pathname}|`;
  return { path, state: Object.fromEntries(Object.entries(state).filter(([k]) => k.startsWith(own))) };
}

/** Set by the frame of the site (components/shell/Screens.tsx). `again` opens the same page once more, for a page that reads its address only once. */
export const open = { go: (_path: string) => {}, again: () => {} };
let shown = '';
function show(view: View) {
  const path = cleanPath(view.path), page = path.split('?')[0];
  const own = (key: string) => key.startsWith(`${page}|`);
  for (const key of Object.keys(state)) if (own(key)) delete state[key];
  Object.assign(state, view.state);
  if (page !== window.location.pathname) open.go(path);
  else if (path !== (shown || addressNow())) { window.history.pushState(null, '', path); open.again(); }
  shown = path;
  for (const [key, s] of setters) if (own(key)) { const value = key in state ? state[key] : s.start(); s.set((was: unknown) => (same(was, value) ? was : value)); }
  if (role) { menus(false); boards.forEach((f) => f()); }
}
/** The board of the open page: a screen shows it in full again with every change. */
export const boards = new Set<() => void>();
/** A screen shows no menus until somebody leaves the full screen there. */
export function menus(on: boolean) { document.documentElement.classList.toggle('is-screen', !on && role !== ''); }

// ---------- between computers ----------
type Link = { url: string; key: CryptoKey };
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const digest = (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
export async function linkFrom(url: string, secret: string): Promise<Link> {
  return { url: `${url}/screens/${hex(await digest(`place ${secret}`))}`, key: await crypto.subtle.importKey('raw', await digest(`key ${secret}`), 'AES-GCM', false, ['encrypt', 'decrypt']) };
}
export async function seal(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12)), body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value))));
  return btoa(String.fromCharCode(...iv, ...body));
}
export async function unseal<T>(key: CryptoKey, text: unknown): Promise<T | null> {
  try {
    const all = Uint8Array.from(atob(String(text)), (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12))));
  } catch { return null; } // of another release, or not ours
}
let link: Promise<Link | null> | null = null;
/** Null where screens of other computers are not possible: a server of its own, or a device that is not signed in to the factory's data. */
export const linkOf = () => (link ??= api('/screens/key').then((r: any) => (r?.secret && r.url ? linkFrom(r.url, r.secret) : null)).catch(() => null).then((l) => { if (!l) link = null; return l; }));

/** One change as the database tells it: `put` replaces what stands at the path, `patch` only the named parts. */
export function merged(tree: Tree, path: string, data: any, patch: boolean): Tree {
  const [id, part] = path.split('/').filter(Boolean);
  if (!id) return patch ? Object.entries(data || {}).reduce((t, [k, v]) => merged(t, `/${k}`, v, false), tree) : data || {};
  const next = { ...tree }, row: any = part ? { ...next[id], [part]: data } : patch ? { ...next[id], ...data } : data;
  if (row === null) delete next[id]; else next[id] = row;
  return next;
}
/** Listens to one place of a Firebase database. */
export function listen(url: string, got: (path: string, data: any, patch: boolean) => void, connected: (on: boolean) => void) {
  let source: EventSource, again: ReturnType<typeof setTimeout>, shut = false;
  const start = () => {
    source = new EventSource(`${url}.json`);
    const retry = () => { connected(false); if (source.readyState === EventSource.CLOSED && !shut) { clearTimeout(again); again = setTimeout(start, 30_000); } }; // a lost line comes back by itself
    for (const kind of ['put', 'patch']) source.addEventListener(kind, (e) => { connected(true); const { path, data } = JSON.parse((e as MessageEvent).data); got(path, data, kind === 'patch'); });
    source.addEventListener('cancel', () => { source.close(); retry(); }); source.onerror = retry;
  };
  start();
  return () => { shut = true; clearTimeout(again); source.close(); };
}
async function patch(l: Link, id: string, row: object | null) {
  const res = await fetch(`${l.url}/${id}.json`, row ? { method: 'PATCH', body: JSON.stringify(row) } : { method: 'DELETE' });
  if (!res.ok) throw new Error(`The screens could not be reached (${res.status})`);
}

/** All screens, for the PC that chooses. The other monitor of this PC first. */
export function watchScreens(got: (list: Screen[], connected: boolean | null) => void) {
  let tree: Tree = {}, on: boolean | null = null, round = 0, stop = () => {}, ended = false; const heard = new Map<string, number>();
  const draw = async () => {
    const mine = ++round, l = await linkOf(), monitor = monitorOn() ? [{ id: MONITOR, name: 'Other monitor of this PC', seen: Date.now(), view: read<View>(MONITOR) }] : [];
    const rest = l ? await Promise.all(Object.entries(tree).map(async ([id, r]) => { const n = await unseal<{ name: string; pages?: string[] }>(l.key, r.n); return n && { id, ...n, seen: Math.max(r.s || 0, heard.get(id) || 0), view: r.v ? await unseal<View>(l.key, r.v) : null }; })) : [];
    if (mine === round && !ended) got([...monitor, ...rest.filter((s) => s !== null).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))], on);
  };
  void linkOf().then((l) => {
    if (ended) return;
    if (l) { let first = true; stop = listen(l.url, (path, data, part) => { const id = path.split('/')[1]; if (!first && id) heard.set(id, Date.now()); first = false; tree = merged(tree, path, data, part); void draw(); }, (c) => { if (on !== c) { on = c; void draw(); } }); }
    void draw();
  });
  const timer = setInterval(draw, 15_000);
  return () => { ended = true; clearInterval(timer); stop(); };
}
export const removeScreen = async (id: string) => { const l = await linkOf(); if (l) await patch(l, id, null); };

// ---------- the PC that chooses ----------
const latest = new Map<string, string>(); // for each screen what it got last
let reaching = '', soon: ReturnType<typeof setTimeout> | undefined, queue = Promise.resolve();
/** What could not be sent, by name of the screen. */
export const unsent = new Set<string>();
export function connect(to: Screen) {
  leave(); target = to; write(TARGET, to, () => sessionStorage); latest.set(to.id, to.view ? JSON.stringify(to.view) : ''); shown = '';
  // What the screen shows opens here, to go on from there. A screen without a page gets this one.
  if (to.view) { reaching = to.view.path.split('?')[0]; show(to.view); } else { reaching = ''; send(); }
  tell();
}
export function leave() { if (soon) { clearTimeout(soon); soon = undefined; push(); } target = null; write(TARGET, null, () => sessionStorage); tell(); }
/** The page has changed: the screen gets it as soon as the person stops for a moment. */
export function send() { if (!target) return; if (soon) clearTimeout(soon); soon = setTimeout(() => { soon = undefined; push(); }, 300); }
function push() {
  const to = target; if (!to) return;
  if (reaching && reaching !== window.location.pathname) return; reaching = ''; // the page of the screen is still opening here
  const view = viewNow(), text = JSON.stringify(view);
  if (text === latest.get(to.id) || !canOpen(to, view.path) || /^\/(login|print)\b/.test(view.path)) return;
  latest.set(to.id, text); target = { ...to, view }; write(TARGET, target, () => sessionStorage);
  if (to.id === MONITOR) { write(MONITOR, view); return; }
  queue = queue.then(async () => {
    // Again until it is there, also after Done, unless something newer goes to the same screen
    for (let go = 0; go < 60 && latest.get(to.id) === text; go++) {
      try { const l = await linkOf(); if (!l) throw new Error('No connection'); await patch(l, to.id, { v: await seal(l.key, view) }); if (unsent.delete(to.name)) tell(); return; }
      catch { unsent.add(to.name); tell(); await new Promise((f) => setTimeout(f, 5_000)); }
    }
  });
}

// ---------- the other monitor of this PC ----------
const monitorOn = () => Date.now() - (read<number>(SEEN) || 0) < 70_000;
export const closeMonitor = () => { write(SEEN, null); write(MONITOR, 'close'); };
/** This PC has a second monitor or TV, and the board is not opened from a screen. Chrome and Edge know it. */
export const hasMonitor = () => !role && !target && !!(window.screen as any).isExtended && 'getScreenDetails' in window;
/** Opens the page on the other monitor and leaves this one free. False: not allowed or not possible, so the board opens here. */
export async function toMonitor(): Promise<boolean> {
  const view = viewNow(); write(MONITOR, view);
  if (monitorOn()) return true;
  try {
    const all = await (window as any).getScreenDetails(), other = all.screens.find((s: any) => s !== all.currentScreen); if (!other) return false;
    return !!window.open(view.path, MONITOR, `popup,fullscreen,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`);
  } catch { return false; }
}

// ---------- the screen itself ----------
type Own = { id: string; name: string; view?: View | null };
export const ownScreen = () => read<Own>(OWN);
/** Makes this computer a screen with this name, or gives it another one. '' ends it. */
export async function nameScreen(name: string) {
  const before = ownScreen(), text = name.trim().slice(0, 40);
  if (!text) { write(OWN, null); role = ''; menus(true); tell(); if (before) await removeScreen(before.id).catch(() => undefined); return; }
  const l = await linkOf(); if (!l) throw new Error('Screens of other computers are not available here');
  const own: Own = { ...before, id: before?.id || crypto.randomUUID(), name: text };
  await patch(l, own.id, { n: await seal(l.key, about(own)), s: { '.sv': 'timestamp' } }); // first the network: a name that nobody can see is no screen
  write(OWN, own); leave(); role = 'device'; tell();
}
function about(own: Own) {
  const days = document.documentElement.dataset.tvDays; // the boards with a small file of their own (demo-site/page.js)
  return { name: own.name, ...(isTv() && days !== undefined && { pages: [...Object.keys(JSON.parse(days)), '/modules/trims'] }) };
}

/** Runs in a window that is a screen. Returns how to stop. */
export function runScreen(): () => void {
  let ended = false, stops: (() => void)[] = [];
  const awake = () => { if (!document.hidden) (navigator as any).wakeLock?.request('screen').then((x: any) => { if (ended) x.release(); else stops.push(() => x.release()); }).catch(() => undefined); };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') menus(true); }; document.addEventListener('keydown', esc); stops.push(() => document.removeEventListener('keydown', esc));
  awake(); document.addEventListener('visibilitychange', awake); stops.push(() => document.removeEventListener('visibilitychange', awake));
  const every = (ms: number, f: () => void) => { f(); const t = setInterval(f, ms); stops.push(() => clearInterval(t)); };
  // Open for days: after midnight the page starts again, on the new day
  const today = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10); let day = today(); // Dhaka
  every(BEAT, () => { if (day !== today()) { day = today(); open.again(); } });
  if (role === 'monitor') {
    const take = () => { const v = read<View | 'close'>(MONITOR); if (v === 'close') window.close(); else if (v) show(v); }, changed = (e: StorageEvent) => { if (e.key === MONITOR) take(); }, gone = () => write(SEEN, null);
    take(); window.addEventListener('storage', changed); window.addEventListener('pagehide', gone); every(10_000, () => write(SEEN, Date.now()));
    stops.push(() => { window.removeEventListener('storage', changed); window.removeEventListener('pagehide', gone); });
  } else {
    const start = () => {
      const own = ownScreen(); if (!own || ended) return;
      if (own.view) show(own.view); // at once, also without a network
      void (async () => {
        let l = await linkOf(); while (!l && !ended) { await new Promise((f) => setTimeout(f, 30_000)); l = await linkOf(); }
        if (!l || ended) return; const { url, key } = l, there = l;
        every(BEAT, () => { const me = ownScreen(); if (me) void seal(key, about(me)).then((n) => patch(there, me.id, { n, s: { '.sv': 'timestamp' } })).catch(() => undefined); });
        let text = '';
        stops.push(listen(`${url}/${own.id}/v`, async (_p, data) => {
          const view = data ? await unseal<View>(key, (text = data)) : null; if (!view || ended || text !== data) return;
          const me = ownScreen(); if (me && JSON.stringify(me.view) !== JSON.stringify(view)) { write(OWN, { ...me, view }); show(view); }
        }, () => undefined));
      })();
    };
    // One tab of the browser is the screen; another one opened beside it works as always
    const locks = (navigator as any).locks;
    if (!locks) start();
    else void locks.request('nfl-screen', { ifAvailable: true }, (lock: unknown) => {
      if (!lock) { if (!ended) { role = ''; menus(true); tell(); } return undefined; }
      start(); return new Promise<void>((done) => { if (ended) done(); else stops.push(done); });
    }).catch(() => undefined);
  }
  return () => { ended = true; stops.forEach((f) => f()); stops = []; };
}
