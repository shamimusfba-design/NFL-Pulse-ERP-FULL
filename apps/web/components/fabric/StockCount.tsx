'use client';
import React, { useMemo, useState } from 'react';
import { todayDhaka } from '../production/floor';
import { Button } from '../ui';
import { Facts, Field, kg, SidePanel, Text, useDesk } from './kit';
import { Rack, StoreKind } from './shelves';
import { countChanges, countSheet, readCount } from './stock-count';
import { storeRole } from './StoreParts';

type Row = Record<string, any>;
type Props = { kind: StoreKind; desk: ReturnType<typeof useDesk<Record<string, Row[]>>>; racks: Rack[]; rows: Row[]; shown: Row[]; onClose: () => void; onDone: (t: string) => void };

/** Count sheet out, count sheet in. The sheet holds the lines the filter shows. */
export default function CountPanel({ kind, desk, racks, rows, shown, onClose, onDone }: Props) {
  const [sheet, setSheet] = useState<unknown[][] | null>(null), [bad, setBad] = useState(''), [gone, setGone] = useState(false), [why, setWhy] = useState('Stock count');
  const by = { d: todayDhaka(), by: storeRole(kind) }, inStore = shown.filter((r) => r.physical > 0.5);
  const read = useMemo(() => { if (!sheet) return null; try { return { ...readCount(sheet, rows, racks, gone), fail: '' }; } catch (e: any) { return { lines: [], blank: 0, errors: [], fail: e.message as string }; } }, [sheet, rows, racks, gone]);
  const change = useMemo(() => (read ? countChanges(read.lines, rows, why.trim(), by) : null), [read, rows, why]); // eslint-disable-line react-hooks/exhaustive-deps
  const blankSheet = async () => {
    const XLSX = await import('xlsx'), book = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(countSheet(shown));
    ws['!cols'] = [7, 14, 14, 7, 28, 24, 8, 8, 10, 11, 13, 11].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(book, ws, 'Stock count'); XLSX.writeFile(book, `${kind}-stock-count-${todayDhaka()}.xlsx`);
  };
  const pick = async (file?: File) => {
    setSheet(null); setBad(''); if (!file) return;
    try { const XLSX = await import('xlsx'), book = XLSX.read(await file.arrayBuffer()), ws = book.Sheets['Stock count'] || book.Sheets[book.SheetNames[0]]; setSheet(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }) as unknown[][]); } catch { setBad('This file cannot be read'); }
  };
  const save = async () => {
    const c = change!; await desk.save((s) => ({ ...(c.adj.length ? { adj: [...s.adj, ...c.adj] } : {}), ...(c.mv.length ? { mv: [...s.mv, ...c.mv] } : {}) }));
    await desk.load(); onDone(`${read!.lines.length} lines counted`);
  };
  const zero = read && gone ? read.lines.filter((l) => l.rows.every((x) => !x.kg)) : [];
  const changed = change ? change.adj.length + change.mv.length : 0, error = bad || read?.fail, errors = read?.errors || [];
  return (
    <SidePanel title="Stock count" onClose={onClose} onSave={save} disabled={!changed || errors.length > 0 || Boolean(error)} tone={zero.length ? 'danger' : 'primary'} saveLabel="Save count" extra={<Button type="button" disabled={!inStore.length} onClick={blankSheet}>Count sheet</Button>}>
      <Facts rows={[['On the sheet', `${kg(inStore.length)} lines`], ['Stock', `${kg(inStore.reduce((a, r) => a + r.physical, 0))} kg`]]} />
      <Field label="Filled sheet" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></Field>
      <label className="fl-wide" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}><input type="checkbox" checked={gone} onChange={(e) => setGone(e.target.checked)} />Blank rows are no longer in the store</label>
      {error && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{error}</div>}
      {read && !error && <Facts rows={[['Counted', `${kg(read.lines.length)} lines`], ['Not counted', read.blank > 0 && `${kg(read.blank)} rows`], ['Set to 0 kg', zero.length > 0 && `${kg(zero.length)} lines`], ['Less than the ERP', change!.less > 0 && `${kg(change!.less)} kg`], ['More than the ERP', change!.more > 0 && `${kg(change!.more)} kg`], ['Shelf changes', change!.mv.length > 0 && kg(change!.mv.length)]]} />}
      {errors.length > 0 && <div className="fl-wide" role="alert" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{errors.slice(0, 8).map((e) => <div key={e}>{e}</div>)}{errors.length > 8 && <div>{errors.length - 8} more</div>}</div>}
      <Field label="Reason" wide><Text required value={why} onText={setWhy} /></Field>
    </SidePanel>
  );
}
