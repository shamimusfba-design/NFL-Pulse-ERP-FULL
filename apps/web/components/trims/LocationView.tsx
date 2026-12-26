'use client';
import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Badge, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import { storeBuyer } from '../../lib/trims-workbook-parser';
import { getMasterRackBuyerColor } from '../../data/trims-master-racks';
import { EMPTY_SHELF, allocateJobs, buildShelfContents, confirmShelf, inStockQty, isSuggested, rackGoods, shelfKey, type ShelfLine, type StoreRack, type TrimsItem } from '../../lib/trims-store';
import { placeRows, withPlaceRows } from '../../lib/trims-places';
import FixedPlaces from './FixedPlaces';
import GoodsTable from './GoodsTable';
import { SidePanel, countText, placeText, shelfTone, type ViewProps } from './shared';

const placeKey = (it: TrimsItem) => (it.rackNo ? `${shelfKey(it.rackNo, it.shelfNo)}|${isSuggested(it)}` : '');

type OpenItem = (jobId: string, itemId: string) => void;

export default function LocationView({ data, jobs, filtered, update, canWrite, notify, openJob, openItem, printBin }: ViewProps & { filtered: boolean; openItem: OpenItem }) {
  const [rackId, setRackId] = useState<string | null>(null);
  const [noPlace, setNoPlace] = useState(false);
  const [fixing, setFixing] = useState(false);
  const contents = useMemo(() => buildShelfContents(jobs), [jobs]);
  // A search that leaves only a few jobs also lists where their goods are.
  const found = filtered && jobs.length <= 3 ? jobs : [];
  const unplaced = useMemo(() => jobs.flatMap((j) => j.items.filter((it) => !it.rackNo && (inStockQty(it) > 0 || (it.receivedQty <= 0 && it.totalOrderQty > 0))).map((item): ShelfLine => ({ jobId: j.id, jobNo: j.jobNo, buyer: j.buyer, item, inStock: inStockQty(item) }))), [jobs]);
  const rack = data.racks.find((r) => r.rackId === rackId) ?? null;

  return (
    <div className="ts-stack">
      <div className="ts-bar">
        <span className="spacer" />
        <div className="ts-key"><span><i className={filtered ? 'is-lit' : 'is-stored'} />In stock</span>{!filtered && <span><i className="is-suggested" />Suggested place</span>}<span><i className="is-waiting" />Goods due</span><span><i />Empty</span></div>
        <Button onClick={() => setFixing(true)}>Fixed places <b>{fmtNum(placeRows(data.places).length)}</b></Button>
        <Button onClick={() => setNoPlace(true)}>No place <b>{fmtNum(unplaced.length)}</b></Button>
      </div>
      {found.map((job) => (
        <Card key={job.id} title={`${job.buyer} · Job ${job.jobNo}`}>
          <GoodsTable onPrint={printBin} onJob={openJob} onItem={openItem} groups={[...new Map(job.items.map((it) => [placeKey(it), it])).entries()].map(([key, first]) => ({
            key: key || 'none',
            head: <strong className={key ? 'is-done' : ''}>{placeText(first) || 'No place'}</strong>,
            lines: job.items.filter((it) => placeKey(it) === key).map((item) => ({ jobId: job.id, jobNo: job.jobNo, buyer: job.buyer, item, inStock: inStockQty(item) })),
          }))} />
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
                  <span><strong>{r.rackId.replace('RACK-', '')}</strong><small>{r.dedicatedBuyer}</small></span>
                  <span className="ts-cells">{cells.map(({ s, c, hit }) => <i key={s.shelfNo} className={hit ? 'is-hit' : filtered && c.stored.length ? `is-lit ${shelfTone(c) === 'is-suggested' ? 'is-unsure' : ''}` : shelfTone(c)}>{s.shelfNo}</i>)}</span>
                  <small>{real > 0 || !suggested ? `${countText(real, 'job')} in stock` : `${countText(suggested, 'job')} suggested`}</small>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      {fixing && <FixedPlaces data={data} canWrite={canWrite} onClose={() => setFixing(false)} save={async (rows) => {
        const ok = await update((d) => { const places = withPlaceRows(d.places, rows); return { ...d, places, jobs: allocateJobs(d.jobs, d.racks, places) }; });
        if (ok) { setFixing(false); notify('Fixed places saved'); }
        return ok;
      }} />}
      {noPlace && <SidePanel wide title="No place" subtitle={`${fmtNum(unplaced.length)} items`} onClose={() => setNoPlace(false)}><GoodsTable groups={[{ key: 'none', lines: unplaced }]} onPrint={printBin} onJob={openJob} onItem={openItem} /></SidePanel>}
      {rack && <RackPanel onPrint={printBin} canWrite={canWrite} key={rack.rackId} rack={rack} contents={contents} buyers={[...new Set([...data.racks.map((r) => r.dedicatedBuyer), ...data.jobs.map((j) => j.buyer)])].sort()} onClose={() => setRackId(null)} onJob={openJob} onItem={openItem} onBuyer={async (buyer) => {
        const ok = await update((d) => {
          const racks = d.racks.map((r) => (r.rackId === rack.rackId ? { ...r, dedicatedBuyer: buyer } : r));
          return { ...d, racks, jobs: allocateJobs(d.jobs, racks, d.places) };
        });
        if (ok) notify(`${rack.rackId} saved`);
        return ok;
      }} onConfirm={async (shelfNo) => {
        if (await update((d) => ({ ...d, jobs: confirmShelf(d.jobs, rack.rackId, shelfNo) }))) notify(`Shelf ${shelfNo} confirmed`);
      }} />}
    </div>
  );
}

function RackPanel({ onPrint, rack, contents, buyers, onClose, onJob, onItem, onBuyer, onConfirm, canWrite }: { onPrint: ViewProps['printBin']; onJob: (jobId: string) => void; canWrite: boolean; rack: StoreRack; contents: ReturnType<typeof buildShelfContents>; buyers: string[]; onClose: () => void; onItem: OpenItem; onBuyer: (buyer: string) => Promise<boolean>; onConfirm: (shelfNo: number) => void }) {
  const [buyer, setBuyer] = useState<string | null>(null);
  const goods = rackGoods(rack, contents);
  const save = async () => {
    const next = storeBuyer(buyer ?? '');
    if (!next || next === rack.dedicatedBuyer.toUpperCase() || await onBuyer(next)) setBuyer(null);
  };
  return (
    <SidePanel
      wide
      title={`Rack ${rack.rackId.replace('RACK-', '')}`}
      subtitle={rack.dedicatedBuyer}
      onClose={onClose}
      footer={<>{goods.length > 0 && <Button onClick={() => onPrint(goods.flatMap((g) => g.lines.filter((l) => l.inStock > 0).map((l) => ({ jobId: l.jobId, itemId: l.item.id }))))}><Printer size={15} />Bin cards</Button>}<span className="spacer" />{buyer !== null ? <><Button onClick={() => setBuyer(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></> : canWrite && <Button onClick={() => setBuyer(rack.dedicatedBuyer)}>Change buyer</Button>}</>}
    >
      {buyer !== null && <label className="ts-field"><span>Buyer</span><input type="text" list="ts-rack-buyers" value={buyer} onChange={(e) => setBuyer(e.target.value)} /><datalist id="ts-rack-buyers">{buyers.map((b) => <option key={b} value={b} />)}</datalist></label>}
      {goods.length === 0 && <p className="ts-none">No goods</p>}
      {goods.length > 0 && <GoodsTable onPrint={onPrint} onJob={onJob} onItem={onItem} groups={goods.map(({ shelfNo, lines }) => {
        const stored = lines.filter((l) => l.inStock > 0), suggested = stored.filter((l) => isSuggested(l.item)).length;
        return {
          key: String(shelfNo),
          lines,
          head: <>
            <strong>Shelf {shelfNo}</strong>
            {stored.length > suggested && <Badge tone="info">{stored.length - suggested} in stock</Badge>}
            {suggested > 0 && <Badge tone="quiet">{suggested} suggested</Badge>}
            {lines.length > stored.length && <Badge tone="mid">{lines.length - stored.length} due</Badge>}
            {canWrite && suggested > 0 && <Button size="sm" onClick={() => onConfirm(shelfNo)}>Confirm</Button>}
          </>,
        };
      })} />}
    </SidePanel>
  );
}
