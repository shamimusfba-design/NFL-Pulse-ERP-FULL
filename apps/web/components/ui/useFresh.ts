'use client';
import { useEffect } from 'react';
import { onSaved } from '../../lib/fresh';

/**
 * Keeps the figures of an open page up to date: read again every two minutes, at once when another tab has saved something, and when the user comes back to the tab.
 * A hidden tab does not ask the server, and nothing moves under somebody who works in a side panel: it is read when that is over.
 */
export function useFresh(load: () => unknown, every = 120_000, on = true) {
  useEffect(() => {
    if (!on) return;
    let last = Date.now(), owed = false, soon: ReturnType<typeof setTimeout> | undefined;
    const busy = () => document.hidden || !!document.querySelector('[role="dialog"]');
    const read = () => { if (busy()) { owed = true; return; } owed = false; last = Date.now(); load(); };
    // several saves in a row, such as an import, are one reading
    const saved = () => { clearTimeout(soon); soon = setTimeout(read, 700); }, back = () => { if (!document.hidden && (owed || Date.now() - last > 30_000)) read(); };
    const timer = setInterval(read, every), check = setInterval(() => { if (owed && !busy()) read(); }, 5_000), off = onSaved(saved);
    document.addEventListener('visibilitychange', back);
    return () => { clearTimeout(soon); clearInterval(timer); clearInterval(check); off(); document.removeEventListener('visibilitychange', back); };
  }, [load, every, on]);
}
