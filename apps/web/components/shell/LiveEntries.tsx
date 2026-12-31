'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { api, getToken } from '../../lib/api';
import { listen } from '../../lib/screens';

const WAIT = 2_000, AGAIN = 120_000;
/**
 * Entries of NFL Live reach the open pages within seconds: one tab of this browser listens for "something was saved", the service worker brings the
 * entries in and tells the pages (demo-site/sw.ts, components/ui/useFresh.ts). With a server of its own the ERP reads them there, and this rests.
 */
export default function LiveEntries() {
  const away = /^\/(login|buyer|print)\b/.test(usePathname() || '/');
  useEffect(() => {
    if (away || window.top !== window || !getToken()) return;
    let stop = () => {};
    /** Listens until it is stopped. */
    const start = () => {
      const stops: (() => void)[] = []; let ended = false; stop = () => { ended = true; stops.forEach((f) => f()); };
      const work = async () => {
        const link = await api('/nfl-live/link').catch(() => null); if (!link?.url || ended) return;
        let on = false, busy = false, owed = false;
        const take = async () => { if (busy) { owed = true; return; } busy = true; do { owed = false; await api('/nfl-live/new').catch(() => undefined); await new Promise((f) => setTimeout(f, WAIT)); } while (owed && !ended); busy = false; };
        stops.push(listen(`${link.url}/m`, () => void take(), (c) => { on = c; }));
        const timer = setInterval(() => { if (!on) void take(); }, AGAIN); stops.push(() => clearInterval(timer)); // no line to the database: it is asked now and then
      };
      const locks = (navigator as any).locks; if (!locks) { void work(); return; }
      const leave = new AbortController(); stops.push(() => leave.abort());
      void locks.request('nfl-live', { signal: leave.signal }, () => new Promise<void>((done) => { if (ended) done(); else { stops.push(done); void work(); } })).catch(() => undefined);
    };
    // The free database has 100 lines at a time, so only a tab in sight holds one
    const look = () => { stop(); stop = () => {}; if (!document.hidden) start(); };
    look(); document.addEventListener('visibilitychange', look);
    return () => { document.removeEventListener('visibilitychange', look); stop(); };
  }, [away]);
  return null;
}
