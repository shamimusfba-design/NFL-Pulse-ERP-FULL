'use client';
import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui';
import { TRIMS_UNITS } from '../../lib/trims-store';
import type { CommonItem } from '../../lib/trims-common-items';
import type { TrimsUnit } from '../../lib/trims-workbook-parser';
import { SidePanel } from './shared';

/** The items that every new job of a buyer starts with. */
export default function CommonItems({ buyer, items, names, save, onClose }: { buyer: string; items: CommonItem[]; names: string[]; save: (items: CommonItem[]) => Promise<void>; onClose: () => void }) {
  const [lines, setLines] = useState<CommonItem[]>(items);
  const [saving, setSaving] = useState(false);
  const set = (i: number, patch: Partial<CommonItem>) => setLines(lines.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  return (
    <SidePanel
      title="Common items"
      subtitle={buyer}
      onClose={onClose}
      footer={<><span className="spacer" /><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={saving} onClick={async () => { setSaving(true); await save(lines); setSaving(false); }}>Save</Button></>}
    >
      <table className="ts-table ts-entry" data-no-export="true">
        <thead><tr><th>Item</th><th>Unit</th><th aria-label="Remove" /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td><input type="text" list="ts-common" aria-label={`Item, line ${i + 1}`} value={l.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
              <td><select aria-label={`Unit, line ${i + 1}`} value={l.unit} onChange={(e) => set(i, { unit: e.target.value as TrimsUnit })}>{TRIMS_UNITS.map((u) => <option key={u}>{u}</option>)}</select></td>
              <td><button type="button" className="ts-icon" aria-label={`Remove line ${i + 1}`} title="Remove" onClick={() => setLines(lines.filter((_, n) => n !== i))}><Trash2 size={15} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <datalist id="ts-common">{names.map((v) => <option key={v} value={v} />)}</datalist>
      <Button size="sm" onClick={() => setLines([...lines, { name: '', unit: 'PCS' }])}><Plus size={14} />Add item</Button>
    </SidePanel>
  );
}
