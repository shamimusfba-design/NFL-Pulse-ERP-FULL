'use client';
// Any table on any paper: the letters get smaller until every column fits, the heading stands on every page.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { saveCsv } from '../../lib/csv';
import { Button } from '../ui';
import { PAPERS, PrintSheet, PrintView } from './PrintView';

export type PaperCell = { t: React.ReactNode; /** a number */ n?: boolean; cols?: number; rows?: number };
export type PaperPart = { name?: string; rows: PaperCell[][]; foot?: PaperCell[] };
export type PaperTable = { title: string; head: PaperCell[][]; parts: PaperPart[]; /** total of all parts */ foot?: PaperCell[][] };
export const TABLE_PAPERS = [PAPERS.A4L, PAPERS.A4, PAPERS.A3L, PAPERS.A3, PAPERS.LegalL, PAPERS.Legal, PAPERS.LetterL, PAPERS.Letter];
/** Letters smaller than this (of 9 pt) are hard to read. */
const SMALL = 0.6, LEAST = 0.3;

/** A date, a job number or a short name stays on one line; long text folds. */
const kind = (c: PaperCell) => (c.n ? 'n' : typeof c.t === 'string' && c.t.length <= 14 ? 'nw' : undefined);
const line = (cells: PaperCell[], key: React.Key, className?: string, Tag: 'td' | 'th' = 'td') => <tr key={key} className={className}>{cells.map((c, i) => <Tag key={i} colSpan={c.cols} rowSpan={c.rows} className={Tag === 'td' ? kind(c) : undefined}>{c.t}</Tag>)}</tr>;

export function TablePrint({ table, shown, remember = 'table', tools, apart: usual = false, onClose }: { table: PaperTable; /** the filters, under the name */ shown?: string; remember?: string; /** choices of the page beside the paper */ tools?: React.ReactNode; /** every part starts on a new page */ apart?: boolean; onClose: () => void }) {
  const [asked, setApart] = useState<boolean | null>(null), [fit, setFit] = useState(1), [paperKey, setPaperKey] = useState(''), box = useRef<HTMLDivElement>(null);
  const apart = asked ?? usual, { title, head, parts, foot } = table, many = parts.length > 1, width = head[head.length - 1]?.length || 1, split = many && apart;
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const all = [...el.querySelectorAll('table')]; let next = 1;
    // again, because parts of a cell with a width of their own do not get smaller with the letters
    for (let i = 0; i < 4; i++) {
      el.style.setProperty('--fit', String(next));
      const room = Math.min(...all.map((t) => t.parentElement!.clientWidth / t.scrollWidth)); if (room >= 0.999) break;
      next = Math.max(LEAST, next * room * 0.985);
    }
    el.style.setProperty('--fit', String(next)); setFit(next);
  }, [table, paperKey, split]);
  const excel = () => {
    const text = (r: HTMLTableRowElement) => [...r.cells].map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim()), t = box.current?.querySelector('table'); if (!t) return;
    saveCsv(title, [text(t.tHead!.rows[t.tHead!.rows.length - 1]), ...[...box.current!.querySelectorAll<HTMLTableRowElement>('tbody tr:not(.is-part,.is-sum)')].map(text)]);
  };
  const sheet = (list: PaperPart[], all: boolean, key: React.Key) => (
    <PrintSheet key={key} title={title} no={all ? undefined : list[0].name}>
      {shown && <p className="pt-shown">{shown}</p>}
      <div className="pt-box" inert><table className="pt">
        <thead>{head.map((r, i) => line(r, i, undefined, 'th'))}</thead>
        <tbody>{list.map((p, i) => <React.Fragment key={i}>{all && many && line([{ t: `${p.name} · ${p.rows.length}`, cols: width }], 'part', 'is-part')}{p.rows.map((r, n) => line(r, n))}{p.foot && line(p.foot, 'sum', 'is-sum')}</React.Fragment>)}{all && foot?.map((r, i) => line(r, `all${i}`, 'is-sum'))}</tbody>
      </table></div>
    </PrintSheet>
  );
  return (
    <PrintView title={title} papers={TABLE_PAPERS} remember={remember} onClose={onClose} tools={<>
      {fit < SMALL && <span className="nf-print-small" role="status">Small letters on this paper</span>}
      {tools}
      {many && <label className="nf-print-tick"><input type="checkbox" checked={apart} onChange={(e) => setApart(e.target.checked)} />Each on its own page</label>}
      <Button onClick={excel}><Download size={15} />Excel</Button>
    </>}>{(paper) => <PaperPages paper={paper.key} onPaper={setPaperKey} box={box}>{split ? parts.map((p, i) => sheet([p], false, i)) : sheet(parts, true, 'all')}</PaperPages>}</PrintView>
  );
}
/** Tells the table when another paper is chosen, so that it is measured again. */
function PaperPages({ paper, onPaper, box, children }: { paper: string; onPaper: (key: string) => void; box: React.RefObject<HTMLDivElement | null>; children: React.ReactNode }) {
  useLayoutEffect(() => onPaper(paper), [paper, onPaper]);
  return <div ref={box}>{children}</div>;
}
