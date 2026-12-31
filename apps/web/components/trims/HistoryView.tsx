'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { Badge, Button, DataGrid, type GridColumn, type GridFold, type GridGroup } from '../ui';
import { DateInput } from '../ui/DateInput';
import { fmtDate, fmtNum } from '../../lib/format';
import { historyRows, qtyText, type HistoryKind, type HistoryRow } from '../../lib/trims-history';
import { OPENING } from '../../lib/trims-lots';
import { linePartsIn } from '../../lib/trims-name';
import type { MovementType } from '../../lib/trims-store';
import { PAPERS, PrintSheet, PrintView } from '../print/PrintView';
import { Choice, countText, dateCell, jobColumn, type ViewProps } from './shared';

type Tone = 'done' | 'info' | 'balance' | 'mid' | 'quiet';
const MOVE_LABEL: Record<MovementType | typeof OPENING, { label: string; tone: Tone }> = {
  RECEIVE: { label: 'Received', tone: 'done' },
  OPENING: { label: 'From Excel', tone: 'done' },
  ISSUE: { label: 'Issued', tone: 'info' },
  DELIVERED: { label: 'Delivery all', tone: 'info' },
  LINE_RETURN: { label: 'Back from line', tone: 'done' },
  CANCEL: { label: 'Pass cancelled', tone: 'quiet' },
  RETURN: { label: 'To supplier', tone: 'balance' },
  DAMAGE: { label: 'Damage', tone: 'balance' },
  TRANSFER: { label: 'Reuse', tone: 'mid' },
  LOAN: { label: 'Lent', tone: 'mid' },
  LOAN_RETURN: { label: 'Loan returned', tone: 'mid' },
  COUNT: { label: 'Stock count', tone: 'quiet' },
};
/** The name of a stock movement; goods brought back by undoing "Delivery all" say so. */
export const moveLabel = (m: { type: MovementType | typeof OPENING; qty: number }) => (m.type === 'DELIVERED' && m.qty > 0 ? { label: 'Delivery undone', tone: 'quiet' as const } : m.type === 'LOAN' && m.qty > 0 ? { label: 'Borrowed', tone: 'mid' as const } : MOVE_LABEL[m.type]);

const plain = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
type By = 'day' | 'buyer' | 'jobNo' | 'item' | 'party';
const KINDS: { key: HistoryKind; label: string }[] = [{ key: 'RECEIPT', label: 'Receipt History' }, { key: 'DELIVERY', label: 'Delivery History' }, { key: 'ALL', label: 'All' }];
const jobKey = (r: HistoryRow) => r.jobId ?? `${r.buyer} ${r.jobNo}`;
const jobsOf = (rows: HistoryRow[]) => new Set(rows.map(jobKey)).size;
const itemsOf = (rows: HistoryRow[]) => new Set(rows.map((r) => `${jobKey(r)}|${r.itemId ?? r.itemName}`)).size;

/** What came in, what went out, and every line of the ledger; by day, buyer, job, item, supplier or receiver. */
export default function HistoryView({ data, shows, openJob }: ViewProps) {
  const [kind, setKind] = useScreenState<HistoryKind>('HistoryView.kind', 'RECEIPT'), [by, setBy] = useScreenState<By>('HistoryView.by', 'day'), [from, setFrom] = useScreenState('HistoryView.from', ''), [to, setTo] = useScreenState('HistoryView.to', '');
  const [test, setTest] = useState<((r: HistoryRow) => boolean) | null>(null), [printing, setPrinting] = useState(false);
  const lists = useMemo(() => new Map(KINDS.map((k) => [k.key, historyRows(data, k.key, from, to).filter((r) => shows(r, [r.itemId]))])), [data, from, to, shows]);
  const rows = lists.get(kind)!;
  const partyName = kind === 'RECEIPT' ? 'Supplier' : kind === 'DELIVERY' ? 'Receiver' : 'From / to';
  const parts = useMemo(() => { const of = linePartsIn(data.jobs), seen = new Map<HistoryRow, ReturnType<typeof of>>(); return (r: HistoryRow) => { let p = seen.get(r); if (!p) seen.set(r, (p = of(r))); return p; }; }, [data.jobs]);
  const partyOf = (r: HistoryRow) => (kind === 'RECEIPT' ? r.party : r.receiver);
  const columns = useMemo((): GridColumn<HistoryRow>[] => [
    { key: 'buyer', header: 'Buyer', width: 120 },
    jobColumn((r) => r.jobNo),
    { key: 'day', header: 'Date', width: 100, value: (r) => (r.day ? dateCell(r.day) : '') },
    { key: 'item', header: 'Item', width: 210, value: (r) => parts(r).name },
    { key: 'colour', header: 'Colour', width: 130, value: (r) => parts(r).colour },
    { key: 'measure', header: 'Measurement', width: 130, value: (r) => parts(r).measure },
    ...(kind === 'ALL' ? [{ key: 'type', header: 'Type', width: 145, value: (r: HistoryRow) => moveLabel(r).label, render: (r: HistoryRow) => <Badge tone={moveLabel(r).tone}>{moveLabel(r).label}</Badge> }] : []),
    { key: 'qty', header: 'Quantity', width: 105, numeric: true, value: (r) => r.qty, render: (r) => <span className={r.qty < 0 ? 'is-balance' : 'is-done'}>{kind === 'ALL' && r.qty > 0 ? '+' : ''}{plain(r.qty)}</span> },
    { key: 'unit', header: 'Unit', width: 80 },
    { key: 'ref', header: kind === 'RECEIPT' ? 'Challan' : kind === 'DELIVERY' ? 'Gate pass' : 'Challan / gate pass', width: 200, value: (r) => r.ref || (r.type === 'DELIVERED' ? moveLabel({ type: r.type, qty: -r.qty }).label : '') },
    { key: 'party', header: partyName, width: 180, value: (r) => (kind === 'RECEIPT' ? r.party : r.receiver || r.party) },
    ...(kind === 'ALL' ? [{ key: 'note', header: 'Reason', width: 180 }] : []),
    { key: 'by', header: 'Entered by', width: 130, value: (r) => (r.type === OPENING ? 'From Excel' : r.by) },
    { key: 'time', header: 'Time', width: 75, filterable: false, value: (r) => (r.at ? new Date(r.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '') },
  ], [parts, kind, partyName]);
  const say = (list: HistoryRow[]) => (by === 'jobNo' ? `${list[0].buyer} · ${countText(itemsOf(list), 'item')} · ${countText(new Set(list.map((r) => r.day)).size, 'date')}`
    : by === 'item' ? `${countText(jobsOf(list), 'job')}${kind === 'ALL' ? '' : ` · ${qtyText(list)}`}` : `${by === 'day' && !list[0].day ? 'No date · ' : ''}${countText(jobsOf(list), 'job')}, ${countText(itemsOf(list), 'item')}`);
  const group: GridGroup<HistoryRow> = { by, say, desc: by === 'day', closed: true };
  const open = (r: HistoryRow) => { const j = data.jobs.find((x) => x.id === r.jobId) ?? data.jobs.find((x) => x.jobNo === r.jobNo && x.buyer === r.buyer); if (j) openJob(j.id); };
  // Below a day, a buyer or a supplier stand the jobs, and below each job its items.
  const fold: GridFold<HistoryRow> | undefined = by === 'jobNo' || by === 'item' ? undefined : {
    name: 'entries', arrow: 'jobNo', open: true, once: ['buyer', 'jobNo', ...(by === 'day' ? ['day'] : [])],
    keyOf: (r) => `${by === 'day' ? r.day : by === 'party' ? partyOf(r) : ''}|${jobKey(r)}`, onClick: (list) => open(list[0]),
    cells: { item: (list) => countText(itemsOf(list), 'item') },
  };
  const shown = test ? rows.filter(test) : rows, title = KINDS.find((k) => k.key === kind)!.label;
  return (
    <div className="ts-stack">
      <div className="ts-bar">
        <Choice label="History" value={kind} onChange={(k) => { setKind(k); if (k === 'ALL' && by === 'party') setBy('day'); }} options={KINDS.map((k) => ({ ...k, count: lists.get(k.key)!.length }))} />
        <label className="ts-dates"><span>From</span><DateInput value={from} max={to || undefined} aria-label="From" onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="ts-dates"><span>To</span><DateInput value={to} min={from || undefined} aria-label="To" onChange={(e) => setTo(e.target.value)} /></label>
        {(from || to) && <Button variant="quiet" onClick={() => { setFrom(''); setTo(''); }}>All dates</Button>}
      </div>
      <DataGrid
        key={kind}
        toolbarLeft={<Choice small label="Group by" value={by} onChange={setBy} options={[{ key: 'day', label: 'Date' }, { key: 'buyer', label: 'Buyer' }, { key: 'jobNo', label: 'Job' }, { key: 'item', label: 'Item' }, ...(kind === 'ALL' ? [] : [{ key: 'party' as const, label: partyName }])]} />}
        toolbarRight={<Button size="sm" disabled={shown.length === 0} onClick={() => setPrinting(true)}><Printer size={15} />Print</Button>}
        columns={columns} rows={rows} rowKey={(r) => r.id} group={group} fold={fold} frozenColumns={2} onRowClick={open} onFilter={(t) => setTest(() => t)}
        storageKey={`trims-history-${kind.toLowerCase()}`} exportName={`trims-${title.toLowerCase().replace(/ /g, '-')}`} emptyText="No entries" />
      {printing && <HistoryPrint title={kind === 'ALL' ? 'Store history' : title} dates={from || to ? `${from ? fmtDate(from) : ''} to ${to ? fmtDate(to) : ''}` : ''} rows={shown} by={by} say={say} valueOf={(r) => String(columns.find((c) => c.key === by)!.value?.(r) ?? (by === 'buyer' ? r.buyer : '')) || '—'} parts={parts} partyName={partyName} partyOf={partyOf} all={kind === 'ALL'} onClose={() => setPrinting(false)} />}
    </div>
  );
}

function HistoryPrint({ title, dates, rows, by, say, valueOf, parts, partyName, partyOf, all, onClose }: { title: string; dates: string; rows: HistoryRow[]; by: By; say: (l: HistoryRow[]) => string; valueOf: (r: HistoryRow) => string; parts: (r: HistoryRow) => { name: string; colour: string; measure: string }; partyName: string; partyOf: (r: HistoryRow) => string; all: boolean; onClose: () => void }) {
  const groups = new Map<string, HistoryRow[]>();
  for (const r of rows) { const k = valueOf(r), l = groups.get(k); if (l) l.push(r); else groups.set(k, [r]); }
  const list = by === 'day' ? [...groups] : [...groups].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
  return (
    <PrintView title={title} papers={[PAPERS.A4L, PAPERS.A4]} remember="trims-history" onClose={onClose}>
      {() => (
        <PrintSheet title={`Trims & accessories ${title.toLowerCase()}`} no={dates || undefined}>
          <table data-no-export="true">
            <thead><tr><th>Buyer</th><th>Job</th>{by !== 'day' && <th>Date</th>}<th>Item</th><th>Colour</th><th>Measure</th>{all && <th>Type</th>}<th className="n">Quantity</th><th>Unit</th><th>Challan / gate pass</th><th>{partyName}</th></tr></thead>
            {list.map(([name, inside]) => {
              const order = by === 'day' || by === 'buyer' || by === 'party' ? [...inside].sort((a, b) => a.buyer.localeCompare(b.buyer) || a.jobNo.localeCompare(b.jobNo, undefined, { numeric: true })) : inside;
              return (
                <tbody key={name}>
                  <tr><th colSpan={all ? 11 : 10} style={{ textAlign: 'left' }}>{name} · {say(inside)}</th></tr>
                  {order.map((r, i) => {
                    const p = parts(r), again = i > 0 && jobKey(order[i - 1]) === jobKey(r);
                    return <tr key={r.id}><td>{!again && r.buyer}</td><td>{!again && <b>{r.jobNo}</b>}</td>{by !== 'day' && <td className="nw">{r.day && fmtDate(r.day)}</td>}<td className="wrap">{p.name}</td><td className="wrap">{p.colour}</td><td className="wrap">{p.measure}</td>{all && <td>{moveLabel(r).label}</td>}<td className="n">{plain(r.qty)}</td><td>{r.unit}</td><td className="wrap">{r.ref}</td><td className="wrap">{partyOf(r) || r.note}</td></tr>;
                  })}
                </tbody>
              );
            })}
          </table>
        </PrintSheet>
      )}
    </PrintView>
  );
}
