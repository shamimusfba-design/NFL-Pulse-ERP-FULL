/** The one way a table goes to Excel. A value that Excel would run as a formula is kept as text; plain numbers stay numbers. */
export function csvCell(value: string) {
  const safe = /^\s*[=+@]/.test(value) || (/^\s*-\s*[0-9]/.test(value) && !/^-[\d,]*\.?\d*$/.test(value)) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
export const csvOf = (rows: string[][]) => `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
export const fileName = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'table';
export function saveCsv(title: string, rows: string[][]) {
  const url = URL.createObjectURL(new Blob([csvOf(rows)], { type: 'text/csv;charset=utf-8;' })), a = document.createElement('a');
  a.href = url; a.download = `${fileName(title)}.csv`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
