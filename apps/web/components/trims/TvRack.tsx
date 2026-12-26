'use client';
import React from 'react';
import { X } from 'lucide-react';
import { fmtNum } from '../../lib/format';
import { partsOf } from '../../lib/trims-name';
import { isSuggested, type ShelfLine, type StoreRack } from '../../lib/trims-store';
import { countText } from './shared';

/** Everything on one rack, shelf by shelf: buyer, job and each item with its quantities. */
export default function TvRack({ rack, shelves, onJob, onClose }: { rack: StoreRack; shelves: { shelfNo: number; lines: ShelfLine[] }[]; onJob: (jobNo: string) => void; onClose: () => void }) {
  const lines = shelves.flatMap((s) => s.lines);
  return (
    <>
      <div className="tv-rack-head">
        <h3>Rack {rack.rackId.replace('RACK-', '')} · {rack.dedicatedBuyer}</h3>
        <button type="button" onClick={onClose} aria-label="Close rack"><X size={18} /></button>
      </div>
      <p>{countText(new Set(lines.map((l) => l.jobId)).size, 'job')} · {countText(lines.length, 'item')} · {fmtNum(lines.filter((l) => l.inStock > 0).length)} in stock</p>
      <div className="tv-list">
        {shelves.length === 0 ? <p className="tv-none">No goods</p> : (
          <table className="tv-goods" data-no-export="true">
            <thead><tr><th>Item</th><th>Required</th><th>Stock</th><th>Delivered</th><th>Balance</th></tr></thead>
            {shelves.map(({ shelfNo, lines: goods }) => (
              <tbody key={shelfNo}>
                <tr className="tv-goods-shelf"><th colSpan={5} scope="rowgroup">Shelf {shelfNo}{goods.every((l) => isSuggested(l.item)) && <small>Suggested</small>}</th></tr>
                {goods.map((l, i) => {
                  const { item: it } = l, part = partsOf(it);
                  return (
                    <React.Fragment key={`${l.jobId}|${it.id}`}>
                      {l.jobId !== goods[i - 1]?.jobId && <tr className="tv-goods-job"><th colSpan={5} scope="rowgroup"><button type="button" onClick={() => onJob(l.jobNo)}>{l.buyer} <strong>{l.jobNo}</strong></button></th></tr>}
                      <tr>
                        <td>{part.name} <small>{[part.colour, part.measure, it.unit].filter(Boolean).join(' · ')}</small>{it.qualityStatus === 'FAIL' && <b className="is-due"> Fail</b>}</td>
                        <td>{it.totalOrderQty > 0 ? fmtNum(it.totalOrderQty) : '-'}</td>
                        <td className={l.inStock > 0 ? 'is-done' : ''}>{fmtNum(l.inStock)}</td>
                        <td>{fmtNum(it.deliveredQty)}</td>
                        <td className={it.balanceQty > 0 ? 'is-due' : ''}>{it.totalOrderQty > 0 ? fmtNum(it.balanceQty) : '-'}</td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            ))}
          </table>
        )}
      </div>
    </>
  );
}
