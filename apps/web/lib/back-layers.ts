'use client';
// Back (the browser's button, a phone's gesture or a TV remote) closes what was opened last instead of leaving the page.
import { useEffect, useRef } from 'react';

interface Layer { at: number; close: () => void }
const layers: Layer[] = [];
/** Entries of an earlier page load have no layer any more. */
const load = Math.random().toString(36).slice(2);
let listening = false;

const depth = (): number => { const s = window.history.state?.nflLayers; return s?.load === load ? s.n : 0; };

function onPop() {
  const n = depth();
  if (n > (layers.at(-1)?.at ?? 0)) return window.history.back(); // its layer was closed in another way
  while (layers.length > 0 && layers[layers.length - 1].at > n) layers.pop()!.close();
}

/** While `open`, Back calls `close`. `url` gives the address of the opened state; left out, the address stays. */
export function useBackLayer(open: boolean, close: () => void, url?: () => string) {
  const calls = useRef({ close, url });
  useEffect(() => { calls.current = { close, url }; });
  useEffect(() => {
    if (!open) return;
    if (!listening) { window.addEventListener('popstate', onPop); listening = true; }
    const layer: Layer = { at: depth() + 1, close: () => calls.current.close() };
    layers.push(layer);
    window.history.pushState({ ...window.history.state, nflLayers: { load, n: layer.at } }, '', calls.current.url?.() ?? window.location.href);
    return () => {
      const i = layers.indexOf(layer);
      if (i < 0) return; // Back closed it
      layers.splice(i, 1);
      for (const above of layers.slice(i)) above.at--;
      if (depth() >= layer.at) window.history.back();
    };
  }, [open]);
}
