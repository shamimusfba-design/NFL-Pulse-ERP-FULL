'use client';

import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname } from 'next/navigation';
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
  return <div className="page-print-head">{round > 0 && <PrintHead key={round} title={title} />}</div>;
}
