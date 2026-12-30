'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { sum } from '../../lib/cutting';
import { fmtDate, fmtNum } from '../../lib/format';
import { byPo } from '../../lib/job-qty';
import { Status, type StatusMap, Tabs } from '../fabric/kit';
import { Picture } from '../management/JobSummary';
import { type Col, day, num, Result, type Row, Table } from '../management/JobTable';
import '../management/management.css';
import { fileKindName, openFile } from '../sample/Files';
import { LAB_DIP } from '../sample/sample';
import { Alert, Badge } from '../ui';
import type { Detail } from '../workflow/JobWorkflowPanel';

type Tab = 'qty' | 'print' | 'fabric' | 'sample' | 'docs';
const ORDER: StatusMap = { NOT_ORDERED: ['Not ordered', 'red'], ORDERED: ['Ordered', 'blue'], PARTLY: ['Partly in-house', 'amber'], IN_HOUSE: ['In-house', 'green'], NOT_NEEDED: ['Not needed', null] };
const PP: StatusMap = { WAIT: ['Not started', null], READY: ['Not sent', 'amber'], SENT: ['With the buyer', 'blue'], DONE: ['Approved', 'green'] };
const Due = ({ who }: { who: string }) => <Badge tone="balance">{`${who} due`}</Badge>;
const real = (p: Row) => !!p.poNumber && !/^IMPORT/.test(p.poNumber);

/** Step 1 of the approval: all that is known of a job before it starts, and what somebody still has to give. `form` is what Planning enters itself. */
export function JobBrief({ d, desk, shipDate, form, formDue, reload }: { d: Detail & { samples?: Row[] }; desk: string; shipDate: string | null; form: React.ReactNode; /** Planning has not entered it yet */ formDue: boolean; reload: () => unknown }) {
  const s = d.style, [tab, setTab] = useState<Tab>('qty'), [fabric, setFabric] = useState<Row[] | null>(null), [error, setError] = useState('');
  useEffect(() => { api(`${desk}/release-draft`).then((x) => setFabric(Array.isArray(x?.lines) ? x.lines : [])).catch(() => setFabric([])); }, [desk]);
  const cad: Row[] = d.stepData.CAD?.parts || [], sheet = d.stepData.FABRIC_SHEET || {}, kg = Number(sheet.finishKg || d.stepData.CAD?.finishKg || 0), ie = d.stepData.IE || {}, cells: Row[] = (s.breakdowns || []).filter((b: Row) => b.qty > 0), colours = [...new Set(cells.map((b) => b.color as string))], pos: Row[] = s.purchaseOrders || [], named = pos.filter(real), print = !!s.printEmbType && s.printEmbType !== 'None';
  const SIZE = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL'], rank = (z: string) => { const i = SIZE.indexOf(z.toUpperCase()); return i < 0 ? 100 + (parseFloat(z) || 0) : i; }, sizes = [...new Set([...cells, ...pos.flatMap((p) => p.breakdowns || [])].map((b: Row) => b.size as string).filter((z) => z && z !== 'ALL'))].sort((a, b) => rank(a) - rank(b));
  const lines = byPo(pos.map((p) => ({ ...p, poNumber: real(p) ? p.poNumber : 'No PO number', qty: p.totalQty, ccd: p.ccd || p.shipmentDate })) as Parameters<typeof byPo>[0]), of = (c: string, z?: string) => sum(cells.filter((b) => b.color === c && (!z || b.size === z)), (b) => b.qty), total = sum(cells, (b) => b.qty), inPo = sum(pos, (p) => p.totalQty || 0);
  const trims: Row[] = s.trimsChecklist?.lines || [], list = s.trimsChecklist?.status, state = (t: Row) => (Number(t.receivedQty) >= Number(t.requiredQty) && Number(t.requiredQty) > 0 ? 'IN_HOUSE' : Number(t.receivedQty) > 0 ? 'PARTLY' : t.orderStatus);
  const has = (k: string) => ['SENT', 'DONE'].includes(d.steps[k]), done = (k: string) => d.consumptions.find((c) => c.key === k)?.done, file = (...k: string[]) => d.files.filter((f) => k.includes(f.kind)), dip = new Map<string, Row>((s.labDips || []).map((l: Row) => [l.color, l]));
  const docs: { name: string; who: string; ok: boolean; files: Detail['files']; href?: string; note?: string }[] = [
    { name: 'PO sheet', who: 'Merchandiser', ok: named.length > 0, files: [], note: named.map((p) => p.poNumber).join(', ') }, { name: 'Fabric order sheet', who: 'Merchandiser', ok: has('FABRIC_SHEET'), files: [], href: sheet.finishKg ? `/print/company-form/${s.id}/live-BULK_FABRIC_ORDER` : undefined },
    { name: 'Trims checklist', who: 'Merchandiser', ok: !!list && list !== 'DRAFT', files: [], note: trims.length ? `${trims.length} items` : '' }, { name: 'Tech pack', who: 'Merchandiser', ok: file('TECH_PACK').length > 0, files: file('TECH_PACK') }, ...(print ? [{ name: 'Artwork', who: 'Merchandiser', ok: file('ARTWORK').length > 0, files: file('ARTWORK') }] : []),
    { name: 'Measurement sheet', who: 'Merchandiser', ok: file('MEASUREMENT').length > 0, files: file('MEASUREMENT') }, { name: 'CAD consumption', who: 'CAD', ok: !!done('CAD'), files: file('MARKER', 'PATTERN'), note: kg ? `${num(kg)} kg` : '' }, { name: 'IE bulletin', who: 'IE', ok: !!done('IE'), files: [], note: ie.smv ? `SMV ${ie.smv}` : '' }, { name: 'Thread consumption', who: 'IE', ok: !!done('THREAD'), files: [] }, ...(d.lace ? [{ name: 'Lace consumption', who: 'CAD', ok: !!done('LACE'), files: [] }] : []),
    ...d.files.filter((f) => !['TECH_PACK', 'ARTWORK', 'MEASUREMENT', 'MARKER', 'PATTERN'].includes(f.kind)).map((f) => ({ name: fileKindName(f.kind), who: '', ok: true, files: [f] })),
  ];
  const facts: [string, React.ReactNode, string?][] = [/* style, item, quantity, ship date and merchandiser stand in the line above */ ...(shipDate ? [] : [['Ship date', '', 'Merchandiser'] as [string, string, string]]), ['PO', named.length > 2 ? `${named.length} POs` : named.map((p) => p.poNumber).join(', '), 'Merchandiser'], ['Colours', colours.length || '', 'Merchandiser'], ['SMV', ie.smv, 'IE'], ['Machines', ie.machines], ['Finish fabric', kg ? `${num(kg)} kg` : '', 'CAD'], ['Print / embroidery', print ? s.printEmbType : s.printEmbType === 'None' ? 'None' : ''], ['Season', s.season], ['Destination', [...new Set(pos.map((p) => p.destination).filter(Boolean))].join(', ')]];
  const items: [Tab, string, number?][] = [['qty', 'Quantity'], ['print', 'Print & Emb', formDue ? 1 : undefined], ['fabric', 'Fabric & Trims', fabric && (!fabric.length ? 1 : 0) + (trims.length ? 0 : 1) || undefined], ['sample', 'Sample'], ['docs', 'Documents', docs.filter((x) => !x.ok).length || undefined]];
  const samples: Row[] = d.samples || [], pp = d.stepData.PP_SAMPLE || {};
  return <>
    <div className="jb-top"><Picture style={{ ...s, item: s.planningItemDesc || s.itemDescription }} can={!!d.can.EDIT} onChange={reload} /><div className="ap-facts">{facts.filter(([, v, who]) => v || who).map(([k, v, who]) => <div key={k}><small>{k}</small>{v ? <b>{v}</b> : <Due who={who!} />}</div>)}</div></div>
    <Tabs<Tab> items={items} value={tab} onChange={setTab} />
    {error && <Alert tone="danger">{error}</Alert>}
    {tab === 'qty' && <>
      <h3>By colour and size</h3>{colours.length ? <Table total rows={colours.map((c) => ({ c }))} cols={[['Colour', (r) => r.c], ...sizes.map((z): Col => [z, (r) => num(of(r.c, z)), num(sum(cells.filter((b) => b.size === z), (b) => b.qty))]), ['Total', (r) => <b>{num(of(r.c))}</b>, num(total)]]} /> : <Due who="Merchandiser" />}
      {colours.length > 0 && total !== s.quantity && <p className="is-late">{fmtNum(Math.abs(s.quantity - total))} pcs {total < s.quantity ? 'of the order without colour and size' : 'more than the order'}</p>}
      <h3>By PO</h3>{lines.length ? <Table total rows={lines} cols={[['PO no.', (r) => r.po], ['Destination', (r) => r.destination], ['Ship date', (r) => day(r.ccd)], ['Colour', (r) => (r.sub ? 'Total' : r.color)], ...sizes.map((z): Col => [z, (r) => num(r.at[z]), num(sum(lines, (r) => (r.sub ? 0 : r.at[z] || 0)))]), ['Total', (r) => <b>{num(r.qty)}</b>, num(inPo)]]} /> : <Due who="Merchandiser" />}
      {lines.length > 0 && inPo !== s.quantity && <p className="is-late">The POs hold {fmtNum(inPo)} pcs, the order {fmtNum(s.quantity)}</p>}
    </>}
    {/* kept while another tab is open: what is typed must not get lost */}
    <div hidden={tab !== 'print'} className="jb-own">{form}</div>
    {tab === 'fabric' && <>
      <h3>Fabric by colour</h3>{!fabric ? null : fabric.length ? <Table total rows={fabric} cols={[['Colour', (r) => r.colour], ['Pantone', (r) => r.colourCode], ['Lab dip', (r) => <Status map={LAB_DIP} value={dip.get(r.colour)?.status} />], ['Part', (r) => r.part], ['Fabric type', (r) => r.fabric], ['GSM', (r) => r.gsm], ['Composition', (r) => r.composition], ['Consumption (kg/dz)', (r) => { const x = cad.find((p) => (p.part || '') === (r.part || '') && String(p.fabric || p.part || 'Fabric') === r.fabric); return x ? fmtNum(Number(x.consKgDz), 3) : ''; }], ['Required (kg)', (r) => <b>{fmtNum(r.finishKg, 1)}</b>, fmtNum(sum(fabric, (r) => r.finishKg), 1)]]} /> : <Due who={done('CAD') ? 'Merchandiser' : 'CAD'} />}
      <h3>Trims and accessories</h3>{trims.length ? <Table rows={trims} cols={[['Item', (r) => r.name], ['Colour', (r) => r.colour], ['Size', (r) => r.size], ['Description', (r) => r.spec], ['Supplier', (r) => r.supplier], ['Required', (r) => `${num(r.requiredQty)} ${r.unit}`], ['Received', (r) => num(r.receivedQty)], ['Status', (r) => <Status map={ORDER} value={state(r)} />]]} /> : <Due who="Merchandiser" />}
    </>}
    {tab === 'sample' && <>
      <h3>PP sample</h3><div className="ap-docs"><Status map={PP} value={d.steps.PP_SAMPLE || 'WAIT'} />{pp.sentAt && <span>Sent {fmtDate(pp.sentAt)}</span>}{pp.comments && <span>{pp.comments}</span>}</div>
      <h3>All samples</h3>{samples.length ? <Table rows={samples} cols={[['Sample', (r) => r.sampleType], ['Round', (r) => r.round], ['Required', (r) => day(r.requiredDate)], ['Sent', (r) => day(r.sentAt)], ['Qty', (r) => num(r.sentQty)], ["Buyer's answer", (r) => (r.result ? <Result value={r.result === 'APPROVED' ? 'Approved' : 'Revise'} /> : r.sentAt ? 'Waiting' : '')], ['Comments', (r) => r.comments]]} /> : <p>No sample entered for this style</p>}
    </>}
    {tab === 'docs' && <Table rows={docs} cols={[['Document', (r) => r.name], ['Status', (r) => (r.ok ? <Badge tone="done">✓ Received</Badge> : <Due who={r.who} />)], ['Details', (r) => r.note], ['File', (r) => (r.href || r.files.length ? <span className="ap-docs jb-files">{r.href && <a className="nos-btn nos-btn-secondary nos-btn-sm" href={r.href}>Open</a>}{r.files.map((f: Detail['files'][0]) => <button key={f.id} type="button" className="nos-btn nos-btn-secondary nos-btn-sm" onClick={() => { setError(''); openFile(f).catch((e) => setError(e.message)); }}>{f.name}</button>)}</span> : '')]]} />}
  </>;
}
