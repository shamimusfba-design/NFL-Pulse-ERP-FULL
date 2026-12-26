'use client';
import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui';
import { storeBuyer } from '../../lib/trims-buyer';
import { LISTED_BUYERS, nameKey } from '../../lib/trims-common-items';
import { partsOf } from '../../lib/trims-name';
import { ALL_OF_TYPE, checkPlaces, placeFinder, placeItemText, placeRows, placesFromPaste, withPlaceRows, type PlaceRow } from '../../lib/trims-places';
import type { StoreData } from '../../lib/trims-store';
import { PlaceSelect, SidePanel, countText } from './shared';

const blank = (buyer = ''): PlaceRow => ({ buyer, item: '', rackNo: '', shelfNo: '' });

/** Which rack and shelf an item of a buyer always goes to. */
export default function FixedPlaces({ data, canWrite, save, onClose }: { data: StoreData; canWrite: boolean; save: (rows: PlaceRow[]) => Promise<boolean>; onClose: () => void }) {
  const [rows, setRows] = useState<PlaceRow[]>(() => { const saved = placeRows(data.places).map((r) => ({ ...r, item: placeItemText(r.item) })); return saved.length > 0 || !canWrite ? saved : [blank()]; });
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const buyers = useMemo(() => [...new Set([...LISTED_BUYERS, ...data.jobs.map((j) => storeBuyer(j.buyer)), ...rows.map((r) => r.buyer)])].filter(Boolean).sort(), [data.jobs, rows]);
  const names = useMemo(() => [...new Map(data.jobs.flatMap((j) => j.items).map((it) => { const { name } = partsOf(it); return [nameKey(name), name] as const; })).values()].sort(), [data.jobs]);
  const set = (i: number, patch: Partial<PlaceRow>) => { setErrors([]); setRows(rows.map((r, n) => (n === i ? { ...r, ...patch } : r))); };
  /** How many items of the store each row is for: 0 shows a name that no item has. */
  const counts = useMemo(() => {
    const lists = withPlaceRows([], rows.map((r, i) => ({ ...r, rackNo: String(i), shelfNo: '-' }))), find = placeFinder(lists), n = rows.map(() => 0);
    for (const j of data.jobs) for (const it of j.items) { const hit = find(j.buyer, it); if (hit) n[Number(hit.rackNo)]++; }
    return n;
  }, [rows, data.jobs]);
  const paste = (text: string) => { const got = placesFromPaste(text, data.racks); if (got.length > 0) setRows([...rows.filter((r) => r.item.trim() || r.rackNo), ...got]); };

  const submit = async () => {
    const found = checkPlaces(rows);
    setErrors(found);
    if (found.length > 0) return;
    setSaving(true);
    if (!(await save(rows))) setSaving(false);
  };
  return (
    <SidePanel
      wide
      title="Fixed places"
      subtitle={countText(rows.filter((r) => r.item.trim()).length, 'item')}
      onClose={onClose}
      footer={canWrite && <><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={saving} onClick={submit}>Save</Button></>}
    >
      {errors.length > 0 && <div className="ts-errors" role="alert">{errors.slice(0, 5).map((e) => <p key={e}>{e}</p>)}</div>}
      <fieldset className="ts-plain" disabled={!canWrite}>
        <div className="ts-scroll">
          <table className="ts-table ts-entry ts-fixed" data-no-export="true">
            <thead><tr><th>Buyer</th><th>Item</th><th>Rack / shelf</th><th>Items in store</th><th aria-label="Remove" /></tr></thead>
            <tbody onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/[\t\n]/.test(t.replace(/\r?\n$/, ''))) { e.preventDefault(); paste(t); } }}>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td><select aria-label={`Buyer, line ${i + 1}`} value={r.buyer} onChange={(e) => set(i, { buyer: e.target.value })}><option value="">All buyers</option>{buyers.map((b) => <option key={b}>{b}</option>)}</select></td>
                  <td><input type="text" list="ts-fixed-items" aria-label={`Item, line ${i + 1}`} value={r.item} onChange={(e) => set(i, { item: e.target.value })} /></td>
                  <td><PlaceSelect racks={data.racks} rackNo={r.rackNo} shelfNo={r.shelfNo} onChange={(rackNo, shelfNo) => set(i, { rackNo, shelfNo })} /></td>
                  <td>{r.item.trim() && counts[i]}</td>
                  <td>{canWrite && <button type="button" className="ts-icon" aria-label={`Remove line ${i + 1}`} title="Remove" onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 size={15} /></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>
      <datalist id="ts-fixed-items">{ALL_OF_TYPE.map((t) => <option key={t.item} value={t.text} />)}{names.map((n) => <option key={n} value={n} />)}</datalist>
      {canWrite && <div className="ts-bar">
        <Button size="sm" onClick={() => setRows([...rows, blank(rows.at(-1)?.buyer)])}><Plus size={14} />Add item</Button>
        <Button size="sm" title="Buyer, Item, Rack, Shelf" onClick={async () => { try { paste(await navigator.clipboard.readText()); } catch { setErrors(['Click a cell and press Ctrl+V.']); } }}><ClipboardPaste size={14} />Paste from Excel</Button>
      </div>}
    </SidePanel>
  );
}
