'use client';
import React, { useState } from 'react';
import { fmtDate } from '../../lib/format';
import type { Meeting, PlanRow } from '../../lib/planning';
import { Field, LinePicker, post, SidePanel, Text } from '../fabric/kit';
import { Button } from '../ui';
import { jobText } from './parts';

type Act = Meeting['actionItems'][number];
const EMPTY: Act = { owner: '', department: '', action: '', dueDate: '', status: 'OPEN' };

/** A decision of the shipment meeting, with who does what by when. */
export function MeetingPanel({ jobs, job, meeting: m, today, can, onClose, onSaved }: { jobs: PlanRow[]; job?: PlanRow | null; meeting?: Meeting; today: string; can: boolean; onClose: () => void; onSaved: (t: string) => void }) {
  const [pick, setPick] = useState<PlanRow | null>(job || jobs.find((j) => j.id === m?.styleId) || null), [d, setD] = useState({ meetingDate: m?.meetingDate || today, bottleneck: m?.bottleneck || '', decision: m?.decision || '', revisedCommitmentDate: m?.revisedCommitmentDate || '' }), [acts, setActs] = useState<Act[]>(m?.actionItems.length ? m.actionItems : [EMPTY]);
  const act = (i: number, p: Partial<Act>) => setActs(acts.map((a, k) => (k === i ? { ...a, ...p } : a)));
  return (
    <SidePanel title={m ? `Meeting ${fmtDate(m.meetingDate)}` : 'Shipment meeting'} onClose={onClose} disabled={!pick || !d.decision.trim()} onSave={can ? async () => { await post('/planning/shipment-meetings', { id: m?.id, styleId: pick!.id, ...d, actionItems: acts.filter((a) => a.action.trim()) }); onSaved('Meeting saved'); } : undefined}>
      <LinePicker label="Job" rows={jobs.filter((j) => !j.shipped)} value={pick} onPick={(j) => !m && setPick(j)} text={jobText} sub={(j) => `${j.styleNo} · ${j.buyer} · ${fmtDate(j.ccd)}`} id={(j) => j.id} />
      <Field label="Meeting date"><Text type="date" value={d.meetingDate} onText={(v) => setD({ ...d, meetingDate: v })} /></Field>
      <Field label="New ship date"><Text type="date" value={d.revisedCommitmentDate} onText={(v) => setD({ ...d, revisedCommitmentDate: v })} /></Field>
      <Field label="Problem" wide><Text value={d.bottleneck} onText={(v) => setD({ ...d, bottleneck: v })} /></Field>
      <Field label="Decision" wide><Text value={d.decision} onText={(v) => setD({ ...d, decision: v })} /></Field>
      <div className="fl-f fl-wide">Actions<div className="pl-rows is-acts">{acts.map((a, i) => <div key={i}><Text aria-label="Who" placeholder="Who" value={a.owner} onText={(v) => act(i, { owner: v })} /><Text aria-label="Action" placeholder="Action" value={a.action} onText={(v) => act(i, { action: v })} /><Text aria-label="By" type="date" value={a.dueDate} onText={(v) => act(i, { dueDate: v })} /><input type="checkbox" aria-label="Done" title="Done" checked={a.status === 'DONE'} onChange={(e) => act(i, { status: e.target.checked ? 'DONE' : 'OPEN' })} /></div>)}</div>{can && <Button type="button" size="sm" onClick={() => setActs([...acts, EMPTY])}>+ Action</Button>}</div>
    </SidePanel>
  );
}
