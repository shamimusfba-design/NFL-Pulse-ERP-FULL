'use client';
import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge, Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { storeJobOf, type Checklist } from '../../lib/trims-checklist';
import type { TrimsJob } from '../../lib/trims-store';
import { SidePanel, countText, dateCell } from './shared';

/** One file can hold hundreds of jobs: the job for the form is picked here. The newest checklist stands first. */
export default function ChecklistPicker({ lists, jobs, onPick, onClose }: { lists: Checklist[]; jobs: TrimsJob[]; onPick: (list: Checklist) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const sorted = useMemo(() => [...lists].sort((a, b) => b.updated.localeCompare(a.updated)).map((list) => ({ list, stored: storeJobOf(jobs, list) !== null })), [lists, jobs]);
  const q = text.trim().toLowerCase(), shown = sorted.filter(({ list: l }) => `${l.jobNo} ${l.buyer} ${l.styleNo}`.toLowerCase().includes(q));
  return (
    <SidePanel wide title="Choose the job" subtitle={countText(shown.length, 'checklist')} onClose={onClose} footer={<><span className="spacer" /><Button onClick={onClose}>Back</Button></>}>
      <label className="ts-search"><Search size={16} aria-hidden /><input type="text" value={text} placeholder="Job, buyer, style" aria-label="Search the checklists" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => {
        if (e.key === 'Enter' && shown.length === 1) { e.preventDefault(); onPick(shown[0].list); }
        if (e.key === 'ArrowDown') { const first = e.currentTarget.closest('[role=dialog]')?.querySelector<HTMLElement>('tbody tr[tabindex]'); if (first) { e.preventDefault(); first.focus(); } }
      }} /></label>
      <div className="ts-scroll">
        <table className="ts-table ts-choose" data-no-export="true">
          <thead><tr><th>Buyer</th><th>Job</th><th>Style</th><th>Checklist date</th><th>Order pcs</th><th>Items</th><th>Trims Store</th></tr></thead>
          <tbody>
            {shown.map(({ list: l, stored }) => (
              <tr key={l.jobNo} tabIndex={0} onClick={() => onPick(l)}>
                <td>{l.buyer}</td><td><strong>{l.jobNo}</strong></td><td>{l.styleNo}</td><td>{dateCell(l.updated)}</td><td>{fmtNum(l.orderQty)}</td><td>{l.items.length}</td><td>{stored ? <Badge tone="quiet">In the store</Badge> : <Badge tone="done">New</Badge>}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={7}>No checklist found</td></tr>}
          </tbody>
        </table>
      </div>
    </SidePanel>
  );
}
