'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { Alert, Badge } from '../ui';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { partsOf } from '../../lib/trims-name';
import { changesOf, factOf, isPast, orderFacts, planChecklists, type Checklist, type ChecklistChange, type OrderFact } from '../../lib/trims-checklist';
import type { TrimsItem, TrimsJob } from '../../lib/trims-store';
import { countText, dateCell } from './shared';

type Group = 'IMPORT' | 'PAST' | 'SAME';
const GROUPS: { key: Group; label: string }[] = [{ key: 'IMPORT', label: 'To import' }, { key: 'PAST', label: 'Old jobs' }, { key: 'SAME', label: 'Nothing new' }];
const NO_FACTS = new Map<string, OrderFact>();

export const loadOrderFacts = (): Promise<Map<string, OrderFact>> => api('/merch/bulk/jobs?all=1').then((d) => (Array.isArray(d?.rows) ? orderFacts(d.rows) : NO_FACTS)).catch(() => NO_FACTS);
/** Ship dates and shipped jobs from the orders, where the ERP can be asked. The import works without them. */
export function useOrderFacts(wanted: boolean) {
  const [facts, setFacts] = useState(NO_FACTS);
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    void loadOrderFacts().then((f) => { if (alive) setFacts(f); });
    return () => { alive = false; };
  }, [wanted]);
  return facts;
}

/** Jobs a person ticked or unticked; the others follow the suggestion. */
export type Picks = Map<string, boolean>;

export interface PlanRow { change: ChecklistChange; group: Group; picked: boolean; shipDate: string }

export function usePlan(jobs: TrimsJob[], lists: Checklist[], facts: Map<string, OrderFact>, picks: Picks, today: string): PlanRow[] {
  const plan = useMemo(() => planChecklists(jobs, lists, today), [jobs, lists, today]);
  return useMemo(() => plan.map((change) => {
    const fact = factOf(facts, change.list), group: Group = changesOf(change) === 0 ? 'SAME' : isPast(change, fact, today) ? 'PAST' : 'IMPORT';
    // A quantity that a person may have corrected in the store changes only when the checklist is newer, or when it is ticked.
    const sure = group === 'IMPORT' && (change.changed.length === 0 || change.list.updated > (jobs.find((j) => j.id === change.job.id)?.requestDate ?? ''));
    return { change, group, picked: group !== 'SAME' && (picks.get(change.list.jobNo) ?? sure), shipDate: change.job.shipmentDate || (change.isNew && fact?.shipDate) || '' };
  }), [plan, facts, picks, jobs, today]);
}

export default function ChecklistReview({ rows, noJob, setPicks }: { rows: PlanRow[]; noJob: string[]; setPicks: (change: (p: Picks) => Picks) => void }) {
  const count = (g: Group) => rows.filter((r) => r.group === g).length;
  const [chosen, setChosen] = useState<Group | null>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const group = chosen ?? GROUPS.find((g) => count(g.key) > 0)?.key ?? 'IMPORT';
  const q = text.trim().toLowerCase();
  const shown = rows.filter((r) => (q ? `${r.change.job.jobNo} ${r.change.job.buyer} ${r.change.list.styleNo}`.toLowerCase().includes(q) : r.group === group));
  const ticked = shown.filter((r) => r.picked).length, tickable = shown.filter((r) => r.group !== 'SAME');
  const pick = (list: PlanRow[], on: boolean) => setPicks((p) => { const next = new Map(p); list.forEach((r) => next.set(r.change.list.jobNo, on)); return next; });

  return (
    <>
      {noJob.length > 0 && <Alert tone="warn">{`No job number, left out: ${noJob.slice(0, 10).join(', ')}${noJob.length > 10 ? ` and ${noJob.length - 10} more` : ''}`}</Alert>}
      <div className="ts-bar">
        <div className="ts-chips">
          {GROUPS.filter((g) => count(g.key) > 0).map((g) => <button key={g.key} type="button" className={!q && group === g.key ? 'is-on' : ''} aria-pressed={!q && group === g.key} onClick={() => { setChosen(g.key); setText(''); }}>{g.label}<b>{fmtNum(count(g.key))}</b></button>)}
        </div>
        <label className="ts-search"><Search size={16} aria-hidden /><input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Job, buyer, style" aria-label="Search the checklists" /></label>
      </div>
      <div className="ts-plan-scroll" data-no-export>
        <table className="ts-table ts-plan">
          <thead><tr>
            <th><input type="checkbox" aria-label="Tick all" disabled={!tickable.length} checked={tickable.length > 0 && ticked === tickable.length} ref={(el) => { if (el) el.indeterminate = ticked > 0 && ticked < tickable.length; }} onChange={(e) => pick(tickable, e.target.checked)} /></th>
            <th>Buyer</th><th>Job</th><th>Style</th><th>Checklist date</th><th>Ship date</th><th>Order pcs</th><th>Items</th><th>Trims Store</th>
          </tr></thead>
          <tbody>
            {shown.map((r) => {
              const { change: c } = r, key = c.list.jobNo, isOpen = open === key;
              return (
                <React.Fragment key={key}>
                  <tr className={isOpen ? 'is-open' : ''}>
                    <td><input type="checkbox" aria-label={`Import ${key}`} disabled={r.group === 'SAME'} checked={r.picked} onChange={(e) => pick([r], e.target.checked)} /></td>
                    <td>{c.job.buyer}</td>
                    <td><button type="button" className="ts-link" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>{isOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}{c.job.jobNo}</button></td>
                    <td>{c.list.styleNo}</td><td>{dateCell(c.list.updated)}</td><td>{dateCell(r.shipDate)}</td><td>{fmtNum(c.list.orderQty)}</td><td>{c.list.items.length}</td>
                    <td><Outcome c={c} /></td>
                  </tr>
                  {isOpen && <tr className="ts-plan-items"><td colSpan={9}><Items c={c} /></td></tr>}
                </React.Fragment>
              );
            })}
            {shown.length === 0 && <tr><td colSpan={9}>No checklist found</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Outcome({ c }: { c: ChecklistChange }) {
  if (c.isNew) return <Badge tone="done">New job</Badge>;
  if (changesOf(c) === 0) return <Badge tone="quiet">Nothing new</Badge>;
  return <span className="ts-plan-badges">
    {c.added.length > 0 && <Badge tone="done">{`+${countText(c.added.length, 'item')}`}</Badge>}
    {c.filled.length + c.changed.length > 0 && <Badge tone="mid">{countText(c.filled.length + c.changed.length, 'quantity').replace('quantitys', 'quantities')}</Badge>}
    {c.removed.length > 0 && <Badge tone="balance">{`-${countText(c.removed.length, 'item')}`}</Badge>}
  </span>;
}

/** The items of the job as the store will have them. */
function Items({ c }: { c: ChecklistChange }) {
  const from = new Map(c.changed.map((x) => [x.item.id, x.from])), added = new Set(c.added.map((i) => i.id)), filled = new Set(c.filled.map((i) => i.id)), marked = new Set(c.marked.map((i) => i.id));
  const state = (it: TrimsItem) => (added.has(it.id) ? !c.isNew && <Badge tone="done">New</Badge> : filled.has(it.id) ? <Badge tone="mid">Quantity added</Badge> : from.has(it.id) ? <Badge tone="mid">{`Was ${fmtNum(from.get(it.id)!)}`}</Badge> : marked.has(it.id) ? <Badge tone="info">Import item</Badge> : <Badge tone="quiet">Stays</Badge>);
  return (
    <table className="ts-table">
      <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Quantity</th><th>Extra %</th><th>Required</th><th>Unit</th><th>Supplier</th><th /></tr></thead>
      <tbody>
        {c.job.items.map((it) => (
          <tr key={it.id}>
            <td>{partsOf(it).name}</td><td>{partsOf(it).colour}</td><td>{partsOf(it).measure}</td><td>{it.requiredQty ? fmtNum(it.requiredQty) : ''}</td><td>{it.wastagePct || ''}</td>
            <td>{it.totalOrderQty > 0 ? <strong>{fmtNum(it.totalOrderQty)}</strong> : <Badge tone="mid">Quantity missing</Badge>}</td><td>{it.unit}</td><td>{it.supplierName}</td><td>{state(it)}</td>
          </tr>
        ))}
        {c.removed.map((it) => <tr key={it.id}><td>{partsOf(it).name}</td><td>{partsOf(it).colour}</td><td>{partsOf(it).measure}</td><td colSpan={5} /><td><Badge tone="balance">Removed</Badge></td></tr>)}
      </tbody>
    </table>
  );
}
