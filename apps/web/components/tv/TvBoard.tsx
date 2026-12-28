'use client';
import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import { fmtDate } from '../../lib/format';
import TvStage from './TvStage';
import TvHeadline from './TvHeadline';
import { useTvFull, useWidthStep } from './useTvFull';
import '../trims/tv-board.css';

/** The board as it stands on a full HD TV. Other screens show the same picture, scaled. */
const DESIGN = { width: 1920, height: 1060 };
const SIZES = [[1240, 'is-s'], [1400, 'is-m'], [1700, 'is-l']] as const;

/** Frame of a department board: name, search and filters, clock, and a full screen that fits every TV. */
export default function TvBoard({ className, title, period, tools, onFull, children }: {
  className: string; /** The page header above the board already names the section. */ section?: string; title: string; /** The days the figures are for; without it today's date. */ period?: React.ReactNode; tools: React.ReactNode; /** Told when the full screen opens or closes. */ onFull?: (full: boolean) => void; children: React.ReactNode;
}) {
  const board = useRef<HTMLDivElement>(null), tv = useTvFull(DESIGN), size = useWidthStep(board, SIZES, 'is-xl');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { onFull?.(tv.full); }, [tv.full, onFull]);
  const label = tv.full ? 'Leave full screen' : 'Full screen';
  const clock = <>
    <time>{period || fmtDate(now)} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</time>
    <button type="button" className="tv-full" onClick={tv.toggle} aria-label={label} title={label}>{tv.full ? <Minimize2 size={22} /> : <Maximize2 size={22} />}</button>
  </>;
  return (
    <TvStage full={tv.full}>
      <div className={`tv-board ${className} ${size} ${tv.full ? 'is-full' : ''}`} style={tv.boardStyle} ref={board} data-fx-ignore>
        {tv.full && <TvHeadline title={title}>{clock}</TvHeadline>}
        <header className="tv-head">
          {!tv.full && <h2>{title}</h2>}
          {tools}
          {!tv.full && clock}
        </header>
        {children}
      </div>
    </TvStage>
  );
}
