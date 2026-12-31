'use client';

import { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
import { pageTitle, setPaperRoom, shownFilters } from './page-facts';
import { PAPERS, savedPaper } from './PrintView';
import PrintHead from './PrintHead';
import './page-print.css';

/** Paper is white: night mode is off while a page is printed, and always on the /print pages. Sits once in the root layout. */
export function PaperMode() {
  const paper = usePathname()?.startsWith('/print/') ?? false;
  useEffect(() => {
    const root = document.documentElement;
    let before: { theme?: string; dark: boolean } | null = null;
    const white = () => { if (before) return; before = { theme: root.dataset.theme, dark: root.classList.contains('dark') }; root.dataset.theme = 'light'; root.classList.remove('dark'); };
    const back = () => { if (!before) return; if (before.theme) root.dataset.theme = before.theme; else delete root.dataset.theme; root.classList.toggle('dark', before.dark); before = null; };
    if (paper) { white(); return back; }
    window.addEventListener('beforeprint', white); window.addEventListener('afterprint', back);
    return () => { back(); window.removeEventListener('beforeprint', white); window.removeEventListener('afterprint', back); };
  }, [paper]);
  return null;
}

/** The head of any page that is printed straight from the screen. Hidden on the screen, and while a paper with its own head is printed. */
export function PagePrintHead({ title }: { title: string }) {
  // Drawn again when the print window opens, so that the time on it is the time of printing.
  const [round, setRound] = useState(0);
  useEffect(() => {
    setRound(1);
    const again = () => flushSync(() => setRound((n) => n + 1));
    window.addEventListener('beforeprint', again);
    return () => window.removeEventListener('beforeprint', again);
  }, []);
  const shown = round > 1 ? shownFilters() : '';
  return <div className="page-print-head">{round > 0 && <PrintHead key={round} title={title} />}{shown && <p>{shown}</p>}</div>;
}

const PAGES = [PAPERS.A4L, PAPERS.A4, PAPERS.A3L, PAPERS.A3, PAPERS.LegalL, PAPERS.Legal, PAPERS.LetterL, PAPERS.Letter];
/** The whole page as it stands on the screen, dashboards too, on the paper that is picked. */
export function PagePrintButton() {
  const [open, setOpen] = useState(false), [size, setSize] = useState(PAGES[0]), box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    setSize(savedPaper(PAGES, 'page')); box.current?.querySelector<HTMLElement>('[role=menuitemradio][aria-checked=true]')?.focus();
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const print = (key: string) => {
    const p = savedPaper(PAGES, 'page', key), page = document.createElement('style');
    page.textContent = `@page{size:${p.width}mm ${p.height}mm}`; document.head.append(page); setPaperRoom(p.width - 18); setOpen(false);
    window.addEventListener('afterprint', () => { page.remove(); setPaperRoom(279); }, { once: true });
    window.dispatchEvent(new Event('nfl-print')); setTimeout(() => window.print(), 1500); // time for the charts nobody scrolled to
  };
  return <span ref={box} className="top-print">
    <button type="button" className="top-icon" aria-haspopup="menu" aria-expanded={open} aria-label="Print this page" title="Print this page" onClick={() => setOpen(!open)}><Printer size={19} /></button>
    {open && <span role="menu" aria-label={`Print ${pageTitle()}`}>{PAGES.map((p) => <button key={p.key} type="button" role="menuitemradio" aria-checked={p.key === size.key} onClick={() => print(p.key)}>{p.label}</button>)}</span>}
  </span>;
}
