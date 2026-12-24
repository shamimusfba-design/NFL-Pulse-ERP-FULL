'use client';
import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './tv-stage.css';

/**
 * The place of a board. In full screen it stands directly under <body>: the general styles of the pages (`.main [class*=…]`)
 * do not reach it there, and a TV draws the board more than ten times faster. The board itself is moved, not made again.
 */
export default function TvStage({ full, className = '', children }: { full: boolean; /** Classes the styles of the board need around it. */ className?: string; children: React.ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const [host] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));
  useLayoutEffect(() => {
    if (!host) return;
    const focused = host.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    host.className = full ? `tv-stage is-full ${className}` : 'tv-stage';
    (full ? document.body : slot.current)?.appendChild(host);
    focused?.focus({ preventScroll: true }); // moving takes the focus away, and a remote control needs it
  }, [host, full, className]);
  useLayoutEffect(() => () => host?.remove(), [host]);
  return <div ref={slot} data-fx-off>{host && createPortal(children, host)}</div>;
}
