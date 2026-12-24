'use client';
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Printer } from 'lucide-react';
import { Alert, Badge, Button, Card, DataGrid, type GridColumn } from '../ui';
import { fmtDate, fmtNum } from '../../lib/format';
import { roundQty } from '../../lib/trims-workbook-parser';
import { applyIssue, applyLineReturn, cancelGatePass, deliverAll, deliveredBefore, inHouseState, inStockQty, issuableQty, jobOfPass, undoDelivery, type GatePass, type Movement, type TrimsItem, type TrimsJob } from '../../lib/trims-store';
import { OPENING, lotsOf, movesOf, oldestFirst, type Lot } from '../../lib/trims-lots';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView } from '../print/PrintView';
import { showQty } from './BinCard';
import { moveLabel } from './HistoryView';
import { BackButton, Facts, InHouseBadge, Place, QcBadge, STATE, ShipBadge, SidePanel, jobColumn, shipText, type ViewProps } from './shared';

export default function IssueView({ data, jobs, shows, today, update, canWrite, openJob, printBin, notify, jobId, setJobId }: ViewProps & { jobId: string | null; setJobId: (id: string | null) => void }) {
  const [printing, setPrinting] = useState<GatePass | null>(null);
  const job = data.jobs.find((j) => j.id === jobId) ?? null;
  const passes = useMemo(() => data.gatePasses.filter((g) => shows(g, g.lines.map((l) => l.itemId))), [data.gatePasses, shows]);
  const [list, setList] = useState<'READY' | 'RETURN' | 'PASSES' | 'DELIVERED'>('READY');
  const [opened, setOpened] = useState<string | null>(null);
  const pass = data.gatePasses.find((g) => g.no === opened) ?? null;
  const ready = useMemo(() => jobs.filter((j) => j.items.some((it) => issuableQty(it) > 0)), [jobs]);
  const issued = useMemo(() => jobs.filter((j) => j.items.some((it) => it.deliveredQty > 0)), [jobs]);
  const before = useMemo(() => deliveredBefore(data.movements), [data.movements]);
  const delivered = useMemo(() => jobs.filter((j) => j.items.some((it) => before.has(`${j.id}|${it.id}`))), [jobs, before]);
  const deliver = async (picked: TrimsJob[]) => {
    if (await update((d) => deliverAll(d, picked))) { notify(`${picked.length} ${picked.length === 1 ? 'job' : 'jobs'} delivered`); setJobId(null); }
  };
  const undo = async (picked: TrimsJob[]) => {
    if (await update((d) => undoDelivery(d, picked))) notify(`${picked.length} ${picked.length === 1 ? 'job' : 'jobs'} back in stock`);
  };
  const back = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const m of data.movements) if (m.type === 'LINE_RETURN' && m.jobId && m.itemId) map.set(m.jobId, (map.get(m.jobId) ?? new Set()).add(m.itemId));
    return map;
  }, [data.movements]);
  const readyColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'sewingLine', header: 'Line', width: 100 },
    { key: 'stock', header: 'Items in stock', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => issuableQty(it) > 0).length },
    { key: 'items', header: 'All items', width: 110, numeric: true, total: true, value: (j) => j.items.length },
    { key: 'state', header: 'Trims', width: 130, value: (j) => STATE[inHouseState(j)].label, render: (j) => <InHouseBadge job={j} /> },
    { key: 'tna', header: 'T&A', width: 130, value: (j) => shipText(j, today), render: (j) => <ShipBadge job={j} today={today} /> },
  ], [today]);
  const returnColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'sewingLine', header: 'Line', width: 100 },
    { key: 'issued', header: 'Items issued', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => it.deliveredQty > 0).length },
    { key: 'back', header: 'Items returned', width: 140, numeric: true, total: true, value: (j) => back.get(j.id)?.size ?? 0 },
  ], [back]);
  const deliveredColumns = useMemo((): GridColumn<TrimsJob>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((j) => j.jobNo),
    { key: 'styleNo', header: 'Style', width: 150 },
    { key: 'delivered', header: 'Items delivered', width: 140, numeric: true, total: true, value: (j) => j.items.filter((it) => before.has(`${j.id}|${it.id}`)).length },
    { key: 'stock', header: 'Items in stock', width: 130, numeric: true, total: true, value: (j) => j.items.filter((it) => issuableQty(it) > 0).length },
  ], [before]);
  const columns = useMemo((): GridColumn<GatePass>[] => [
    { key: 'buyer', header: 'Buyer', width: 130 },
    jobColumn((g) => g.jobNo),
    { key: 'no', header: 'Gate pass', width: 230 },
    { key: 'day', header: 'Date', width: 100, value: (g) => fmtDate(g.issuedAt) },
    { key: 'sewingLine', header: 'Line', width: 110 },
    { key: 'receivedBy', header: 'Received by', width: 150 },
    { key: 'lines', header: 'Items', width: 90, numeric: true, total: true, value: (g) => g.lines.length },
    { key: 'state', header: 'Status', width: 110, value: (g) => (g.cancelledAt ? 'Cancelled' : 'Issued'), render: (g) => <Badge tone={g.cancelledAt ? 'balance' : 'done'}>{g.cancelledAt ? 'Cancelled' : 'Issued'}</Badge> },
    { key: 'print', header: 'Print', width: 90, filterable: false, value: () => '', render: (g) => !g.cancelledAt && <button type="button" className="ts-icon" aria-label={`Print ${g.no}`} onClick={(e) => { e.stopPropagation(); setPrinting(g); }}><Printer size={15} /></button> },
  ], []);
  return (
    <div className="ts-stack">
      {!job && (
        <div className="ts-chips">
          <button type="button" className={list === 'READY' ? 'is-on' : ''} aria-pressed={list === 'READY'} onClick={() => setList('READY')}>Ready to issue<b>{fmtNum(ready.length)}</b></button>
          <button type="button" className={list === 'RETURN' ? 'is-on' : ''} aria-pressed={list === 'RETURN'} onClick={() => setList('RETURN')}>Return from line<b>{fmtNum(issued.length)}</b></button>
          <button type="button" className={list === 'PASSES' ? 'is-on' : ''} aria-pressed={list === 'PASSES'} onClick={() => setList('PASSES')}>Gate passes<b>{fmtNum(passes.length)}</b></button>
          {(delivered.length > 0 || list === 'DELIVERED') && <button type="button" className={list === 'DELIVERED' ? 'is-on' : ''} aria-pressed={list === 'DELIVERED'} onClick={() => setList('DELIVERED')}>Delivery all<b>{fmtNum(delivered.length)}</b></button>}
        </div>
      )}
      {job && list === 'RETURN'
        ? <ReturnForm key={job.id} job={job} update={update} notify={notify} openJob={openJob} onBack={() => setJobId(null)} />
        : job
        ? <IssueForm key={job.id} job={job} movements={data.movements} printBin={printBin} lines={[...new Set(data.jobs.map((j) => j.sewingLine).filter(Boolean))].sort()} update={update} notify={notify} openJob={openJob} onIssued={setPrinting} onDeliverAll={canWrite ? () => deliver([job]) : undefined} onBack={() => setJobId(null)} />
        : list === 'DELIVERED'
        ? <DataGrid key="delivered" columns={deliveredColumns} rows={delivered} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => openJob(j.id)} selectable={canWrite} bulkActions={(picked) => <Button size="sm" onClick={() => undo(picked)}>Undo</Button>} storageKey="trims-delivered" exportName="trims-delivered" />
        : list !== 'PASSES'
        ? <DataGrid key={list} columns={list === 'READY' ? readyColumns : returnColumns} rows={list === 'READY' ? ready : issued} rowKey={(j) => j.id} frozenColumns={2} onRowClick={(j) => setJobId(j.id)} selectable={canWrite && list === 'READY'} bulkActions={(picked) => <Button size="sm" variant="primary" onClick={() => deliver(picked)}>Delivery all</Button>} storageKey={list === 'READY' ? 'trims-ready' : 'trims-line-return'} exportName={list === 'READY' ? 'trims-ready-to-issue' : 'trims-with-the-line'} emptyText={list === 'READY' ? 'No stock to issue' : 'Nothing issued yet'} />
        : <DataGrid key="passes" columns={columns} rows={passes} rowKey={(g) => g.no} frozenColumns={2} onRowClick={(g) => setOpened(g.no)} storageKey="trims-passes" exportName="trims-gate-passes" emptyText="No gate pass yet" />}
      {pass && <PassPanel key={pass.no} pass={pass} update={update} notify={notify} onClose={() => setOpened(null)} onPrint={() => setPrinting(pass)} onJob={() => { const j = jobOfPass(data, pass); if (j) openJob(j.id); }} />}
      {printing && <GatePassPrint pass={printing} onClose={() => setPrinting(null)} />}
    </div>
  );
}

/** The gate pass (challan) that goes with the goods; the print window opens at once. */
function GatePassPrint({ pass, onClose }: { pass: GatePass; onClose: () => void }) {
  return (
    <PrintView title="Gate pass" papers={[PAPERS.A4]} remember="gate-pass" now onClose={onClose}>
      {() => (
        <PrintSheet title="Trims & accessories gate pass" no={pass.no} updated={pass.issuedAt}>
          <PrintFacts items={[['Issue date', fmtDate(pass.issuedAt)], ['Buyer', pass.buyer], ['Job', pass.jobNo], ['Style', pass.styleNo], ['To', pass.sewingLine || 'Sewing floor'], ['Received by', pass.receivedBy], ['Items', fmtNum(pass.lines.length)], ['Status', pass.cancelledAt ? 'Cancelled' : 'Issued']]} />
          <table data-no-export="true">
            <thead><tr><th className="n">SL</th><th>Item</th><th>From</th><th className="n">Quantity</th><th>Unit</th></tr></thead>
            <tbody>{pass.lines.map((l, i) => <tr key={i}><td className="n">{i + 1}</td><td className="wrap">{l.itemName}</td><td>{l.location}</td><td className="n">{showQty(l.qty)}</td><td>{l.unit}</td></tr>)}</tbody>
          </table>
          <PrintSigns names={['Store keeper', 'Store manager', 'Received by']} />
        </PrintSheet>
      )}
    </PrintView>
  );
}

type LotQtys = Record<string, Record<string, string>>;
const numberOf = (v?: string) => Number(v || 0);
const lotName = (l: Lot) => (l.type === OPENING ? 'From Excel' : moveLabel({ type: l.type, qty: l.received }).label);

function IssueForm({ job, movements, lines, update, notify, openJob, printBin, onIssued, onDeliverAll, onBack }: { job: TrimsJob; movements: Movement[]; lines: string[]; onBack: () => void; onIssued: (g: GatePass) => void; onDeliverAll?: () => Promise<void> } & Pick<ViewProps, 'update' | 'notify' | 'openJob' | 'printBin'>) {
  /** What is typed for each receipt of each item. The item's own quantity is their sum. */
  const [byLot, setByLot] = useState<LotQtys>({});
  /** A quantity typed for the item that is more than its receipts hold. */
  const [tooMuch, setTooMuch] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [line, setLine] = useState(job.sewingLine);
  const [by, setBy] = useState('');
  const [saving, setSaving] = useState(false);
  const stock = useMemo(() => job.items.filter((it) => inStockQty(it) > 0), [job]);
  const lots = useMemo(() => new Map(stock.map((it) => [it.id, lotsOf(it, movesOf(movements, job, it)).filter((l) => l.left > 0)])), [stock, movements, job]);
  const total = (id: string) => roundQty(Object.values(byLot[id] ?? {}).reduce((n, v) => n + (Number(v) || 0), 0));
  const shown = (id: string) => tooMuch[id] ?? (Object.values(byLot[id] ?? {}).some((v) => v !== '') ? String(total(id)) : '');
  const isBad = (it: TrimsItem) => tooMuch[it.id] !== undefined || lots.get(it.id)!.some((l) => { const q = numberOf(byLot[it.id]?.[l.id]); return !(q >= 0) || q > l.left; }) || total(it.id) > issuableQty(it);
  const bad = stock.filter(isBad);
  const count = stock.filter((it) => total(it.id) > 0).length;
  const toggle = (id: string) => setOpen((was) => { const next = new Set(was); if (!next.delete(id)) next.add(id); return next; });
  /** A quantity for the whole item is taken from the oldest receipts. */
  const setItem = (it: TrimsItem, text: string) => {
    const qty = Number(text), fits = qty >= 0 && qty <= issuableQty(it);
    const typing = text !== '' && (!fits || String(qty) !== text); // "2." or more than there is stays as typed
    setTooMuch((was) => { const { [it.id]: _gone, ...rest } = was; return typing && !fits ? { ...rest, [it.id]: text } : rest; });
    setByLot((was) => ({ ...was, [it.id]: text === '' || !fits ? {} : Object.fromEntries(oldestFirst(lots.get(it.id)!, qty).map((p) => [p.lotId, String(p.qty)])) }));
  };
  const setLot = (id: string, lotId: string, text: string) => {
    setTooMuch(({ [id]: _gone, ...rest }) => rest);
    setByLot((was) => ({ ...was, [id]: { ...was[id], [lotId]: text } }));
  };

  const issue = async (print: boolean) => {
    setSaving(true);
    let pass: GatePass | null = null;
    const plan = Object.fromEntries(stock.map((it) => [it.id, lots.get(it.id)!.flatMap((l) => { const qty = numberOf(byLot[it.id]?.[l.id]); return qty > 0 ? [{ lotId: l.id, qty }] : []; })]));
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = applyIssue(current, Object.fromEntries(stock.map((it) => [it.id, total(it.id)])), { line: line.trim(), receivedBy: by.trim() }, plan);
      pass = r.pass;
      if (!r.pass) return d;
      return { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), gatePasses: [r.pass, ...d.gatePasses], movements: [...r.movements, ...d.movements] };
    });
    setSaving(false);
    const done = pass as GatePass | null;
    if (!ok) return;
    if (!done) return notify('Nothing left in stock to issue', 'err');
    setByLot({});
    setTooMuch({});
    notify(`Gate pass ${done.no}`);
    if (print) onIssued(done);
  };

  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo} <InHouseBadge job={job} /></span>}>
      <div className="ts-form is-slip">
        <label className="ts-field"><span>Line</span><input type="text" list="ts-lines" value={line} onChange={(e) => setLine(e.target.value)} /></label>
        <datalist id="ts-lines">{lines.map((l) => <option key={l} value={l} />)}</datalist>
        <label className="ts-field"><span>Received by</span><input type="text" value={by} onChange={(e) => setBy(e.target.value)} /></label>
        <Button onClick={() => { for (const it of stock) if (issuableQty(it) > 0) setItem(it, String(issuableQty(it))); }}>Issue all stock</Button>
      </div>
      <div className="ts-scroll is-tall">
        <table className="ts-table ts-entry ts-issue" data-no-export="true">
          <thead><tr><th>Item</th><th>Unit</th><th>Delivered</th><th>Stock</th><th>Issue now</th><th>Inspection</th><th>Rack / shelf</th><th aria-label="Bin card" /></tr></thead>
          <tbody>
            {stock.map((it) => {
              const list = lots.get(it.id)!, isOpen = open.has(it.id), blocked = issuableQty(it) <= 0;
              return (
                <React.Fragment key={it.id}>
                  <tr className={total(it.id) > 0 ? 'is-entered' : ''}>
                    <td><button type="button" className="ts-unfold" aria-expanded={isOpen} onClick={() => toggle(it.id)}>{isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}<span>{it.itemName}</span>{list.length > 1 && <b>{list.length} receipts</b>}</button></td>
                    <td>{it.unit}</td>
                    <td>{showQty(it.deliveredQty)}</td><td className="is-done">{showQty(inStockQty(it))}</td>
                    <td><input type="number" min={0} max={issuableQty(it)} step="any" inputMode="decimal" className={`is-qty ${isBad(it) ? 'is-missing' : ''}`} aria-label={`Issue ${it.itemName}`} disabled={blocked} value={shown(it.id)} onChange={(e) => setItem(it, e.target.value)} /></td>
                    <td><QcBadge item={it} /></td>
                    <td><Place item={it} /></td>
                    <td><button type="button" className="ts-icon" aria-label={`Bin card ${it.itemName}`} title="Bin card" onClick={() => printBin([{ jobId: job.id, itemId: it.id }])}><Printer size={15} /></button></td>
                  </tr>
                  {isOpen && (
                    <tr className="ts-lots"><td colSpan={8}>
                      <table data-no-export="true">
                        <thead><tr><th>Received on</th><th>Challan</th><th>Received</th><th>Left</th><th>Issue now</th></tr></thead>
                        <tbody>
                          {list.map((l, i) => {
                            const older = list.slice(0, i).some((o) => numberOf(byLot[it.id]?.[o.id]) < o.left) && numberOf(byLot[it.id]?.[l.id]) > 0;
                            return (
                              <tr key={l.id}>
                                <td>{l.day ? <strong>{fmtDate(l.day)}</strong> : <span title="The Excel sheet does not say when these goods came">No date</span>}{l.type !== 'RECEIVE' && <small>{lotName(l)}</small>}</td>
                                <td>{l.ref}</td><td>{showQty(l.received)}</td><td className="is-done">{showQty(l.left)}</td>
                                <td><input type="number" min={0} max={l.left} step="any" inputMode="decimal" className={`is-qty ${numberOf(byLot[it.id]?.[l.id]) > l.left ? 'is-missing' : ''}`} aria-label={`Issue ${it.itemName}, receipt ${i + 1}`} disabled={blocked} value={byLot[it.id]?.[l.id] ?? ''} onChange={(e) => setLot(it.id, l.id, e.target.value)} />{older && <Badge tone="mid">Older stock left</Badge>}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </td></tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        {stock.length === 0 && <p className="ts-none">No stock for this job</p>}
      </div>
      <div className="ts-actions">
        <span className={bad.length ? 'is-balance' : ''}>{bad.length ? 'Quantity is more than the stock' : `${count} items entered`}</span>
        <span className="spacer" />
        {onDeliverAll && <Button disabled={count > 0 || saving || !stock.some((it) => issuableQty(it) > 0)} title="These goods had already left: no gate pass" onClick={onDeliverAll}>Delivery all</Button>}
        <Button disabled={!count || bad.length > 0 || saving} onClick={() => issue(false)}>Issue</Button>
        <Button variant="primary" disabled={!count || bad.length > 0 || saving} onClick={() => issue(true)}><Printer size={15} />Issue and print</Button>
      </div>
    </Card>
  );
}

/** Goods the line did not use. Only what was issued to the job can come back. */
function ReturnForm({ job, update, notify, openJob, onBack }: { job: TrimsJob; onBack: () => void } & Pick<ViewProps, 'update' | 'notify' | 'openJob'>) {
  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [line, setLine] = useState(job.sewingLine);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const issued = job.items.filter((it) => it.deliveredQty > 0);
  const bad = issued.some((it) => { const q = Number(qtys[it.id] || 0); return !(q >= 0) || q > it.deliveredQty; });
  const count = issued.filter((it) => Number(qtys[it.id] || 0) > 0).length;
  const save = async () => {
    setSaving(true);
    let lines = 0;
    const ok = await update((d) => {
      const current = d.jobs.find((j) => j.id === job.id);
      if (!current) return d;
      const r = applyLineReturn(current, Object.fromEntries(Object.entries(qtys).map(([k, v]) => [k, Number(v)])), { line: line.trim(), note: note.trim() });
      lines = r.movements.length;
      return lines ? { ...d, jobs: d.jobs.map((j) => (j === current ? r.job : j)), movements: [...r.movements, ...d.movements] } : d;
    });
    setSaving(false);
    if (!ok) return;
    if (!lines) return notify('Nothing left with the line to return', 'err');
    setQtys({});
    setNote('');
    notify(`${lines} ${lines === 1 ? 'item' : 'items'} back in stock`);
  };
  return (
    <Card title={<span className="ts-title"><BackButton onClick={onBack} /><button type="button" className="ts-link" onClick={() => openJob(job.id)}>Job {job.jobNo}</button> {job.buyer} · {job.styleNo}</span>}>
      <div className="ts-form is-slip">
        <label className="ts-field"><span>From line</span><input type="text" value={line} onChange={(e) => setLine(e.target.value)} /></label>
        <label className="ts-field"><span>Note</span><input type="text" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <div className="ts-scroll is-tall">
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Unit</th><th>Delivered</th><th>Stock</th><th>Return now</th><th>Rack / shelf</th></tr></thead>
          <tbody>
            {issued.map((it) => (
              <tr key={it.id} className={Number(qtys[it.id] || 0) > 0 ? 'is-entered' : ''}>
                <td>{it.itemName}</td><td>{it.unit}</td><td>{fmtNum(it.deliveredQty)}</td><td className="is-done">{fmtNum(inStockQty(it))}</td>
                <td><input type="number" min={0} max={it.deliveredQty} step="any" inputMode="decimal" className="is-qty" aria-label={`Return ${it.itemName}`} value={qtys[it.id] ?? ''} onChange={(e) => setQtys((q) => ({ ...q, [it.id]: e.target.value }))} /></td>
                <td><Place item={it} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {issued.length === 0 && <p className="ts-none">Nothing issued for this job</p>}
      </div>
      <div className="ts-actions">
        <span className={bad ? 'is-balance' : ''}>{bad ? 'Quantity is more than was issued' : `${count} items entered`}</span>
        <span className="spacer" />
        <Button variant="primary" disabled={!count || bad || saving} onClick={save}>Save return</Button>
      </div>
    </Card>
  );
}

function PassPanel({ pass, update, notify, onClose, onPrint, onJob }: { pass: GatePass; onClose: () => void; onPrint: () => void; onJob: () => void } & Pick<ViewProps, 'update' | 'notify'>) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const cancel = async () => {
    setSaving(true);
    let done = false;
    const ok = await update((d) => {
      const next = cancelGatePass(d, pass.no, reason.trim());
      done = next !== null;
      return next ?? d;
    });
    setSaving(false);
    if (!ok) return;
    setAsking(false);
    if (done) notify('Gate pass cancelled, goods back in stock'); else notify('Some of these goods have already come back. Use Return from line for the rest.', 'err');
  };
  return (
    <SidePanel
      title={pass.no}
      subtitle={<button type="button" className="ts-link" onClick={onJob}>Job {pass.jobNo} · {pass.buyer}</button>}
      onClose={onClose}
      footer={!pass.cancelledAt && <><Button variant="quiet" onClick={() => setAsking(true)}>Cancel gate pass</Button><span className="spacer" /><Button variant="primary" onClick={onPrint}><Printer size={15} />Print</Button></>}
    >
      {asking && (
        <div className="ts-inline">
          <input type="text" autoFocus maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Reason for cancelling" />
          <Button size="sm" onClick={() => setAsking(false)}>Keep</Button>
          <Button size="sm" variant="danger" disabled={!reason.trim() || saving} onClick={cancel}>Cancel gate pass</Button>
        </div>
      )}
      {pass.cancelledAt && <Alert tone="warn">Cancelled {fmtDate(pass.cancelledAt)}{pass.cancelledBy ? ` by ${pass.cancelledBy}` : ''}: {pass.cancelReason}</Alert>}
      <Facts items={[['Date', fmtDate(pass.issuedAt)], ['Line', pass.sewingLine], ['Received by', pass.receivedBy]]} />
      <div className="ts-scroll">
        <table className="ts-table" data-no-export="true">
          <thead><tr><th>Item</th><th>Quantity</th><th>Unit</th></tr></thead>
          <tbody>{pass.lines.map((l) => <tr key={l.itemId}><td>{l.itemName}</td><td>{fmtNum(l.qty, Number.isInteger(l.qty) ? 0 : 2)}</td><td>{l.unit}</td></tr>)}</tbody>
        </table>
      </div>
    </SidePanel>
  );
}
