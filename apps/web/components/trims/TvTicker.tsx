'use client';
import React, { useLayoutEffect, useRef, useState } from 'react';
import type { TickerLine } from '../../lib/trims-store';

const SPEED = 80; // px per second

/** News strip that travels left to right. The list is laid out in reverse so the first news enters first. */
export default function TvTicker({ lines, onJob }: { lines: TickerLine[]; onJob: (jobNo: string) => void }) {
  const viewRef = useRef<HTMLDivElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ copy: 0, view: 0 });
  useLayoutEffect(() => {
    const view = viewRef.current;
    const copy = copyRef.current;
    if (!view || !copy) return;
    const measure = () => setSize((s) => (s.copy === copy.offsetWidth && s.view === view.offsetWidth ? s : { copy: copy.offsetWidth, view: view.offsetWidth }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(view);
    ro.observe(copy);
    return () => ro.disconnect();
  }, []);
  const duration = size.copy / SPEED;
  const items = [...lines].reverse();
  const copy = (hidden: boolean) => (
    <div className="tv-news-copy" ref={hidden ? undefined : copyRef} aria-hidden={hidden || undefined} style={{ minWidth: size.view || undefined }}>
      {items.map((l, i) => {
        const body = <><b className={`is-${l.tone}`}>{l.label}</b>{l.text}</>;
        return l.jobNo
          ? <button key={i} type="button" tabIndex={hidden ? -1 : 0} onClick={() => onJob(l.jobNo!)}>{body}</button>
          : <span key={i}>{body}</span>;
      })}
    </div>
  );
  return (
    <div className="tv-news" ref={viewRef} aria-label="Store news">
      {/* The delay starts the strip with the first news already on screen. */}
      <div className="tv-news-track" style={duration ? { animationDuration: `${duration}s`, animationDelay: `-${size.view / SPEED}s` } : undefined}>
        {copy(false)}
        {copy(true)}
      </div>
    </div>
  );
}
