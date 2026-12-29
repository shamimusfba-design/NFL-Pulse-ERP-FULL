'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { ListKey } from '../../lib/lists';
import { addDays, Advice, BEHIND, CapacityData, Cell, Change, daysBetween, effectOf, loadPct, loadTone, slotDays, workDays } from '../../lib/planning';
import { Facts, Field, N, Num, Pick, post, SidePanel, Tabs, Text } from '../fabric/kit';
import { Alert, Choice } from '../ui';
import { jobText } from './parts';

export const SUPPLIER_LIST: Record<string, ListKey> = { yarnDyeing: 'SUPPLIER_YARN', knitting: 'SUPPLIER_KNITTING', dyeing: 'SUPPLIER_DYEING', aop: 'SUPPLIER_FABRIC_FINISH', printing: 'SUPPLIER_PRINTING', embroidery: 'SUPPLIER_EMBROIDERY', sewing: 'SUPPLIER_SEWING', garmentWash: 'SUPPLIER_WASH' };
const REASONS = ['Over capacity', 'Behind plan', 'Fabric late', 'Trims late', 'Earlier shipment', 'Machine or line stopped'];
type Line = { key: string; line: string; floor: string; factory: string; jobs: number; until: string };

/** One job in one section, moved from the capacity plan: other dates, another line or factory, or to a supplier. What it does to every period stands under it. */
export function MovePanel({ data, map, section, id, advice, out, today, onClose, onSaved }: { data: CapacityData; map: Map<string, Cell>; section: string; id: string; advice?: Advice; /** opened from the row of the suppliers */ out?: boolean; today: string; onClose: () => void; onSaved: (t: string) => void }) {
  const s = data.sections.find((x) => x.section === section)!, head = data.jobs[id], unit = s.unit.toLowerCase(), own = data.rows.find((r) => r.styleId === id && r.section === section && !r.out), away = data.rows.find((r) => r.styleId === id && r.section === section && r.out), at = own || away!, open = own ? own.left ?? own.qty : 0;
  const later = (d: string) => (d > today ? d : today), outAt = away ? { from: away.start, to: away.end } : { from: later(at.start), to: later(at.end) };
  const [tab, setTab] = useState<'DATE' | 'OUT'>(advice?.kind || (own && !out ? 'DATE' : 'OUT')), [start, setStart] = useState(advice?.start || at.start), [end, setEnd] = useState(advice?.end || at.end), [line, setLine] = useState(''), [lines, setLines] = useState<Line[]>([]);
  const [qty, setQty] = useState(String(Math.round(advice?.kind === 'OUT' ? advice.qty + (away?.asked || 0) : away?.asked || 0) || '')), [vendor, setVendor] = useState(away?.vendor || ''), [from, setFrom] = useState(outAt.from), [to, setTo] = useState(outAt.to), [reason, setReason] = useState(advice ? REASONS[0] : ''), [clash, setClash] = useState<{ text: string; how: 'PUSH' | 'ALLOW' } | null>(null);
  const moveStart = (v: string) => { if (v && start && end) setEnd(addDays(v, daysBetween(start, end))); setStart(v); setClash(null); };
  useEffect(() => { if (section !== 'sewing' || tab !== 'DATE' || !start || !end || end < start) return; let live = true; api(`/planning/capacity/lines?styleId=${encodeURIComponent(id)}&start=${start}&end=${end}`).then((l) => live && Array.isArray(l) && setLines(l)).catch(() => live && setLines([])); return () => { live = false; }; }, [section, tab, id, start, end]);
  const change: Change | null = useMemo(() => (tab === 'DATE' ? (start && end >= start ? { start, end } : null) : { outQty: N(qty) - (away?.asked || 0) }), [tab, start, end, qty, away]);
  const effect = change ? effectOf(data, map, section, id, change, today) : [], dated = start !== at.start || end !== at.end, free = own && (own.min! < own.start || own.max! > own.end) ? `${fmtDate(own.min! > today ? own.min! : today)} to ${fmtDate(own.max!)}` : '';
  const save = async () => {
    const body = tab === 'DATE' ? { ...(dated ? { start, end } : {}), line: line || undefined, onOverlap: clash?.how } : { outside: { qty: N(qty), vendor, ...(N(qty) ? { from, to } : {}) } };
    try { await post('/planning/capacity/move', { styleId: id, section, reason, ...body }); } catch (e: any) { if (e.data?.code === 'GANTT_OVERLAP') setClash({ text: `${e.message}: ${(e.data.clashes || []).slice(0, 5).map((c: any) => c.jobNo).join(', ')}${e.data.total > 5 ? ` and ${e.data.total - 5} more` : ''}`, how: 'PUSH' }); throw e; }
    onSaved(`${jobText(head)}: ${s.label.toLowerCase()} ${tab === 'DATE' ? 'moved' : N(qty) ? 'given outside' : 'back in our factory'}`);
  };
  const pct = (v: number, cap: number) => { const p = loadPct(v, cap), t = loadTone(p, data.thresholds); return <td className={t === 'due' ? 'r' : t === 'mid' ? 'a' : 'g'}>{p === null ? '—' : `${Math.round(p)}%`}</td>; };
  return (
    <SidePanel title={`${s.label} · ${jobText(head)}`} onClose={onClose} onSave={data.can ? save : undefined} disabled={tab === 'DATE' ? !change || (!dated && !line) : N(qty) === (away?.asked || 0) && vendor === (away?.vendor || '') && from === outAt.from && to === outAt.to}>
      <div className="fl-job fl-wide"><span><b>{head.styleNo}</b> · {fmtNum(head.orderQty)} pcs · Ship {fmtDate(head.ccd) || '—'}<br />{[head.buyer, head.merchandiser].filter(Boolean).join(' · ')}</span></div>
      <Facts rows={[['Planned', `${fmtDate(at.start)} to ${fmtDate(at.end)}`], ['Still to do', own ? `${fmtNum(Math.round(open))} ${unit} · ${workDays(open, s.daily)} ${workDays(open, s.daily) === 1 ? 'day' : 'days'} of work` : ''], ['Free days', free], ['Outside', away ? `${fmtNum(Math.round(away.qty))} ${unit}${away.vendor ? ` · ${away.vendor}` : ''}` : '']]} />
      {data.can && <>
        {own && <div className="fl-wide"><Tabs value={tab} onChange={setTab} items={[['DATE', section === 'sewing' ? 'Dates and line' : 'Dates'], ['OUT', 'Subcontract']]} /></div>}
        {tab === 'DATE' ? <>
          <Field label="Start"><Text type="date" required max={head.ccd || undefined} value={start} onText={moveStart} /></Field>
          <Field label="Finish"><Text type="date" required min={start || today} max={head.ccd || undefined} value={end} onText={(v) => { setEnd(v); setClash(null); }} /></Field>
          {section === 'sewing' && <Field label="Line" wide><Pick value={line} empty="Present line" onText={(v) => { setLine(v); setClash(null); }} options={lines.map((l) => [l.key, `${l.factory} · ${l.floor} · ${l.line} · ${l.jobs ? `${l.jobs} job${l.jobs > 1 ? 's' : ''} to ${fmtDate(l.until)}` : 'free'}`])} /></Field>}
          {clash && <div className="fl-wide"><Alert tone="warn">{clash.text}</Alert><Tabs value={clash.how} onChange={(how) => setClash({ ...clash, how })} items={[['PUSH', 'Push the later jobs'], ['ALLOW', 'Share the line 50% / 50%']]} /></div>}
        </> : <>
          <Field label={`Quantity (${unit})`}><Num required value={qty} onText={setQty} /></Field>
          <Field label="Supplier"><Choice maxLength={120} list={SUPPLIER_LIST[section] || 'SUPPLIER_OTHER'} value={vendor} onText={setVendor} /></Field>
          <Field label="Goes out"><Text type="date" required={N(qty) > 0} value={from} onText={setFrom} /></Field>
          <Field label="Back"><Text type="date" required={N(qty) > 0} min={from || undefined} max={head.ccd || undefined} value={to} onText={setTo} /></Field>
        </>}
        <Field label="Reason" wide><Text required list="mv-reasons" maxLength={300} value={reason} onText={setReason} /></Field><datalist id="mv-reasons">{REASONS.map((r) => <option key={r} value={r} />)}</datalist>
        {effect.length > 0 && <table className="ct-size fl-wide pl-effect"><thead><tr><th>Period</th><th>Now</th><th>After</th><th>{s.unit === 'KG' ? 'Kg' : 'Pcs'} after</th></tr></thead><tbody>{effect.map((e) => <tr key={e.slot}><td>{e.slot === BEHIND ? 'Behind' : `${fmtDate(slotDays(e.slot).from)} to ${fmtDate(slotDays(e.slot).to)}`}</td>{e.slot === BEHIND ? <><td>{workDays(e.before, s.daily)} days</td><td>{workDays(e.after, s.daily)} days</td></> : <>{pct(e.before, e.capacity)}{pct(e.after, e.capacity)}</>}<td>{fmtNum(Math.round(e.after))}</td></tr>)}</tbody></table>}
      </>}
    </SidePanel>
  );
}
