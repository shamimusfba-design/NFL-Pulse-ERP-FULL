'use client';
import React, { useState } from 'react';
import { Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { cancelMovement, moveReceipt } from '../../lib/trims-correct';
import { sameItem } from '../../lib/trims-loans';
import { linePartsIn } from '../../lib/trims-name';
import type { Movement, StoreData } from '../../lib/trims-store';
import { moveLabel } from './HistoryView';
import ItemTarget, { type Target } from './ItemTarget';
import { Choice, SidePanel, countText, dateCell, type ViewProps } from './shared';

/** A wrong entry is cancelled, or a receipt goes to the right job. The entry itself stays in the history. */
export default function CorrectPanel({ moves, data, update, notify, onClose }: { moves: Movement[]; data: StoreData; onClose: () => void } & Pick<ViewProps, 'update' | 'notify'>) {
  const [way, setWay] = useState<'CANCEL' | 'MOVE'>('CANCEL'), [target, setTarget] = useState<Target | null>(null), [reason, setReason] = useState(''), [saving, setSaving] = useState(false);
  const receipts = moves.every((m) => m.type === 'RECEIVE'), first = moves[0], parts = linePartsIn(data.jobs);
  const item = data.jobs.find((j) => j.id === first.jobId)?.items.find((it) => it.id === first.itemId);
  const pass = moves.length === 1 && first.type === 'ISSUE' ? data.gatePasses.find((g) => g.no === first.ref) : undefined;
  const save = async () => {
    setSaving(true);
    let problem = '';
    const ok = await update((d) => {
      let next = d; problem = '';
      for (const m of moves) {
        const r = way === 'CANCEL' ? cancelMovement(next, m.id, reason.trim()) : moveReceipt(next, m.id, target!.job.id, moves.length === 1 ? target!.itemId : sameItem(target!.job, data.jobs.find((j) => j.id === m.jobId)!.items.find((it) => it.id === m.itemId)!)?.id ?? '', reason.trim());
        if (typeof r === 'string') { problem = r; return d; } // all or nothing
        next = r;
      }
      return next;
    });
    setSaving(false);
    if (problem) return notify(problem, 'err');
    if (ok) { notify(way === 'CANCEL' ? `${countText(moves.length, 'entry').replace('entrys', 'entries')} cancelled` : `Moved to job ${target!.job.jobNo}`); onClose(); }
  };
  return (
    <SidePanel popup title="Correct entry" subtitle={`Job ${first.jobNo} · ${first.buyer}`} onClose={onClose}
      footer={<><span className="spacer" /><Button onClick={onClose}>Close</Button>{way === 'CANCEL'
        ? <Button variant="danger" data-enter="save" disabled={!reason.trim() || saving} onClick={save}>{pass ? 'Cancel gate pass' : 'Cancel entry'}</Button>
        : <Button variant="primary" data-enter="save" disabled={!reason.trim() || !target || saving} onClick={save}>Move</Button>}</>}>
      {receipts && item && <Choice label="Correction" value={way} onChange={setWay} options={[{ key: 'CANCEL', label: 'Cancel' }, { key: 'MOVE', label: 'Move to another job' }]} />}
      <ul className="ts-moves">
        {pass ? pass.lines.map((l) => <li key={l.itemId}><span>{l.itemName}</span><b>{fmtNum(l.qty)} {l.unit}</b></li>)
          : moves.map((m) => { const p = parts(m), l = moveLabel(m); return <li key={m.id}><span>{[p.name, p.colour, p.measure].filter(Boolean).join(' · ')}<small>{[l.label, dateCell(m.day), m.ref].filter(Boolean).join(' · ')}</small></span><b>{fmtNum(Math.abs(m.qty))} {m.unit}</b></li>; })}
      </ul>
      {way === 'MOVE' && item && <ItemTarget jobs={data.jobs.filter((j) => !j.closedAt)} item={item} target={target} onChange={setTarget} many={moves.length > 1} />}
      <label className="ts-field"><span>Reason *</span><input type="text" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    </SidePanel>
  );
}
