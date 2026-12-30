'use client';
import React, { useState } from 'react';
import { buyerName } from '../../lib/buyer';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { expected, leftOf, levelOf, OpenGroup, QuotaJob, QuotaLine, QuotaReport, SampleItem } from '../../lib/quota';
import { monthText } from '../../lib/week';
import { Facts, Field, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Badge, Button, DataGrid } from '../ui';

type Saved = { onClose: () => void; onSaved: (text: string) => void };
const orNull = (v: string) => (v.trim() === '' ? null : N(v)), shown = (v: number | null) => (v === null ? '' : String(v));

/** One sub-brand through the months. Planning types the projection of a month here. */
export function LinePanel({ d, line, month, onOrders, onClose, onSaved }: { d: QuotaReport; line: QuotaLine; month: string; onOrders: (m: string) => void } & Saved) {
  const [m, setM] = useState(month), cell = line.months[m], [typed, setTyped] = useState<string | null>(null), value = typed ?? (cell.projected ? String(cell.projected) : '');
  return (
    <SidePanel title={line.name} onClose={onClose} disabled={typed === null} saveLabel="Save projection" extra={<Button type="button" onClick={() => onOrders(m)}>Orders of {monthText(m)}</Button>}
      onSave={d.can ? async () => { await post('/quota/projection', { lineId: line.id, month: m, qty: orNull(value) }, 'PUT'); onSaved(`${line.name}: projection saved`); } : undefined}>
      <Facts rows={[['Buyer', line.buyers.join(', ')], ['Team', [line.team, line.leader].filter(Boolean).join(' · ')], ['Merchandiser', line.people.join(', ')], ['Bulk quota', line.monthQty !== null && `${fmtNum(line.monthQty)} pcs a month`]]} />
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="qt-tab"><thead><tr><th>Month</th><th>Quota</th><th>Ordered</th><th>Projected</th><th>Left</th></tr></thead><tbody>
        {d.months.map((x) => { const c = line.months[x], left = leftOf(expected(c), c.quota); return <tr key={x} tabIndex={0} aria-current={x === m} style={{ cursor: 'pointer' }} onClick={() => { setM(x); setTyped(null); }}><td>{monthText(x)}</td><td>{c.quota === null ? '' : fmtNum(c.quota)}</td><td>{c.ordered ? fmtNum(c.ordered) : ''}</td><td>{c.projected ? fmtNum(c.projected) : ''}</td><td><span className={`qt-left is-${levelOf(expected(c), c.quota)}`}>{left === null ? '' : left < 0 ? `${fmtNum(-left)} over` : fmtNum(left)}</span></td></tr>; })}
      </tbody></table></div>
      {d.can && <Field label={`Projection of ${monthText(m)}, pcs without a PO`} wide><Num step={1} value={value} onText={setTyped} /></Field>}
    </SidePanel>
  );
}

const GROUP: Record<string, string> = { dev: 'Offer / Development', sms: 'SMS', other: 'Others' };
/** The samples behind the figures of one sub-brand. */
export function ItemsPanel({ line, month, items, onClose }: { line: QuotaLine; month: string; items: SampleItem[]; onClose: () => void }) {
  return (
    <SidePanel title={`${line.name}, ${monthText(month)}`} onClose={onClose}>
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="qt-tab"><thead><tr><th>Style</th><th>Sample</th><th>Quota</th><th>Coll</th><th>Merchandiser</th><th>Received</th></tr></thead><tbody>
        {items.map((i) => <tr key={i.id}><td>{i.styleNo}{!i.accepted && <> <Badge tone="mid">Waiting</Badge></>}{i.reason && <small style={{ display: 'block', color: 'var(--nos-ink-3)' }}>{[i.reason, i.reasonBy].filter(Boolean).join(' · ')}</small>}</td><td>{i.types.join(', ')}</td><td>{i.groups.map((g) => GROUP[g]).join(', ')}</td><td>{i.coll}</td><td>{i.merchandiser}</td><td>{fmtDate(i.day)}</td></tr>)}
        {!items.length && <tr><td colSpan={6}>No sample in this month</td></tr>}
      </tbody></table></div>
    </SidePanel>
  );
}

/** Sub-brand, team and its four quotas. An empty box means no limit, 0 means none allowed. */
export function LineForm({ line, stopped, onClose, onSaved }: { line?: QuotaLine; stopped: { id: string; name: string }[] } & Saved) {
  const [f, setF] = useState({ name: line?.name || '', buyer: line?.buyers.join(', ') || '', team: line?.team || '', leader: line?.leader || '', monthQty: shown(line?.monthQty ?? null), devQuota: shown(line?.devQuota ?? null), smsQuota: shown(line?.smsQuota ?? null), otherQuota: shown(line?.otherQuota ?? null) });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), body = () => ({ ...f, monthQty: orNull(f.monthQty), devQuota: orNull(f.devQuota), smsQuota: orNull(f.smsQuota), otherQuota: orNull(f.otherQuota) });
  const old = !line && stopped.find((s) => s.name.toLowerCase() === f.name.trim().toLowerCase());
  return (
    <SidePanel title={line ? line.name : 'New sub-brand'} onClose={onClose} extra={line && <Button type="button" onClick={async () => { await post(`/quota/lines/${line.id}`, { ...body(), active: false }, 'PUT'); onSaved(`${line.name} stopped`); }}>Stop using</Button>}
      onSave={async () => { if (line || old) await post(`/quota/lines/${line?.id || (old as { id: string }).id}`, { ...body(), active: true }, 'PUT'); else await post('/quota/lines', body()); onSaved(`${f.name}: quota saved`); }}>
      <Field label="Sub-brand" wide><Text required maxLength={120} value={f.name} onText={set('name')} /></Field>
      <Field label="Buyer" wide><Text maxLength={80} value={f.buyer} onText={set('buyer')} /></Field>
      <Field label="Team"><Text maxLength={40} value={f.team} onText={set('team')} /></Field><Field label="Team leader"><Text maxLength={80} value={f.leader} onText={set('leader')} /></Field>
      <Field label="Bulk, pcs a month"><Num step={1} value={f.monthQty} onText={set('monthQty')} /></Field><Field label="Offer / Development, styles a month"><Num step={1} value={f.devQuota} onText={set('devQuota')} /></Field>
      <Field label="SMS, styles a collection"><Num step={1} value={f.smsQuota} onText={set('smsQuota')} /></Field><Field label="Others, styles a month"><Num step={1} value={f.otherQuota} onText={set('otherQuota')} /></Field>
    </SidePanel>
  );
}

/** The quota of every sub-brand follows the sales target of the month. */
export function TargetPanel({ d, onClose, onSaved }: { d: QuotaReport } & Saved) {
  const [f, setF] = useState<Record<string, string>>(Object.fromEntries(d.months.map((m) => [m, shown(d.targets[m])]))), base = d.rows.reduce((a, r) => a + (r.monthQty || 0), 0);
  return (
    <SidePanel title="Sales target of the factory" onClose={onClose} onSave={async () => { for (const m of d.months) if (f[m] !== shown(d.targets[m])) await post('/quota/target', { month: m, target: orNull(f[m]) }, 'PUT'); onSaved('Sales target saved'); }}>
      {d.months.map((m) => <Field key={m} label={`${monthText(m)}, pcs`}><Num step={1} placeholder={fmtNum(base)} value={f[m]} onText={(v) => setF({ ...f, [m]: v })} /></Field>)}
    </SidePanel>
  );
}

/** One job that belongs to another sub-brand. */
export function PickPanel({ job, rows, onClose, onSaved }: { job: QuotaJob; rows: QuotaLine[] } & Saved) {
  const own = rows.filter((l) => l.buyers.includes(buyerName(job.buyer))), [id, setId] = useState(job.lineId || '');
  return (
    <SidePanel title={displayJobNo(job.jobNo)} onClose={onClose} disabled={!id || id === job.lineId} onSave={async () => { await post('/quota/pick', { job: job.jobNo, lineId: id }, 'PUT'); onSaved(`${job.jobNo}: sub-brand saved`); }}
      extra={job.how === 'job' && <Button type="button" onClick={async () => { await post('/quota/pick', { job: job.jobNo }, 'PUT'); onSaved(`${job.jobNo}: choice taken back`); }}>Take back</Button>}>
      <Facts rows={[['Buyer', job.buyer], ['Style', job.styleNo], ['Merchandiser', job.merchandiser], ['Order', `${fmtNum(job.qty)} pcs`], ['CCD', fmtDate(job.ccd)], ['In the reports', job.group]]} />
      <Field label="Sub-brand" wide><Pick required value={id} onText={setId} empty="Select" options={(own.length ? own : rows).map((l) => [l.id, l.name])} /></Field>
    </SidePanel>
  );
}

/** Work the reports do not place: one choice for a merchandiser places all of it. */
export function Unplaced({ d, onSaved }: { d: QuotaReport; onSaved: (text: string) => void }) {
  const [error, setError] = useState(''), rows = d.open.filter((o) => o.lines.length), names = new Map(d.rows.map((r) => [r.id, r.name])); if (!rows.length) return null;
  const save = async (o: OpenGroup, lineId: string) => { if (!lineId) return; try { await post('/quota/pick', { buyer: o.buyer, ...(o.merchandiser ? { merchandiser: o.merchandiser } : { text: o.text }), lineId }, 'PUT'); setError(''); onSaved(`${o.merchandiser || o.text}: ${names.get(lineId)}`); } catch (e: any) { setError(e.message); } };
  return <>
    <h3 className="fb-h">No sub-brand yet</h3>{error && <p className="mj-bad">{error}</p>}
    <DataGrid storageKey="quota-open" exportName={null} rows={rows} rowKey={(o) => o.key} columns={[
      { key: 'buyer', header: 'Buyer', width: 120, value: (o) => o.buyer }, { key: 'merch', header: 'Merchandiser', width: 260, value: (o) => o.merchandiser || o.text }, { key: 'jobs', header: 'Jobs', width: 70, numeric: true, value: (o) => o.jobs || null }, { key: 'qty', header: 'Order qty', width: 110, numeric: true, value: (o) => o.qty || null, render: (o) => (o.qty ? fmtNum(o.qty) : '') }, { key: 'samples', header: 'Samples', width: 90, numeric: true, value: (o) => o.samples || null }, { key: 'some', header: 'Job no.', width: 230, value: (o) => o.some.join(', ') },
      { key: 'pick', header: 'Sub-brand', width: 280, filterable: false, value: () => '', render: (o) => (d.can ? <Pick aria-label={`Sub-brand of ${o.merchandiser || o.text}`} value="" onText={(v) => save(o, v)} empty="Select" options={o.lines.map((id) => [id, names.get(id) || ''])} /> : null) },
    ]} />
    <h3 className="fb-h">Quota</h3>
  </>;
}
