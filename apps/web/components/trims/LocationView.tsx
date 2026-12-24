'use client';
import React, { useMemo, useState } from 'react';
import { Badge, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import { getMasterRackBuyerColor } from '../../data/trims-master-racks';
import { EMPTY_SHELF, allocateJobs, buildShelfContents, editRack, inStockQty, shelfKey, type RackEdit, type ShelfLine, type StoreRack, type TrimsItem } from '../../lib/trims-store';
import { SidePanel, placeText, type ViewProps } from './shared';

const placeKey = (it: TrimsItem) => (it.rackNo ? shelfKey(it.rackNo, it.shelfNo) : '');

type OpenItem = (jobId: string, itemId: string) => void;

function Lines({ lines, onItem }: { lines: ShelfLine[]; onItem: OpenItem }) {
  return (
    <ul className="ts-lines">
      {lines.map((l) => (
        <li key={`${l.jobId}|${l.item.id}`}>
          <button type="button" className="ts-link" onClick={() => onItem(l.jobId, l.item.id)}>{l.jobNo}</button>
          <span>{l.item.itemName}</span>
          {l.inStock > 0 ? <b className="is-done">{fmtNum(l.inStock)} {l.item.unit}</b> : l.item.receivedQty > 0 ? <b>Issued</b> : <b className="is-mid">Due</b>}
        </li>
      ))}
    </ul>
  );
}

export default function LocationView({ data, jobs, filtered, update, canWrite, notify, openItem }: ViewProps & { filtered: boolean; openItem: OpenItem }) {
  const [rackId, setRackId] = useState<string | null>(null);
  const [noPlace, setNoPlace] = useState(false);
  const contents = useMemo(() => buildShelfContents(jobs), [jobs]);
  // A search that leaves only a few jobs also lists where their goods are.
  const found = filtered && jobs.length <= 3 ? jobs : [];
  const unplaced = useMemo(() => jobs.flatMap((j) => j.items.filter((it) => !it.rackNo && (inStockQty(it) > 0 || it.receivedQty <= 0)).map((item): ShelfLine => ({ jobId: j.id, jobNo: j.jobNo, buyer: j.buyer, item, inStock: inStockQty(item) }))), [jobs]);
  const rack = data.racks.find((r) => r.rackId === rackId) ?? null;

  return (
    <div className="ts-stack">
      <div className="ts-bar">
        <span className="spacer" />
        <div className="ts-key"><span><i className={filtered ? 'is-lit' : 'is-stored'} />In stock</span><span><i className="is-waiting" />Goods due</span><span><i />Empty</span></div>
        <Button onClick={() => setNoPlace(true)}>No place <b>{fmtNum(unplaced.length)}</b></Button>
      </div>
      {found.map((job) => (
        <Card key={job.id} title={`Job ${job.jobNo} · ${job.buyer}`}>
          <div className="ts-found">
            {[...new Map(job.items.map((it) => [placeKey(it), it])).entries()].map(([key, first]) => (
              <div key={key || 'none'} className={key ? '' : 'is-none'}>
                <strong>{placeText(first) || 'No place'}</strong>
                <Lines onItem={openItem} lines={job.items.filter((it) => placeKey(it) === key).map((item) => ({ jobId: job.id, jobNo: job.jobNo, buyer: job.buyer, item, inStock: inStockQty(item) }))} />
              </div>
            ))}
          </div>
        </Card>
      ))}
      {(['A', 'B'] as const).map((side) => (
        <section key={side} className="ts-side">
          <h3>Side {side}</h3>
          <div className="ts-racks">
            {data.racks.filter((r) => r.side === side).sort((a, b) => a.rackId.localeCompare(b.rackId)).map((r) => {
              const cells = r.shelves.map((s) => ({ s, c: contents.get(shelfKey(r.rackId, s.shelfNo)) ?? EMPTY_SHELF, hit: found.length > 0 && contents.has(shelfKey(r.rackId, s.shelfNo)) }));
              const jobCount = new Set(cells.flatMap(({ c }) => c.stored.map((l) => l.jobId))).size;
              return (
                <button key={r.rackId} type="button" className={`ts-rack ${!filtered ? '' : cells.some(({ c }) => c.stored.length > 0) ? 'is-lit' : cells.some(({ c }) => c.due.length > 0) ? '' : 'is-dim'}`} style={{ '--buyer': getMasterRackBuyerColor(r.dedicatedBuyer) } as React.CSSProperties} onClick={() => setRackId(r.rackId)}>
                  <span><strong>{r.rackId.replace('RACK-', '')}</strong><small>{r.dedicatedBuyer.replace(/^BS-/, '')}</small></span>
                  <span className="ts-cells">{cells.map(({ s, c, hit }) => <i key={s.shelfNo} className={hit ? 'is-hit' : c.stored.length ? (filtered ? 'is-lit' : 'is-stored') : c.due.length ? 'is-waiting' : ''}>{s.shelfNo}</i>)}</span>
                  <small>{jobCount} {jobCount === 1 ? 'job' : 'jobs'} in stock</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {noPlace && <SidePanel title="No place" subtitle={`${fmtNum(unplaced.length)} items`} onClose={() => setNoPlace(false)}><Lines lines={unplaced} onItem={openItem} /></SidePanel>}
      {rack && <RackPanel canWrite={canWrite} key={rack.rackId} rack={rack} contents={contents} buyers={[...new Set([...data.racks.map((r) => r.dedicatedBuyer), ...data.jobs.map((j) => j.buyer)])].sort()} onClose={() => setRackId(null)} onItem={openItem} onSave={async (edit) => {
        const ok = await update((d) => {
          const racks = d.racks.map((r) => (r.rackId === rack.rackId ? editRack(r, edit) : r));
          return { ...d, racks, jobs: allocateJobs(d.jobs, racks) };
        });
        if (ok) notify(`${rack.rackId} saved`);
        return ok;
      }} />}
    </div>
  );
}

function RackPanel({ rack, contents, buyers, onClose, onItem, onSave, canWrite }: { canWrite: boolean; rack: StoreRack; contents: ReturnType<typeof buildShelfContents>; buyers: string[]; onClose: () => void; onItem: OpenItem; onSave: (edit: RackEdit) => Promise<boolean> }) {
  const [edit, setEdit] = useState<{ buyer: string; plans: string[]; was: StoreRack } | null>(null);
  const save = async () => {
    if (!edit) return;
    const buyer = edit.buyer.trim().toUpperCase();
    const changed = edit.was.shelves.flatMap((x, i) => (edit.plans[i] === x.plannedItems.join(', ') ? [] : [[x.shelfNo, edit.plans[i]] as const]));
    const sameBuyer = !buyer || buyer === edit.was.dedicatedBuyer.toUpperCase();
    if (sameBuyer && changed.length === 0) return setEdit(null);
    const ok = await onSave({ buyer: sameBuyer ? undefined : buyer, plans: Object.fromEntries(changed) });
    if (ok) setEdit(null);
  };
  return (
    <SidePanel
      wide
      title={rack.rackId}
      subtitle={rack.dedicatedBuyer}
      onClose={onClose}
      footer={<><span className="spacer" />{edit ? <><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></> : canWrite && <Button onClick={() => setEdit({ was: rack, buyer: rack.dedicatedBuyer, plans: rack.shelves.map((s) => s.plannedItems.join(', ')) })}>Edit plan</Button>}</>}
    >
      {edit && <label className="ts-field"><span>Buyer</span><input type="text" list="ts-rack-buyers" value={edit.buyer} onChange={(e) => setEdit({ ...edit, buyer: e.target.value })} /><datalist id="ts-rack-buyers">{buyers.map((b) => <option key={b} value={b} />)}</datalist></label>}
      {rack.shelves.map((s, i) => {
        const c = contents.get(shelfKey(rack.rackId, s.shelfNo)) ?? EMPTY_SHELF;
        return (
          <details key={s.shelfNo} className="ts-shelf">
            <summary>
              <strong>{String(s.shelfNo).padStart(2, '0')}</strong>
              {edit
                ? <input type="text" aria-label={`Shelf ${s.shelfNo} plan`} value={edit.plans[i]} onClick={(e) => e.preventDefault()} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }} onChange={(e) => setEdit({ ...edit, plans: edit.plans.map((p, n) => (n === i ? e.target.value : p)) })} />
                : <span>{s.plannedItems.join(', ')}</span>}
              {c.stored.length > 0 && <Badge tone="info">{c.stored.length} in stock</Badge>}
              {c.due.length > 0 && <Badge tone="mid">{c.due.length} due</Badge>}
            </summary>
            <Lines lines={[...c.stored, ...c.due]} onItem={onItem} />
          </details>
        );
      })}
    </SidePanel>
  );
}
