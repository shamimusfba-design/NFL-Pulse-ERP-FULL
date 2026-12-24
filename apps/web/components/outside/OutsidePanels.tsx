'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { dueOf, Holding, isLate, OutJob } from '../../lib/outside';
import { Facts, Field, post, SidePanel, Text } from '../fabric/kit';
import { EntryRow, PROCESS, Process } from '../production/floor';
import { Badge, Button } from '../ui';
import '../trims/tv-board.css';

/** One job at print or embroidery: every colour, who holds the pieces, and the next entry. */
export function JobPanel({ rows, holding, today, send, receive, canSend, canReceive, onEntry, onClose }: { rows: OutJob[]; holding: Holding[]; today: string; send: Process; receive: Process; canSend: boolean; canReceive: boolean; onEntry: (p: Process, j: OutJob, party?: string) => void; onClose: () => void }) {
  const j = rows[0], [list, setList] = useState<EntryRow[]>([]);
  useEffect(() => { let on = true; api(`/production/entries?styleId=${j.styleId}&process=${send},${receive}`).then((r) => on && Array.isArray(r) && setList(r)).catch(() => {}); return () => { on = false; }; }, [j.styleId, send, receive]);
  return (
    <SidePanel title={displayJobNo(j.jobNo, j.buyer)} onClose={onClose} extra={<>{canSend && <Button type="button" disabled={!rows.some((r) => r.cut > r.sent)} onClick={() => onEntry(send, j)}>+ Send</Button>}{canReceive && <Button type="button" disabled={!holding.some((h) => h.out > 0)} onClick={() => onEntry(receive, j)}>+ Receive</Button>}</>}>
      <div className="fl-job fl-wide"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span></div>
      <Facts rows={[['Artwork', j.artwork], ['Sewing', [j.lineName && `Line ${j.lineName}`, fmtDate(j.sewingStart)].filter(Boolean).join(', ') || '—'], ['Ship date', fmtDate(j.ccd) || '—'], ['Needs', j.both ? 'Print + embroidery' : j.needed ? 'Yes' : 'Not marked in the order']]} />
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Colour</th><th>Order</th><th>Cut</th><th>To send</th><th>Sent</th><th>Back</th><th>Reject</th><th>Outside</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{r.color}</td><td>{fmtNum(r.orderQty)}</td><td>{fmtNum(r.cut)}</td><td className={r.toSend ? 'r' : ''}>{fmtNum(r.toSend)}</td><td>{fmtNum(r.sent)}</td><td>{fmtNum(r.back)}</td><td>{fmtNum(r.reject)}</td><td className={r.out ? 'r' : 'g'}>{fmtNum(r.out)}</td></tr>)}</tbody></table></div>
      {holding.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Supplier</th><th>Colour</th><th>Outside</th><th>Due</th><th>Work order</th></tr></thead><tbody>{holding.map((h) => <tr key={h.partyKey + h.color}><td>{h.party}</td><td>{h.color}</td><td>{fmtNum(h.out)}</td><td className={isLate(h, today) ? 'r' : ''}>{h.out > 0 ? fmtDate(dueOf(h)) : 'Back'}</td><td>{h.workOrderNo || '—'}</td></tr>)}</tbody></table></div>}
      {list.length > 0 && <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Challan</th><th>Date</th><th>Supplier</th><th>Pcs</th><th>Reject</th></tr></thead><tbody>{list.map((e) => <tr key={e.id}><td>{e.process === send ? <Badge tone="mid">Out</Badge> : <Badge tone="done">In</Badge>} {e.challanNo}</td><td>{fmtDate(e.date)}</td><td>{e.party}</td><td>{fmtNum(e.qty)}</td><td>{e.rejectQty ? fmtNum(e.rejectQty) : ''}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}

/** One challan: every row of it, a printed slip for goods that go out, and the correction of the pressed row. */
export function ChallanPanel({ row, rows, canCorrect, onClose, onSaved }: { row: EntryRow; rows: EntryRow[]; canCorrect: boolean; onClose: () => void; onSaved: (t: string) => void }) {
  const [reason, setReason] = useState(''), [printing, setPrinting] = useState(false), key = (v: string | null) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const list = rows.filter((r) => r.process === row.process && r.challanNo?.toUpperCase() === row.challanNo?.toUpperCase() && key(r.party) === key(row.party) && r.date === row.date && !r.reversed && !r.reversalOfId), total = list.reduce((a, r) => a + r.qty, 0), ship = row.process === 'SHIP', out = ship || row.process.endsWith('SEND'), cartons = list.reduce((a, r) => a + (r.cartons || 0), 0), open = !row.reversed && !row.reversalOfId;
  useEffect(() => { if (!printing) return; const done = () => setPrinting(false); window.addEventListener('afterprint', done); window.print(); return () => window.removeEventListener('afterprint', done); }, [printing]);
  const reverse = async () => { await post(`/production/entries/${row.id}/reverse`, { reason }); onSaved('Entry corrected'); };
  return <>
    <SidePanel title={`Challan ${row.challanNo || ''}`} onClose={onClose} tone="danger" saveLabel="Reverse this entry" disabled={!reason.trim()} onSave={canCorrect && open ? reverse : undefined} extra={out && list.length > 0 && <Button type="button" onClick={() => setPrinting(true)}>Print challan</Button>}>
      <Facts rows={[['Process', PROCESS[row.process].label], [ship ? 'Forwarder' : 'Supplier', row.party], ['Date', fmtDate(row.date)], ['Entered by', row.createdByName], ['Status', row.reversalOfId ? 'Correction' : row.reversed ? 'Reversed' : 'Saved'], ['Remarks', row.remarks]]} />
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="ct-size"><thead><tr><th>Job</th><th>Colour</th><th>Pcs</th><th>{ship ? 'Cartons' : 'Reject'}</th></tr></thead><tbody>{(open ? list : [row]).map((r) => <tr key={r.id} className={r.id === row.id && list.length > 1 ? 'is-sum' : ''}><td>{displayJobNo(r.jobNo, r.buyer)}</td><td>{r.color}</td><td>{fmtNum(r.qty)}</td><td>{(ship ? r.cartons : r.rejectQty) ? fmtNum(ship ? r.cartons! : r.rejectQty) : ''}</td></tr>)}</tbody></table></div>
      {canCorrect && open && <Field label={`Reason for reversing ${displayJobNo(row.jobNo, row.buyer)} ${row.color}, ${fmtNum(row.qty)} pcs`} wide><Text maxLength={300} value={reason} onText={setReason} /></Field>}
    </SidePanel>
    {printing && <div className="trims-gate-pass-print">
      <h2>Northern Fashions Ltd</h2>
      <h3>Delivery Challan: {row.challanNo}</h3>
      <p>Date: {fmtDate(row.date)}{row.party ? ` · To: ${row.party}` : ''} · {ship ? 'Goods: packed garments for shipment' : `For: ${row.process.startsWith('PRINT') ? 'Printing' : 'Embroidery'} · Goods: cut panels, to be returned`}</p>
      <table data-no-export="true"><thead><tr><th>SL</th><th>Buyer</th><th>Job</th><th>Style</th><th>Colour</th><th>Pcs</th>{ship && <th>Cartons</th>}<th>Remarks</th></tr></thead><tbody>{list.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td>{r.buyer}</td><td>{displayJobNo(r.jobNo, r.buyer)}</td><td>{r.styleNo}</td><td>{r.color}</td><td>{fmtNum(r.qty)}</td>{ship && <td>{r.cartons ? fmtNum(r.cartons) : ''}</td>}<td>{r.remarks || ''}</td></tr>)}<tr><td colSpan={5}><b>Total</b></td><td><b>{fmtNum(total)}</b></td>{ship && <td><b>{fmtNum(cartons)}</b></td>}<td /></tr></tbody></table>
      <div className="signatures"><span>Prepared By</span><span>Security</span><span>Received By</span></div>
    </div>}
  </>;
}
