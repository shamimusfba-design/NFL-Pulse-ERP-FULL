'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { ListKey } from '../../lib/lists';
import { addDays, CapacityData, daysBetween, LoadRow } from '../../lib/planning';
import { Facts, Field, N, Num, post, SidePanel, Tabs, Text } from '../fabric/kit';
import { Alert, Button, Choice } from '../ui';
import { jobText } from './parts';

/** The sections that Central Planning plans. Knitting and dyeing have their own section planner. */
export const CENTRAL: Record<string, ListKey> = { cutting: 'SUPPLIER_OTHER', printing: 'SUPPLIER_PRINTING', embroidery: 'SUPPLIER_EMBROIDERY', sewing: 'SUPPLIER_SEWING', finishing: 'SUPPLIER_OTHER' };
const REASONS = ['Over capacity', 'Behind plan', 'Fabric late', 'Trims late', 'Earlier shipment', 'Machine or line stopped'];

/** One job in one section, from the Capacity page: other dates, or (partly) to a supplier. */
export function MovePanel({ data, rows, section, id, today, onJob, onClose, onSaved }: { data: CapacityData; rows: LoadRow[]; section: string; id: string; today: string; onJob: () => void; onClose: () => void; onSaved: (t: string) => void }) {
  const s = data.sections.find((x) => x.section === section)!, head = data.jobs[id], mine = rows.filter((r) => r.styleId === id && r.section === section), own = mine.find((r) => !r.out), away = mine.find((r) => r.asked), at = own || away || mine[0], later = (d: string) => (d > today ? d : today);
  const was = { qty: away?.asked || 0, vendor: away?.vendor || '', from: away?.out ? away.start : later(at.start), to: away?.out ? away.end : later(at.end) };
  const [tab, setTab] = useState<'DATE' | 'OUT'>(own ? 'DATE' : 'OUT'), [start, setStart] = useState(at.start), [end, setEnd] = useState(at.end), [qty, setQty] = useState(was.qty ? String(Math.round(was.qty)) : ''), [vendor, setVendor] = useState(was.vendor), [from, setFrom] = useState(was.from), [to, setTo] = useState(was.to), [reason, setReason] = useState(''), [clash, setClash] = useState<{ text: string; how: 'PUSH' | 'ALLOW' } | null>(null);
  const moveStart = (v: string) => { if (v && start && end) setEnd(addDays(v, daysBetween(start, end))); setStart(v); setClash(null); };
  const save = async () => {
    const body = tab === 'DATE' ? { start, end, onOverlap: clash?.how } : { outside: { qty: N(qty), vendor, ...(N(qty) ? { from, to } : {}) } };
    try { await post('/planning/capacity/move', { styleId: id, section, reason, ...body }); } catch (e: any) { if (e.data?.code === 'GANTT_OVERLAP') setClash({ text: `${e.message}: ${(e.data.clashes || []).slice(0, 5).map((c: any) => c.jobNo).join(', ')}${e.data.total > 5 ? ` and ${e.data.total - 5} more` : ''}`, how: 'PUSH' }); throw e; }
    onSaved(`${jobText(head)}: ${s.label.toLowerCase()} ${tab === 'DATE' ? 'moved' : N(qty) ? 'given outside' : 'back in our factory'}`);
  };
  return (
    <SidePanel title={`${s.label} · ${jobText(head)}`} onClose={onClose} onSave={save} extra={<Button type="button" onClick={onJob}>Open job</Button>} disabled={tab === 'DATE' ? !start || end < start || (start === at.start && end === at.end) : N(qty) === was.qty && vendor === was.vendor && from === was.from && to === was.to}>
      <Facts rows={[['Style', head.styleNo], ['Buyer', head.buyer], ['Order', `${fmtNum(head.orderQty)} pcs`], ['Ship date', fmtDate(head.ccd)], ['Planned', `${fmtDate(at.start)} to ${fmtDate(at.end)}`], ['Still to do', own ? `${fmtNum(Math.round(own.left ?? own.qty))} pcs` : ''], ['Outside', was.qty ? `${fmtNum(Math.round(was.qty))} pcs${was.vendor ? `, ${was.vendor}` : ''}` : '']]} />
      {own && <div className="fl-wide"><Tabs value={tab} onChange={setTab} items={[['DATE', 'Dates'], ['OUT', 'Subcontract']]} /></div>}
      {tab === 'DATE' ? <>
        <Field label="Start"><Text type="date" required max={head.ccd || undefined} value={start} onText={moveStart} /></Field>
        <Field label="Finish"><Text type="date" required min={start || today} max={head.ccd || undefined} value={end} onText={(v) => { setEnd(v); setClash(null); }} /></Field>
        {clash && <div className="fl-wide"><Alert tone="warn">{clash.text}</Alert><Tabs value={clash.how} onChange={(how) => setClash({ ...clash, how })} items={[['PUSH', 'Move the later jobs'], ['ALLOW', 'Share the line 50% / 50%']]} /></div>}
      </> : <>
        <Field label="Quantity (pcs)"><Num required value={qty} onText={setQty} /></Field>
        <Field label="Supplier"><Choice maxLength={120} list={CENTRAL[section]} value={vendor} onText={setVendor} /></Field>
        <Field label="Goes out"><Text type="date" required={N(qty) > 0} value={from} onText={setFrom} /></Field>
        <Field label="Back"><Text type="date" required={N(qty) > 0} min={from || undefined} max={head.ccd || undefined} value={to} onText={setTo} /></Field>
      </>}
      <Field label="Reason" wide><Text required list="mv-reasons" maxLength={300} value={reason} onText={setReason} /></Field><datalist id="mv-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
    </SidePanel>
  );
}
