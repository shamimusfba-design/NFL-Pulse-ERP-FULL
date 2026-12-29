'use client';
import React, { useMemo, useState } from 'react';
import { Printer, Search } from 'lucide-react';
import { Button } from '../ui';
import { fmtNum } from '../../lib/format';
import { binPages, ledgerOf, movesOf } from '../../lib/trims-lots';
import { partsOf } from '../../lib/trims-name';
import { inStockQty, type StoreData, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import BinCards, { BIN_PAPERS, savedBinPaper, type GoodsRef } from './BinCard';
import { Place, SidePanel, countText } from './shared';

/** More than this in one go makes the browser hang before the print window opens. */
const MOST = 500;
const byText = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** The bin cards that are about to be printed: what is not needed is unticked here, the rest goes out in one print, job by job and by rack. `none`: nothing is ticked yet and the jobs are closed. */
export default function BinCardList({ goods, none, data, onClose }: { goods: GoodsRef[]; none?: boolean; data: StoreData; onClose: () => void }) {
  const [off, setOff] = useState<Set<string>>(() => new Set(none ? goods.map((g) => `${g.jobId}|${g.itemId}`) : []));
  const [text, setText] = useState('');
  const [paper, setPaper] = useState(() => savedBinPaper().key);
  const [printing, setPrinting] = useState(false);
  const jobs = useMemo(() => {
    const wanted = new Map<string, Set<string>>();
    for (const g of goods) wanted.set(g.jobId, (wanted.get(g.jobId) ?? new Set()).add(g.itemId));
    const place = (it: TrimsItem) => (it.locationConfirmed && it.rackNo ? `${it.rackNo} ${it.shelfNo}` : '~');
    return data.jobs.filter((j) => wanted.has(j.id)).sort((a, b) => byText(a.buyer, b.buyer) || byText(a.jobNo, b.jobNo))
      .map((job) => ({ job, items: job.items.filter((it) => wanted.get(job.id)!.has(it.id)).sort((a, b) => byText(place(a), place(b))).map((item) => ({ key: `${job.id}|${item.id}`, item, lines: ledgerOf(item, movesOf(data.movements, job, item)).length })) }));
  }, [goods, data]);

  const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (job: TrimsJob, it: TrimsItem) => { const all = `${job.buyer} ${job.jobNo} ${it.itemName}`.toLowerCase(); return words.every((w) => all.includes(w)); };
  const shown = jobs.map((g) => ({ ...g, items: g.items.filter((r) => hits(g.job, r.item)) })).filter((g) => g.items.length > 0);
  /** A closed job shows its items when one is ticked, or when the search leaves only a few jobs. */
  const isOpen = (items: { key: string }[]) => !none || (words.length > 0 && shown.length <= 5) || items.some((r) => !off.has(r.key));
  const picked = jobs.flatMap((g) => g.items.filter((r) => !off.has(r.key)).map((r) => ({ jobId: g.job.id, itemId: r.item.id, lines: r.lines })));
  const pages = picked.reduce((n, r) => n + binPages(paper, r.lines), 0);
  const tick = (keys: string[], on: boolean) => setOff((was) => { const next = new Set(was); for (const k of keys) if (on) next.delete(k); else next.add(k); return next; });
  /** One box for several cards: ticked, empty, or a line when it is some of them. */
  const box = (label: string, keys: string[]) => {
    const on = keys.filter((k) => !off.has(k)).length;
    return <input type="checkbox" aria-label={label} checked={on > 0 && on === keys.length} ref={(el) => { if (el) el.indeterminate = on > 0 && on < keys.length; }} onChange={() => tick(keys, on < keys.length)} />;
  };

  return (
    <SidePanel
      wide
      title="Bin cards"
      subtitle={<strong className="ts-sum" role="status">{countText(picked.length, 'card')} · {countText(pages, 'page')}</strong>}
      action={<select className="ts-paper" aria-label="Paper" value={paper} onChange={(e) => { setPaper(e.target.value); savedBinPaper(e.target.value); }}>{BIN_PAPERS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>}
      onClose={onClose}
      footer={<><span className="is-balance">{picked.length > MOST && `Print up to ${MOST} cards at a time`}</span><span className="spacer" /><Button onClick={onClose}>Close</Button><Button variant="primary" data-enter="save" disabled={picked.length === 0 || picked.length > MOST || printing} onClick={() => setPrinting(true)}><Printer size={15} />Print {fmtNum(picked.length)}</Button></>}
    >
      <label className="ts-search"><Search size={16} aria-hidden /><input type="text" value={text} placeholder="Job, item, buyer" aria-label="Search the bin cards" onChange={(e) => setText(e.target.value)} /></label>
      <div className="ts-scroll">
        <table className="ts-table ts-pick ts-cards" data-no-export="true">
          <thead><tr><th>{box(words.length ? 'All found items' : 'All items', shown.flatMap((g) => g.items.map((r) => r.key)))}</th><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Stock</th><th>Rack / shelf</th></tr></thead>
          {shown.map(({ job, items }) => (
            <tbody key={job.id}>
              <tr className="is-job" onClick={(e) => { if (!(e.target instanceof HTMLInputElement)) tick(items.map((r) => r.key), items.some((r) => off.has(r.key))); }}><td>{box(`Job ${job.jobNo}`, items.map((r) => r.key))}</td><th colSpan={6} scope="rowgroup"><span>{job.buyer}</span><b>{job.jobNo}</b><span>{job.styleNo}</span><span>{countText(items.length, 'item')}</span></th></tr>
              {isOpen(items) && items.map(({ key, item }) => {
                const part = partsOf(item);
                return (
                  <tr key={key} className={off.has(key) ? 'is-off' : ''} onClick={(e) => { if (!(e.target instanceof HTMLInputElement)) tick([key], off.has(key)); }}>
                    <td>{box(`${job.jobNo} ${item.itemName}`, [key])}</td>
                    <td>{part.name}</td><td>{part.colour}</td><td>{part.measure}</td><td>{item.unit}</td><td className="is-done">{fmtNum(inStockQty(item))}</td><td><Place item={item} /></td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        {shown.length === 0 && <p className="ts-none">No items found</p>}
      </div>
      {printing && <BinCards now goods={picked} data={data} onClose={() => setPrinting(false)} />}
    </SidePanel>
  );
}
