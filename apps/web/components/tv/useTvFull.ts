'use client';
// Full screen for the boards on a TV. The browser of many TVs has no full screen for a page, so the board covers the
// window by itself and asks the browser for more on top. It is drawn at one design size and scaled to the window, so it
// fits every TV without scrolling. Back on the remote leaves it.
import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import { useBackLayer } from '../../lib/back-layers';
import { boards, hasMonitor, isScreen, menus, toMonitor } from '../../lib/screens';

type FullDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FullElement = HTMLElement & { webkitRequestFullscreen?: () => void; webkitRequestFullScreen?: () => void };

const nativeElement = () => document.fullscreenElement ?? (document as FullDocument).webkitFullscreenElement ?? null;
function enterNative() {
  const el = document.documentElement as FullElement;
  try {
    const asked = el.requestFullscreen ? el.requestFullscreen() : (el.webkitRequestFullscreen ?? el.webkitRequestFullScreen)?.call(el);
    void Promise.resolve(asked).catch(() => undefined);
  } catch { /* the board covers the window anyway */ }
}
function leaveNative() {
  if (!nativeElement()) return;
  try { void Promise.resolve(document.exitFullscreen ? document.exitFullscreen() : (document as FullDocument).webkitExitFullscreen?.()).catch(() => undefined); } catch { /* already left */ }
}
/** `?full=1` opens the board in full screen: a TV can keep that address as its start page. */
const address = (full: boolean) => { const url = new URL(window.location.href); if (full) url.searchParams.set('full', '1'); else url.searchParams.delete('full'); return url.toString(); };

/** Drawn at once in the right size: measuring first would lay out the whole board twice, seconds on a slow TV. */
const fitTo = (w: number, h: number, width: number, height: number) => {
  const k = Math.min(w / width, h / height);
  return k > 0 ? { w: Math.floor(w / k), h: Math.floor(h / k), k } : null;
};

const askedFull = () => new URLSearchParams(window.location.search).has('full');

export interface TvFull {
  full: boolean;
  toggle: () => void;
  /** For the board itself, inside <TvStage full={full}>. */
  boardStyle: CSSProperties | undefined;
}

/** `width` and `height`: the smallest size at which the board shows everything. */
export function useTvFull({ width, height }: { width: number; height: number }): TvFull {
  const [full, setFull] = useState(() => typeof window !== 'undefined' && (askedFull() || isScreen()));
  const [fit, setFit] = useState(() => (full ? fitTo(window.innerWidth, window.innerHeight, width, height) : null));
  const open = useCallback(() => { setFit(fitTo(window.innerWidth, window.innerHeight, width, height)); setFull(true); }, [width, height]);
  const close = useCallback(() => { leaveNative(); setFull(false); menus(true); }, []);
  const here = () => { enterNative(); open(); };
  useBackLayer(full, close, () => address(true));
  useEffect(() => { if (!isScreen()) return; boards.add(open); return () => { boards.delete(open); }; }, [open]);

  useLayoutEffect(() => {
    // The entry below full screen, for Back
    if (askedFull()) window.history.replaceState(window.history.state, '', address(false));
  }, []);

  useEffect(() => {
    if (!full) return;
    const changed = () => { if (!nativeElement()) setTimeout(() => { setFull(false); menus(true); }, 300); }; // Back may be closing it already
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !nativeElement()) close(); };
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('webkitfullscreenchange', changed);
    document.addEventListener('keydown', key);
    document.documentElement.classList.add('tv-is-full');
    return () => {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('webkitfullscreenchange', changed);
      document.removeEventListener('keydown', key);
      document.documentElement.classList.remove('tv-is-full');
    };
  }, [full, close]);

  useLayoutEffect(() => {
    if (!full) return;
    const measure = () => {
      const next = fitTo(window.innerWidth, window.innerHeight, width, height);
      if (next) setFit((was) => (was && was.w === next.w && was.h === next.h && was.k === next.k ? was : next));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [full, width, height]);

  return {
    full,
    // With a second monitor or TV on this PC the board opens there
    toggle: () => { if (full) close(); else if (hasMonitor()) void toMonitor().then((there) => { if (!there) here(); }); else here(); },
    boardStyle: full && fit ? { width: fit.w, height: fit.h, transform: `scale(${fit.k})` } : undefined,
  };
}

/** The first name whose width the element does not reach, for TV browsers without container queries. */
export function useWidthStep(ref: React.RefObject<HTMLElement | null>, steps: readonly (readonly [below: number, name: string])[], widest: string): string {
  const [step, setStep] = useState(widest);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setStep(steps.find(([below]) => el.offsetWidth < below)?.[1] ?? widest);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, steps, widest]);
  return step;
}
