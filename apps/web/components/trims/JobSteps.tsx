'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Badge } from '../ui';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { jobSteps, qtyText, type Step } from '../../lib/trims-history';
import { linePartsIn } from '../../lib/trims-name';
import type { StoreData, TrimsJob } from '../../lib/trims-store';
import { EditLines, moveLabel } from './HistoryView';
import { countText, dateCell } from './shared';

type Order = { itemId: string; day: string; supplier: string };
const OWN = { REQUISITION: { label: 'Requisition', tone: 'info' }, ACCEPTED: { label: 'Accepted', tone: 'info' }, ORDERED: { label: 'Ordered', tone: 'info' }, CLOSED: { label: 'Closed', tone: 'done' } } as const;
const labelOf = (s: Step) => (s.what in OWN ? OWN[s.what as keyof typeof OWN] : moveLabel({ type: s.what as Exclude<Step['what'], keyof typeof OWN>, qty: s.rows[0].qty ?? 0 }));

/** A job from its requisition to its closing. A step with several items opens below itself. */
export default function JobSteps({ job, data }: { job: TrimsJob; data: StoreData }) {
  const [orders, setOrders] = useState<Order[]>([]), [open, setOpen] = useState<string | null>(null);
  const linked = job.items.some((it) => it.checklistLineId);
  useEffect(() => {
    if (!linked) return;
    let alive = true;
    api(`/trims/orders?job=${encodeURIComponent(job.id)}`).then((list) => { if (alive && Array.isArray(list)) setOrders(list); }).catch(() => undefined); // without a server there are no order dates
    return () => { alive = false; };
  }, [job.id, linked]);
  const steps = useMemo(() => jobSteps(data, job, orders), [data, job, orders]);
  const parts = linePartsIn([job]), name = (r: Step['rows'][number]) => { const p = parts(r); return [p.name, p.colour, p.measure].filter(Boolean).join(' · '); };
  if (steps.length === 0) return null;
  return (
    <>
      <h3>History</h3>
      <div className="ts-scroll">
        <table className="ts-table ts-steps" data-no-export="true">
          <thead><tr><th>Date</th><th>Step</th><th>Item</th><th>Quantity</th><th>Challan / gate pass</th><th>Supplier / receiver</th><th>Entered by</th></tr></thead>
          <tbody>
            {steps.map((s) => {
              const many = s.rows.length > 1, on = open === s.key, l = labelOf(s), total = qtyText(s.rows.filter((r) => r.qty !== undefined).map((r) => ({ qty: r.qty!, unit: r.unit })));
              return (
                <React.Fragment key={s.key}>
                  <tr><td>{dateCell(s.day)}</td><td><Badge tone={l.tone}>{l.label}</Badge>{s.cancelled && <Badge tone="balance">Cancelled</Badge>}</td>
                    <td>{many ? <button type="button" className="ts-unfold" aria-expanded={on} onClick={() => setOpen(on ? null : s.key)}>{on ? <ChevronDown size={16} /> : <ChevronRight size={16} />}{countText(s.rows.length, 'item')}</button> : s.rows[0] && name(s.rows[0])}</td>
                    <td>{total}</td><td>{s.ref}</td><td>{s.party}</td><td>{s.by}</td></tr>
                  {many && on && s.rows.map((r, i) => <tr key={i} className="is-sub"><td /><td /><td>{name(r)}</td><td>{r.qty !== undefined && `${fmtNum(r.qty, Number.isInteger(r.qty) ? 0 : 2)} ${r.unit}`}</td><td /><td /><td /></tr>)}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <EditLines edits={(data.edits ?? []).filter((e) => e.jobId === job.id)} />
    </>
  );
}
