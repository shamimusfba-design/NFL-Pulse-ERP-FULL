'use client';
// The one place the Trims Store is read and written. With the ERP server the data lives in the database: every screen
// asks for what changed every few seconds, and a save that meets someone else's save is applied again on the new data.
// Without a server (the online preview) the data stays in this browser.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import type { StoreData } from '../../lib/trims-store';
import { withHistory } from '../../lib/trims-correct';
import { applyDelta, diffStore, type StoreDelta } from '../../lib/trims-sync';
import { CHANNEL, firstData, openStore, transact } from './browserStore';
import { me, type Update } from './shared';

const POLL_MS = 5000;
/** Set once this browser has met the server, so that a server that is down is never mistaken for a preview without one. */
const SERVER_SEEN = 'nfl-trims-server';

/** EMPTY: the database has no store yet. OFFLINE: the server does not answer. BROWSER_FULL: a preview browser that cannot store. */
export type StoreState = 'LOADING' | 'READY' | 'EMPTY' | 'OFFLINE' | 'BROWSER_FULL';

export interface TrimsStore {
  data: StoreData | null;
  state: StoreState;
  /** When the server last answered. */
  staleSince: Date | null;
  canWrite: boolean;
  /** Applies a change to the newest data. Resolves to false when it was not saved; onError has then been told why. */
  update: Update;
}

interface Snapshot { revision: number; data: StoreData | null; canWrite: boolean }
const NOTHING: StoreData = { jobs: [], racks: [], gatePasses: [], movements: [] };
const statusOf = (err: unknown) => (err as { status?: number }).status;
/** No answer from the server itself: the save may or may not have arrived. */
const isLost = (err: unknown) => { const s = statusOf(err); return s === undefined || s === 502 || s === 503 || s === 504; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useTrimsStore(onError: (message: string) => void): TrimsStore {
  const [shown, setShown] = useState<Snapshot>({ revision: 0, data: null, canWrite: false });
  const [state, setState] = useState<StoreState>('LOADING');
  const [staleSince, setStaleSince] = useState<Date | null>(null);
  const now = useRef<Snapshot>(shown);
  const mode = useRef<'SERVER' | 'BROWSER' | null>(null);
  const lastAnswer = useRef<Date | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);
  const report = useRef(onError);
  useEffect(() => { report.current = onError; });

  const show = useCallback((next: Snapshot) => { now.current = next; setShown(next); }, []);
  const answered = useCallback(() => {
    lastAnswer.current = new Date();
    setState(now.current.data ? 'READY' : 'EMPTY');
  }, []);
  const lost = useCallback(() => { setStaleSince(lastAnswer.current); setState('OFFLINE'); }, []);

  /** Takes in an answer that was worked out from `from`. An answer older than the screen is dropped. */
  const take = useCallback((from: Snapshot, delta: StoreDelta) => {
    const resets = delta.full && from === now.current;
    if (delta.revision < now.current.revision && !resets) return;
    if (delta.revision !== now.current.revision || delta.canWrite !== now.current.canWrite || resets) {
      const unchanged = delta.revision === from.revision && !delta.full;
      show({ revision: delta.revision, canWrite: delta.canWrite, data: delta.revision === 0 ? null : unchanged ? from.data : applyDelta(from.data, delta) });
    }
    answered();
  }, [answered, show]);

  const pull = useCallback(async () => {
    const from = now.current;
    const delta = (await api(`/trims/changes?since=${from.revision}`)) as StoreDelta;
    if (!Number.isInteger(delta?.revision)) throw Object.assign(new Error('No Trims Store on this server'), { status: 404 });
    mode.current = 'SERVER';
    localStorage.setItem(SERVER_SEEN, '1');
    take(from, delta);
  }, [take]);

  const loadBrowser = useCallback(async () => {
    try {
      const data = await openStore();
      show({ revision: 0, canWrite: true, data });
      setState('READY');
    } catch {
      show({ revision: 0, canWrite: true, data: now.current.data ?? (await firstData().catch(() => null)) });
      setState('BROWSER_FULL');
    }
  }, [show]);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      clearTimeout(timer);
      if (!alive) return;
      if (!document.hidden || mode.current === null) {
        try {
          await pull();
        } catch (err) {
          if (!alive) return;
          if (mode.current === null && statusOf(err) === 404 && !localStorage.getItem(SERVER_SEEN)) {
            mode.current = 'BROWSER';
            void navigator.storage?.persist?.().catch(() => undefined);
            channel.current = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL);
            if (channel.current) channel.current.onmessage = () => void loadBrowser();
            return void loadBrowser();
          }
          lost();
        }
      }
      if (alive) { clearTimeout(timer); timer = setTimeout(tick, POLL_MS); }
    };
    void tick();
    const wake = () => { if (!document.hidden && mode.current !== 'BROWSER') void tick(); };
    document.addEventListener('visibilitychange', wake);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', wake);
      channel.current?.close();
    };
  }, [pull, lost, loadBrowser]);

  const saveToServer = useCallback<Update>(async (change, kind = 'CHANGE') => {
    try {
      for (let attempt = 0; ; attempt++) {
        const from = now.current;
        const diff = diffStore(from.data ?? NOTHING, change(from.data ?? NOTHING), kind);
        if (!diff) return true;
        const body = JSON.stringify({ ...diff, base: from.revision, clientRef: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}` });
        const send = () => api('/trims/changes', { method: 'POST', body }) as Promise<StoreDelta>;
        try {
          // Sent again with the same reference when the answer got lost: the server stores it once.
          take(from, await send().catch(async (err) => { if (!isLost(err)) throw err; await wait(800); return send(); }));
          return true;
        } catch (err) {
          if (statusOf(err) !== 409 || attempt >= 5) throw err;
          await wait(100 + Math.random() * 400);
          await pull();
        }
      }
    } catch (err) {
      if (isLost(err)) { lost(); report.current('Server not connected. Not saved.'); } else report.current((err as Error).message);
      return false;
    }
  }, [lost, pull, take]);

  const saveToBrowser = useCallback<Update>(async (change) => {
    try {
      const next = await transact(now.current.data ?? (await firstData()), change);
      if (!next) throw new Error('No store data to change');
      show({ revision: 0, canWrite: true, data: next });
      setState('READY');
      channel.current?.postMessage('changed');
      return true;
    } catch {
      setState('BROWSER_FULL');
      return false;
    }
  }, [show]);

  /** One save at a time, so the second starts from what the first left. */
  const update = useCallback<Update>((change, kind, about) => {
    // What was there before goes into the history with the change itself.
    const step = (d: StoreData) => withHistory(d, change(d), kind, about, me().name || undefined);
    const run = queue.current.then(() => (mode.current === 'BROWSER' ? saveToBrowser(step, kind) : saveToServer(step, kind)));
    queue.current = run;
    return run;
  }, [saveToBrowser, saveToServer]);

  return { data: shown.data, state, staleSince, canWrite: shown.canWrite, update };
}
