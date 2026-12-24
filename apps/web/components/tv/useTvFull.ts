'use client';
// Full screen for the boards on a TV. The browser of many TVs has no full screen for a page, so the board covers the
// window by itself and asks the browser for more on top. It is drawn at one design size and scaled to the window, so it
// fits every TV without scrolling. Back on the remote leaves it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { useBackLayer } from '../../lib/back-layers';
import './tv-stage.css';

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

export interface TvFull {
  full: boolean;
  toggle: () => void;
  /** For the element around the board. */
  stage: { ref: React.RefObject<HTMLDivElement | null>; className: string };
  /** For the board itself. */
  boardStyle: CSSProperties | undefined;
}

/** `width` and `height`: the smallest size at which the board shows everything. */
export function useTvFull({ width, height }: { width: number; height: number }): TvFull {
  const ref = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [fit, setFit] = useState<{ w: number; h: number; k: number } | null>(null);
  const close = useCallback(() => { leaveNative(); setFull(false); }, []);
  useBackLayer(full, close, () => address(true));

  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('full')) return;
    window.history.replaceState(window.history.state, '', address(false));
    setFull(true);
  }, []);

  useEffect(() => {
    if (!full) return;
    const changed = () => { if (!nativeElement()) setTimeout(() => setFull(false), 300); }; // Back may be closing it already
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
    const stage = ref.current;
    if (!full || !stage) return;
    const measure = () => {
      const k = Math.min(stage.clientWidth / width, stage.clientHeight / height);
      if (k > 0) setFit({ w: Math.floor(stage.clientWidth / k), h: Math.floor(stage.clientHeight / k), k });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [full, width, height]);

  return {
    full,
    toggle: () => { if (full) close(); else { enterNative(); setFull(true); } },
    stage: { ref, className: `tv-stage ${full ? 'is-full' : ''}` },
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
