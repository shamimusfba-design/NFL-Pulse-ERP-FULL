'use client';

import { useEffect } from 'react';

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

function csvEscape(value: string) {
  // Prevent spreadsheet formula injection while preserving ordinary values.
  const safe = /^[\s]*[=+@]/.test(value) || /^[\s]*-[0-9]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

function exportTable(table: HTMLTableElement) {
  const rows = Array.from(table.rows).map((row) =>
    Array.from(row.cells).map((cell) => {
      if (cell.querySelector('button') || cell.hasAttribute('data-export-ignore')) return '';
      return cellValue(cell);
    })
  );
  const csv = '\uFEFF' + rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const title = (table.closest('[data-table-title]')?.getAttribute('data-table-title')
    || document.title || 'NOS-table').trim();
  link.href = url;
  link.download = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function TableExportEnhancer() {
  useEffect(() => {
    if (window.location.pathname.startsWith('/print/')) return;

    const enhance = () => {
      document.querySelectorAll<HTMLTableElement>('table').forEach((table) => {
        // the shared DataGrid carries its own Export CSV — don't add a second one
        if (table.closest('.nos-dg, .fl-panel, [data-no-export]')) return;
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
        const count = document.createElement('span');
        // the table lives on: a filter or a click changes its rows
        const tell = () => { const n = table.tBodies.length ? table.tBodies[0].rows.length : Math.max(0, table.rows.length - 1), text = `${n.toLocaleString()} ${n === 1 ? 'row' : 'rows'}`; if (count.textContent !== text) count.textContent = text; };
        tell(); new MutationObserver(tell).observe(table, { childList: true, subtree: true });
        count.style.cssText = 'margin-right:auto;font-size:var(--fs-sm);color:var(--nos-ink-2)';
        toolbar.append(count, exportButton);
        table.parentElement?.insertBefore(toolbar, table);
      });
    };

    enhance();
    const observer = new MutationObserver(() => enhance());
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return null;
}
