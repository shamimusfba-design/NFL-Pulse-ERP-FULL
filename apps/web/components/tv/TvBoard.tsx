'use client';
import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Moon, Sun } from 'lucide-react';
import { fmtDate } from '../../lib/format';
import { useScreenState } from '../../lib/screens';
import { publishedDay } from '../../lib/tv';
import TvStage from './TvStage';
import TvHeadline from './TvHeadline';
import { useTvFull, useWidthStep } from './useTvFull';
import '../trims/tv-board.css';

/** The board as it stands on a full HD TV. Other screens show the same picture, scaled. */
const DESIGN = { width: 1920, height: 1060 };
const SIZES = [[1240, 'is-s'], [1400, 'is-m'], [1700, 'is-l']] as const;

/** Frame of a department board: name, search and filters, clock, and a full screen that fits every TV. */
export default function TvBoard({ className, title, period, tools, live, onFull, dayKey, children }: {
  className: string; /** The page header above the board already names the section. */ section?: string; title: string; /** The days the figures are for; without it today's date. */ period?: React.ReactNode; tools: React.ReactNode; /** The figures are of now, also where the board was published with the site. */ live?: boolean; /** Told when the full screen opens or closes. */ onFull?: (full: boolean) => void; /** Gives the full screen a Day / Night button; this TV remembers the choice under the key. In a page the board follows the page. */ dayKey?: string; children: React.ReactNode;
}) {
  const board = useRef<HTMLDivElement>(null), tv = useTvFull(DESIGN), size = useWidthStep(board, SIZES, 'is-xl');
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t); }, []);
  useEffect(() => { onFull?.(tv.full); }, [tv.full, onFull]);
  const [day, setDay] = useScreenState('TvBoard.day', () => { try { return !!dayKey && localStorage.getItem(dayKey) === '1'; } catch { return false; } }), light = tv.full && day, turn = () => { setDay(!day); try { localStorage.setItem(dayKey!, day ? '' : '1'); } catch { /* only not remembered */ } }, mode = day ? 'Night mode' : 'Day mode';
  const published = live ? '' : publishedDay(), label = tv.full ? 'Leave full screen' : 'Full screen';
  const clock = <>
    <time>{published ? `Figures of ${fmtDate(published)}` : <>{period || fmtDate(now)} · {now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' })}</>}</time>
    {tv.full && dayKey && <button type="button" className="tv-full" onClick={turn} aria-label={mode} title={mode}>{day ? <Moon size={22} /> : <Sun size={22} />}</button>}
    <button type="button" className="tv-full" onClick={tv.toggle} aria-label={label} title={label}>{tv.full ? <Minimize2 size={22} /> : <Maximize2 size={22} />}</button>
  </>;
  return (
    <TvStage full={tv.full} className={light ? 'is-day' : ''}>
      <div className={`tv-board ${className} ${size} ${tv.full ? 'is-full' : ''} ${light ? 'is-day' : ''}`} style={tv.boardStyle} ref={board} data-fx-ignore>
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
