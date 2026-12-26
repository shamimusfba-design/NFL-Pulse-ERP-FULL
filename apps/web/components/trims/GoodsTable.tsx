'use client';
import React from 'react';
import { Printer } from 'lucide-react';
import { Badge } from '../ui';
import { fmtNum } from '../../lib/format';
import { partsOf } from '../../lib/trims-name';
import type { ShelfLine } from '../../lib/trims-store';
import { Balance } from './shared';

export interface GoodsGroup { key: string; head?: React.ReactNode; lines: ShelfLine[] }

/**
 * Goods with all their quantities, each in its own unit. Buyer and job stand once above their items.
 * Balance is what still has to come in, so Required = Stock + Delivered + Balance unless more came in than ordered.
 */
export default function GoodsTable({ groups, onJob, onItem, onPrint }: { onPrint: (goods: { jobId: string; itemId: string }[]) => void; groups: GoodsGroup[]; onJob: (jobId: string) => void; onItem: (jobId: string, itemId: string) => void }) {
  return (
    <div className="ts-scroll">
      <table className="ts-table ts-goods" data-no-export="true">
        <thead><tr><th>Buyer</th><th>Job</th><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Required</th><th>Stock</th><th>Delivered</th><th>Balance</th><th aria-label="Bin card" /></tr></thead>
        {groups.map((g) => (
          <tbody key={g.key}>
            {g.head && <tr className="ts-goods-head"><th colSpan={11} scope="rowgroup"><div>{g.head}</div></th></tr>}
            {g.lines.map((l, i) => {
              const { item: it } = l, part = partsOf(it);
              const first = l.jobId !== g.lines[i - 1]?.jobId;
              return (
                <tr key={`${l.jobId}|${it.id}`} className={first ? 'is-first' : ''}>
                  <td>{first && l.buyer}</td>
                  <td>{first && <button type="button" className="ts-link" onClick={() => onJob(l.jobId)}>{l.jobNo}</button>}</td>
                  <td><button type="button" className="ts-link is-item" onClick={() => onItem(l.jobId, it.id)}>{part.name}</button>{it.qualityStatus === 'FAIL' && <Badge tone="balance">Fail</Badge>}</td>
                  <td className="is-part">{part.colour}</td>
                  <td className="is-part">{part.measure}</td>
                  <td>{it.unit}</td>
                  <td>{it.totalOrderQty > 0 ? fmtNum(it.totalOrderQty) : <Badge tone="mid">Missing</Badge>}</td>
                  <td className={l.inStock > 0 ? 'is-done' : ''}>{fmtNum(l.inStock)}</td>
                  <td>{fmtNum(it.deliveredQty)}</td>
                  <td><Balance item={it} /></td>
                  <td><button type="button" className="ts-icon" aria-label={`Bin card ${it.itemName}`} title="Bin card" onClick={() => onPrint([{ jobId: l.jobId, itemId: it.id }])}><Printer size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}
