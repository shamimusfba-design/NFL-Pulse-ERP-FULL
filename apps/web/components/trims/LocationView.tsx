'use client';
import React, { useMemo, useState } from 'react';
import { Badge, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import { getMasterRackBuyerColor } from '../../data/trims-master-racks';
import { EMPTY_SHELF, allocateJobs, buildShelfContents, confirmShelf, inStockQty, isSuggested, shelfKey, type ShelfLine, type StoreRack, type TrimsItem } from '../../lib/trims-store';
import { SidePanel, countText, placeText, shelfTone, type ViewProps } from './shared';

const placeKey = (it: TrimsItem) => (it.rackNo ? `${shelfKey(it.rackNo, it.shelfNo)}|${isSuggested(it)}` : '');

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
        <div className="ts-key"><span><i className={filtered ? 'is-lit' : 'is-stored'} />In stock</span>{!filtered && <span><i className="is-suggested" />Suggested place</span>}<span><i className="is-waiting" />Goods due</span><span><i />Empty</span></div>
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
              const countJobs = (suggested: boolean) => new Set(cells.flatMap(({ c }) => c.stored.filter((l) => isSuggested(l.item) === suggested).map((l) => l.jobId))).size;
              const real = countJobs(false), suggested = countJobs(true);
              return (
                <button key={r.rackId} type="button" className={`ts-rack ${!filtered ? '' : cells.some(({ c }) => c.stored.length > 0) ? 'is-lit' : cells.some(({ c }) => c.due.length > 0) ? '' : 'is-dim'}`} style={{ '--buyer': getMasterRackBuyerColor(r.dedicatedBuyer) } as React.CSSProperties} onClick={() => setRackId(r.rackId)}>
                  <span><strong>{r.rackId.replace('RACK-', '')}</strong><small>{r.dedicatedBuyer.replace(/^BS-/, '')}</small></span>
                  <span className="ts-cells">{cells.map(({ s, c, hit }) => <i key={s.shelfNo} className={hit ? 'is-hit' : filtered && c.stored.length ? `is-lit ${shelfTone(c) === 'is-suggested' ? 'is-unsure' : ''}` : shelfTone(c)}>{s.shelfNo}</i>)}</span>
                  <small>{real > 0 || !suggested ? `${countText(real, 'job')} in stock` : `${countText(suggested, 'job')} suggested`}</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {noPlace && <SidePanel title="No place" subtitle={`${fmtNum(unplaced.length)} items`} onClose={() => setNoPlace(false)}><Lines lines={unplaced} onItem={openItem} /></SidePanel>}
      {rack && <RackPanel canWrite={canWrite} key={rack.rackId} rack={rack} contents={contents} buyers={[...new Set([...data.racks.map((r) => r.dedicatedBuyer), ...data.jobs.map((j) => j.buyer)])].sort()} onClose={() => setRackId(null)} onItem={openItem} onBuyer={async (buyer) => {
        const ok = await update((d) => {
          const racks = d.racks.map((r) => (r.rackId === rack.rackId ? { ...r, dedicatedBuyer: buyer } : r));
          return { ...d, racks, jobs: allocateJobs(d.jobs, racks) };
        });
        if (ok) notify(`${rack.rackId} saved`);
        return ok;
      }} onConfirm={async (shelfNo) => {
        if (await update((d) => ({ ...d, jobs: confirmShelf(d.jobs, rack.rackId, shelfNo) }))) notify(`Shelf ${shelfNo} confirmed`);
      }} />}
    </div>
  );
}

function RackPanel({ rack, contents, buyers, onClose, onItem, onBuyer, onConfirm, canWrite }: { canWrite: boolean; rack: StoreRack; contents: ReturnType<typeof buildShelfContents>; buyers: string[]; onClose: () => void; onItem: OpenItem; onBuyer: (buyer: string) => Promise<boolean>; onConfirm: (shelfNo: number) => void }) {
  const [buyer, setBuyer] = useState<string | null>(null);
  const save = async () => {
    const next = (buyer ?? '').trim().toUpperCase();
    if (!next || next === rack.dedicatedBuyer.toUpperCase() || await onBuyer(next)) setBuyer(null);
  };
  return (
    <SidePanel
      wide
      title={`Rack ${rack.rackId.replace('RACK-', '')}`}
      subtitle={rack.dedicatedBuyer}
      onClose={onClose}
      footer={<><span className="spacer" />{buyer !== null ? <><Button onClick={() => setBuyer(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></> : canWrite && <Button onClick={() => setBuyer(rack.dedicatedBuyer)}>Change buyer</Button>}</>}
    >
      {buyer !== null && <label className="ts-field"><span>Buyer</span><input type="text" list="ts-rack-buyers" value={buyer} onChange={(e) => setBuyer(e.target.value)} /><datalist id="ts-rack-buyers">{buyers.map((b) => <option key={b} value={b} />)}</datalist></label>}
      {rack.shelves.map((s) => {
        const c = contents.get(shelfKey(rack.rackId, s.shelfNo)) ?? EMPTY_SHELF;
        const suggested = c.stored.filter((l) => isSuggested(l.item)).length;
        const jobNos = [...new Set([...c.stored, ...c.due].map((l) => l.jobNo))];
        return (
          <details key={s.shelfNo} className="ts-shelf">
            <summary>
              <strong>{s.shelfNo}</strong>
              <span>{jobNos.slice(0, 4).join(', ')}{jobNos.length > 4 && ` +${jobNos.length - 4}`}</span>
              {c.stored.length > suggested && <Badge tone="info">{c.stored.length - suggested} in stock</Badge>}
              {suggested > 0 && <Badge tone="quiet">{suggested} suggested</Badge>}
              {c.due.length > 0 && <Badge tone="mid">{c.due.length} due</Badge>}
              {canWrite && suggested > 0 && <Button size="sm" onClick={(e: React.MouseEvent) => { e.preventDefault(); onConfirm(s.shelfNo); }}>Confirm</Button>}
            </summary>
            <Lines lines={[...c.stored, ...c.due]} onItem={onItem} />
          </details>
        );
      })}
    </SidePanel>
  );
}
