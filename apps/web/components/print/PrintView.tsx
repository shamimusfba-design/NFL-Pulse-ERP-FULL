'use client';
// The one way to print. Every document looks the same: black on white also in night mode, company, document name, print
// date and last update on top. PrintView shows the pages and lets the user choose the paper; with `now` it goes straight
// to the print window, where the printer is chosen.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { Button } from '../ui';
import PrintHead from './PrintHead';
import './print.css';

export interface Paper { key: string; label: string; width: number; height: number; margin: number; /** A label holds one card, cut off at its edge. */ sticker?: boolean }
const paper = (key: string, label: string, width: number, height: number, margin: number, sticker = false): Paper => ({ key, label, width, height, margin, sticker });
export const PAPERS = {
  A4: paper('A4', 'A4', 210, 297, 10),
  A4L: paper('A4L', 'A4 landscape', 297, 210, 10),
  A3: paper('A3', 'A3', 297, 420, 10),
  A3L: paper('A3L', 'A3 landscape', 420, 297, 10),
  Legal: paper('Legal', 'Legal', 216, 356, 10),
  LegalL: paper('LegalL', 'Legal landscape', 356, 216, 10),
  Letter: paper('Letter', 'Letter', 216, 279, 10),
  LetterL: paper('LetterL', 'Letter landscape', 279, 216, 10),
  A5: paper('A5', 'A5', 148, 210, 8),
  A6: paper('A6', 'A6', 105, 148, 5),
  S150: paper('S150', 'Sticker 100 × 150 mm', 100, 150, 4, true),
  S75: paper('S75', 'Sticker 100 × 75 mm', 100, 75, 3, true),
  S50: paper('S50', 'Sticker 75 × 50 mm', 75, 50, 3, true),
};

/** The paper chosen last on this computer for one kind of print; with `key` it is changed first. */
export function savedPaper(papers: Paper[], remember: string, key?: string): Paper {
  try {
    if (key) localStorage.setItem(`nfl-paper-${remember}`, key);
    return papers.find((p) => p.key === localStorage.getItem(`nfl-paper-${remember}`)) ?? papers[0];
  } catch { return papers.find((p) => p.key === key) ?? papers[0]; }
}

export function PrintView({ title, papers, remember, now = false, tools, onClose, children }: {
  title: string;
  papers: Paper[];
  /** Keeps the chosen paper on this computer under this name. */
  remember: string;
  now?: boolean;
  /** Choices of this print, before the paper. */
  tools?: React.ReactNode;
  onClose: () => void;
  children: (paper: Paper) => React.ReactNode;
}) {
  const [size, setSize] = useState<Paper>(() => savedPaper(papers, remember));
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.body.classList.add('nf-printing');
    const done = () => { if (now) close.current(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    window.addEventListener('afterprint', done);
    window.addEventListener('keydown', esc, true);
    if (!now) rootRef.current?.focus();
    // The logo has to be there before the print window takes its picture.
    const images = [...(rootRef.current?.querySelectorAll('img') ?? [])];
    if (now) void Promise.race([Promise.all(images.map((i) => i.decode().catch(() => undefined))), new Promise((r) => setTimeout(r, 1500))]).then(() => { if (rootRef.current) window.print(); });
    return () => {
      document.body.classList.remove('nf-printing');
      window.removeEventListener('afterprint', done);
      window.removeEventListener('keydown', esc, true);
    };
  }, [now]);
  return createPortal(
    <div className={`nf-print is-${size.key} ${size.sticker ? 'is-sticker' : ''} ${now ? 'is-now' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={rootRef} data-nos data-no-export
      style={{ '--paper-w': `${size.width}mm`, '--paper-h': `${size.height}mm`, '--paper-m': `${size.margin}mm` } as React.CSSProperties}>
      <style>{now && size.key === 'A4' ? '@page{margin:10mm}' : `@page{size:${size.width}mm ${size.height}mm;margin:${size.margin}mm}`}</style>
      <header className="nf-print-bar">
        <h2>{title}</h2>
        {tools}
        <select aria-label="Paper" value={size.key} onChange={(e) => setSize(savedPaper(papers, remember, e.target.value))}>{papers.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        <Button variant="primary" data-enter="print" onClick={() => window.print()}><Printer size={15} />Print</Button>
        <button type="button" className="nf-print-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
      </header>
      <div className="nf-print-pages">{children(size)}</div>
    </div>,
    document.body
  );
}

/** One document. It starts on a new page and may run over several. */
export function PrintSheet({ children, ...head }: React.ComponentProps<typeof PrintHead> & { children: React.ReactNode }) {
  return <article className="nf-sheet"><PrintHead {...head} />{children}</article>;
}

export function PrintFacts({ items }: { items: [string, React.ReactNode][] }) {
  return <dl className="nf-facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v && v !== '—' ? v : ' '}</dd></div>)}</dl>;
}

export function PrintSigns({ names }: { names: string[] }) {
  return <div className="nf-signs">{names.map((n) => <span key={n}>{n}</span>)}</div>;
}
