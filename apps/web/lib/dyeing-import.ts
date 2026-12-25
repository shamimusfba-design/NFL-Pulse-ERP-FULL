import { readBook } from '../../api/src/dyeing/report.sheet';
/** The reading itself is shared with the server, which takes the same report in with the factory's other files. */
export * from '../../api/src/dyeing/report.sheet';
export async function readDyeingFile(file: File) {
  const XLSX = await import('xlsx'), book = XLSX.read(await file.arrayBuffer(), { cellDates: true });
  return readBook({ names: book.SheetNames, rows: (n) => XLSX.utils.sheet_to_json(book.Sheets[n], { header: 1, raw: true }) as unknown[][] });
}
