'use client';
import { useState } from 'react';
import { pageTitle, shownFilters } from './page-facts';
import { type PaperTable, TablePrint } from './TablePrint';

/** A list on paper, under its own title or the name of the page, with the filters of the page. Loaded when somebody prints. */
export default function GridPrint({ table, grid, remember, onClose }: { table: PaperTable; grid?: Element | null; remember?: string; onClose: () => void }) {
  const [top] = useState(() => { const own = grid?.querySelector('.nos-dg-bar .sr-title')?.textContent, page = pageTitle(); return { title: own ? `${page}, ${own}` : page, shown: shownFilters() }; });
  return <TablePrint table={{ ...table, title: top.title }} shown={top.shown} remember={remember} onClose={onClose} />;
}
