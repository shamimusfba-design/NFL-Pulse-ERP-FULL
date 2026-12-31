'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { saveCsv } from '../lib/csv';
import { pageTitle, shownFilters } from './print/page-facts';
import type { PaperTable } from './print/TablePrint';

const TablePrint = dynamic(() => import('./print/TablePrint').then((m) => m.TablePrint), { ssr: false });

function cellValue(cell: HTMLTableCellElement) {
  const clone = cell.cloneNode(true) as HTMLTableCellElement;
  clone.querySelectorAll('button, [data-export-ignore], svg').forEach((node) => node.remove());
  clone.querySelectorAll('input, select, textarea').forEach((node) => {
    const control = node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    const value = control instanceof HTMLInputElement && control.type === 'checkbox'
      ? (control.checked ? 'Yes' : 'No')
      : control.value || control.dataset.export;
    node.replaceWith(document.createTextNode(value || ''));
  });
  return (clone.innerText || clone.textContent || '').replace(/\s+/g, ' ').trim();
}

const titleOf = (table: HTMLTableElement) => (table.closest('[data-table-title]')?.getAttribute('data-table-title')
  || table.closest('.nos-card')?.querySelector('.nos-card-hd b')?.textContent || pageTitle()).trim();
const exportTable = (table: HTMLTableElement) => saveCsv(titleOf(table), Array.from(table.rows).map((row) => Array.from(row.cells).map((cell) => (cell.querySelector('button') || cell.hasAttribute('data-export-ignore') ? '' : cellValue(cell)))));
/** The table as it stands on the page, for paper. A name that is a button stays, a button that does something goes. */
function onPaper(table: HTMLTableElement): PaperTable {
  const cells = (row: HTMLTableRowElement) => Array.from(row.cells).map((c) => ({ t: c.hasAttribute('data-export-ignore') ? '' : cellValue(c), n: /^-?[\d,.]+( ?%)?$/.test(c.innerText.trim()), cols: c.colSpan, rows: c.rowSpan })), all = Array.from(table.rows).filter((r) => r.offsetParent !== null);
  const isHead = (r: HTMLTableRowElement) => r.parentElement === table.tHead, isFoot = (r: HTMLTableRowElement) => r.parentElement === table.tFoot;
  return { title: titleOf(table), head: all.filter(isHead).map(cells), parts: [{ rows: all.filter((r) => !isHead(r) && !isFoot(r)).map(cells) }], foot: all.filter(isFoot).map(cells) };
}

export default function TableExportEnhancer() {
  const [paper, setPaper] = useState<{ table: PaperTable; shown: string } | null>(null);
  useEffect(() => {
    if (window.location.pathname.startsWith('/print/')) return;

    const enhance = () => {
      document.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
        // the shared DataGrid carries its own Export CSV — don't add a second one
        if (table.closest('.nos-dg, .fl-panel, .nf-print, [data-no-export]')) return;
        if (table.dataset.noExport === 'true' || table.dataset.exportEnhanced === 'true') return;
        table.dataset.exportEnhanced = 'true';

        const toolbar = document.createElement('div');
        toolbar.setAttribute('data-table-export-toolbar', 'true');
        toolbar.className = 'nos-dg-bar';
        const exportButton = document.createElement('button');
        exportButton.type = 'button';
        exportButton.textContent = 'Excel';
        exportButton.className = 'nos-dg-tool';
        exportButton.addEventListener('click', () => exportTable(table));
        const printButton = exportButton.cloneNode() as HTMLButtonElement;
        printButton.textContent = 'Print';
        printButton.addEventListener('click', () => setPaper({ table: onPaper(table), shown: shownFilters() }));
        const count = document.createElement('span');
        // the table lives on: a filter or a click changes its rows
        const tell = () => { const n = table.tBodies.length ? table.tBodies[0].rows.length : Math.max(0, table.rows.length - 1), text = `${n.toLocaleString()} ${n === 1 ? 'row' : 'rows'}`; if (count.textContent !== text) count.textContent = text; };
        tell(); new MutationObserver(tell).observe(table, { childList: true, subtree: true });
        count.style.cssText = 'margin-right:auto;font-size:var(--fs-sm);color:var(--nos-ink-2)';
        toolbar.append(count, exportButton, printButton);
        table.parentElement?.insertBefore(toolbar, table);
      });
    };

    enhance();
    const observer = new MutationObserver(() => enhance());
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return paper && <TablePrint {...paper} onClose={() => setPaper(null)} />;
}
