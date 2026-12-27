'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { displayJobNo } from '../../lib/display';
import { fmtDate } from '../../lib/format';
import { DocList, DocRow } from '../merch/ApprovedDocs';
import { coloursOf, completionRows, TaRow } from '../../lib/tna-view';
import { kg, LoadError, Status, StatusMap, Tabs, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Card, SkeletonTable } from '../ui';
import { FabricDays, History, LabResults, OrderPapers, ProductionDays, SewingDays, StylePast, TaTable, TrimsAndSamples } from './JobHistory';
import JobSummary from './JobSummary';
import { OrderCompletion } from './OrderCompletion';
import JobQuality from '../quality/JobQuality';
import './management.css';

type Row = Record<string, any>;
const STEP: Record<string, string> = { ORDER: 'Order', CAD: 'CAD', IE: 'IE', PP_SAMPLE: 'PP sample', THREAD: 'Thread', FABRIC_SHEET: 'Fabric sheet', TNA: 'T&A', FILE_HANDOVER: 'File handover', PRE_PRODUCTION: 'Pre-production', SIZE_SET: 'Size set', PP_MEETING: 'PP meeting' };
const STEP_STATUS: StatusMap = { DONE: ['Done', 'green'], READY: ['To do', 'amber'], SENT: ['Sent', 'blue'], REVIEW: ['Review', 'red'], WAIT: ['Waiting', null] };
const RESULT: StatusMap = { Pass: ['Pass', 'green'], PASS: ['Pass', 'green'], Fail: ['Fail', 'red'], FAIL: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'], Approved: ['Approved', 'green'], Submitted: ['Submitted', 'amber'], Rejected: ['Rejected', 'red'], 'Not recorded': ['Not recorded', null] };
const PCS: [string, string][] = [['CUT', 'Cut'], ['PRINT_RECEIVE', 'Print received'], ['EMB_RECEIVE', 'Embroidery received'], ['INPUT', 'Sewing input'], ['SEW', 'Sewn'], ['FINISH', 'Finished'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];
const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((a, r) => a + (f(r) || 0), 0);

function Step({ label, done, need, unit, note }: { label: string; done: number; need?: number; unit: string; note?: string }) {
  const pct = need ? Math.min(100, Math.round((done / need) * 100)) : null;
  return <div className="mg-step"><span>{label}</span><b>{kg(done)} <small>{need ? `of ${kg(need)} ` : ''}{unit}</small></b>{pct !== null ? <div className="mg-bar" data-fx-ignore><i className={pct >= 98 ? 'ok' : ''} style={{ width: `${pct}%` }} /></div> : note ? <small>{note}</small> : null}</div>;
}

type Tab = 'summary' | 'completion' | 'ta' | 'production' | 'sewing' | 'fabric' | 'quality' | 'materials';
const TABS: [Tab, string][] = [['summary', 'Summary'], ['completion', 'Order completion'], ['ta', 'T&A'], ['production', 'Production'], ['sewing', 'Sewing lines'], ['fabric', 'Fabric & lab'], ['quality', 'Quality'], ['materials', 'Trims & samples']];

/** One job from order to shipment, each figure from the department that owns it. */
export default function JobView({ jobNo }: { jobNo: string }) {
  const at = `/management/jobs/${encodeURIComponent(jobNo)}`, { data, ready, error, load } = useLists({ j: at }), docs = useLists({ d: `/merch/files/approved?jobNo=${encodeURIComponent(jobNo)}` }), past = useLists({ h: `${at}/history` });
  const [tab, setTab] = useState<Tab>('summary');
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab') as Tab; if (TABS.some(([k]) => k === t)) setTab(t); }, []);
  const open = (t: Tab) => { setTab(t); window.history.replaceState(window.history.state, '', `${window.location.pathname}${t === 'summary' ? '' : `?tab=${t}`}`); };
  const j: Row | undefined = data.j, h: History | undefined = past.data.h;
  const pieces = j ? j.styles.flatMap((s: Row) => s.production) as Row[] : [], many = (j?.styles.length || 0) > 1, of = (name: string, s: Row) => (many ? `${name} · ${s.styleNo}` : name);
  const late = h ? h.styles.flatMap((s) => s.ta.filter((r) => !r.done && r.late > 0).map((r) => ({ ...r, styleNo: s.styleNo }))) : [], past360 = (s: Row) => h?.styles.find((x) => x.id === s.id);
  const chartRows = (s: StylePast) => { const x = j?.styles.find((y: Row) => y.id === s.id), made = (x?.production || []) as Row[]; return completionRows(s.ta, Object.fromEntries(PCS.map(([p]) => [p, sum(made, (r) => r[p])])), x?.qty || 0, x?.ccd || null, h!.today); };
  const waiting = (r: TaRow) => (r.key === 'trims' && !r.done ? (h?.trims || []).filter((t) => t.need - t.received >= 1).slice(0, 10).map((t) => ({ name: [t.name, t.colour, t.size].filter(Boolean).join(' · '), text: `${kg(t.need - t.received)} ${t.unit} due` })) : []);
  return (
    <Shell title="Job 360">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {j && <>
          <div className="mg-head"><h2>{displayJobNo(j.jobNo, j.buyer)}</h2><span>{j.buyer}</span><span>{j.styles.map((s: Row) => s.styleNo).join(', ')}</span><span>{kg(j.orderQty)} pcs</span>{j.styles[0]?.ccd && <span>CCD {fmtDate(j.styles[0].ccd)}{sum(pieces, (r) => r.SHIP) < j.orderQty && <b style={{ color: j.styles[0].daysLeft < 0 ? 'var(--nos-balance)' : 'var(--nos-mid)' }}> · {j.styles[0].daysLeft < 0 ? `${-j.styles[0].daysLeft} days passed` : `${j.styles[0].daysLeft} days left`}</b>}</span>}{h?.styles.filter((s) => s.ship).map((s) => <span key={s.id}>{s.ship!.cancelled ? <Badge tone="balance">Cancelled</Badge> : s.ship!.date ? <>Factory ship date <b style={{ color: 'var(--nos-mid)' }}>{fmtDate(s.ship!.date)}</b></> : null}{s.ship!.reason && ` · ${s.ship!.reason}`}</span>)}<span>Factory {j.factoryCode}</span></div>
          <Tabs<Tab> value={tab} onChange={open} items={TABS.map(([k, label]): [Tab, string, number?] => [k, label, k === 'ta' ? late.length : undefined])} />
          {tab !== 'summary' && tab !== 'quality' && <LoadError error={past.error} retry={past.load} />}
          {tab !== 'summary' && tab !== 'quality' && !past.ready && !past.error && <SkeletonTable rows={8} />}

          {tab === 'summary' && <JobSummary job={j} ship={(id) => h?.styles.find((x) => x.id === id)?.ship} />}

          {tab === 'completion' && <>
            {h?.styles.map((s) => <OrderCompletion key={s.id} title={of('Order completion', s)} rows={chartRows(s)} today={h.today} colours={(r) => coloursOf(r, { production: j.styles.find((x: Row) => x.id === s.id)?.production || [], knitting: j.knitting, dyeing: j.dyeing })} waiting={waiting} onOpen={open} />)}
            <Card title="From yarn to shipment"><div className="mg-flow">
              <Step label="Yarn issued" done={j.yarn.issued} unit="kg" note={j.yarn.requisitions[0]?.reqNo} />
              <Step label="Knitted" done={sum(j.knitting, (r) => r.knitted)} need={sum(j.knitting, (r) => r.required)} unit="kg" />
              <Step label="Greige received" done={j.greige.received} need={j.greige.required} unit="kg" />
              <Step label="Dyed" done={sum(j.dyeing, (r) => r.dyed)} unit="kg" />
              <Step label="Dyeing delivered" done={sum(j.dyeing, (r) => r.delivered)} need={sum(j.dyeing, (r) => r.required)} unit="kg" />
              <Step label="Fabric in store" done={j.finished.received - j.finished.issued} unit="kg" note={`${kg(j.finished.issued)} kg to cutting`} />
              {PCS.filter(([p]) => !['PRINT_RECEIVE', 'EMB_RECEIVE'].includes(p) || sum(pieces, (r) => r[p]) > 0).map(([p, label]) => <Step key={p} label={label} done={sum(pieces, (r) => r[p])} need={j.orderQty} unit="pcs" />)}
            </div></Card>
            {j.styles.map((s: Row) => <Card key={s.id} title={`Style ${s.styleNo}${s.item ? ` · ${s.item}` : ''}`} action={<Link href="/order-workflow" style={{ fontSize: 13 }}>Order workflow</Link>}>
              <div className="mg-head" style={{ marginBottom: 10 }}><span>{kg(s.qty)} pcs</span>{s.printEmb && <span>{s.printEmb}</span>}{s.line && <span>Line {s.line.name} · {fmtDate(s.line.start)} to {fmtDate(s.line.finish)}{s.line.target ? ` · ${kg(s.line.target)} pcs a day` : ''}</span>}{s.taStatus && <span>T&A {s.taStatus === 'APPROVED' ? <Badge tone="done">Approved</Badge> : <Badge tone="mid">{s.taStatus.toLowerCase().replace(/_/g, ' ')}</Badge>}</span>}{s.trims && <span>Trims {s.trims.inHouse} of {s.trims.items} in-house{s.trims.status === 'REVIEW_REQUESTED' ? ', list sent back' : ''}</span>}</div>
              {s.steps.length > 0 && <div className="mg-flow" style={{ marginBottom: 10 }}>{s.steps.map((x: Row) => <div className="mg-step" key={x.step}><span>{STEP[x.step] || x.step}</span><div><Status map={STEP_STATUS} value={x.status} />{x.doneAt && <small> {fmtDate(x.doneAt)}</small>}</div></div>)}</div>}
              <OrderPapers style={s} past={past360(s)} />
            </Card>)}
            {(docs.data.d?.rows || []).filter((r: DocRow) => r.files.length > 0).map((r: DocRow) => <Card key={r.styleId} title={of('Approved documents', r)} action={<Link href="/modules/approved-docs" style={{ fontSize: 13 }}>Approved Docs</Link>}><DocList files={r.files} styleId={r.styleId} readOnly onChange={docs.load} /></Card>)}
            {j.tasks.length > 0 && <Card title="Pending work"><div className="mg-list">{j.tasks.map((t: Row) => <div key={t.id}><span>{t.title}</span><b>{t.createdAt && fmtDate(t.createdAt)}</b></div>)}</div></Card>}
          </>}

          {tab === 'ta' && h && h.styles.map((s) => <Card key={s.id} title={of('T&A plan and what happened', s)} action={<Link href="/modules/planning" style={{ fontSize: 13 }}>Planning</Link>}><TaTable rows={s.ta} /></Card>)}

          {tab === 'production' && <>
            {j.styles.filter((s: Row) => s.production.length > 0).map((s: Row) => <Card key={s.id} title={of('Production by colour (pcs)', s)}><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Colour</th><th>Order</th>{PCS.map(([p, l]) => <th key={p}>{l}</th>)}<th>Reject</th><th>Sewing WIP</th><th>Packed stock</th></tr></thead><tbody>{s.production.map((r: Row) => <tr key={r.color}><td className="l">{r.color}</td><td>{r.orderQty ? kg(r.orderQty) : ''}</td>{PCS.map(([p]) => <td key={p}>{r[p] ? kg(r[p]) : ''}</td>)}<td style={{ color: 'var(--nos-balance)' }}>{r.reject ? kg(r.reject) : ''}</td><td>{r.sewingWip ? kg(r.sewingWip) : ''}</td><td>{r.packedStock ? kg(r.packedStock) : ''}</td></tr>)}</tbody></table></div></Card>)}
            {h && h.styles.map((s) => <ProductionDays key={s.id} title={of('Production by day (pcs)', s)} past={s} order={j.styles.find((x: Row) => x.id === s.id)?.qty || 0} />)}
          </>}

          {tab === 'sewing' && h && <SewingDays data={h.sewing} />}

          {tab === 'fabric' && <>
            {h && <LabResults rows={h.fabric.colours} />}
            {j.dyeing.length > 0 && <Card title="Dyeing by colour (kg)" action={<Link href="/modules/dyeing/entry" style={{ fontSize: 13 }}>Dyeing</Link>}><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Colour</th><th className="l">Fabric</th><th className="l">Dyeing at</th><th>Required</th><th>Dyed</th><th>Delivered</th><th>Balance</th><th>T&A end</th><th>Lab dip</th><th>Lab test</th><th>Inspection</th></tr></thead><tbody>{j.dyeing.map((r: Row) => <tr key={r.id}><td className="l">{r.color}</td><td className="l">{r.fabric}</td><td className="l">{r.factory}</td><td>{kg(r.required)}</td><td>{kg(r.dyed)}</td><td style={{ color: 'var(--nos-done)' }}>{kg(r.delivered)}</td><td style={{ color: r.required - r.delivered > 1 ? 'var(--nos-balance)' : undefined }}>{kg(Math.max(0, r.required - r.delivered))}</td><td>{r.due ? fmtDate(r.due) : ''}</td><td><Status map={RESULT} value={r.labdip} /></td><td><Status map={RESULT} value={r.test} /></td><td><Status map={RESULT} value={r.inspection} /></td></tr>)}</tbody></table></div></Card>}
            {j.knitting.length > 0 && <Card title="Knitting by colour (kg)"><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Colour</th><th className="l">Fabric</th><th>Required</th><th>Knitted</th><th>Balance</th></tr></thead><tbody>{j.knitting.map((r: Row) => <tr key={r.id}><td className="l">{r.color}</td><td className="l">{r.fabric}</td><td>{kg(r.required)}</td><td>{kg(r.knitted)}</td><td style={{ color: r.required - r.knitted > 1 ? 'var(--nos-balance)' : undefined }}>{kg(Math.max(0, r.required - r.knitted))}</td></tr>)}</tbody></table></div></Card>}
            {h && <FabricDays rows={h.fabric.days} />}
          </>}

          {tab === 'quality' && j.styles.map((s: Row) => <JobQuality key={s.id} styleId={s.id} jobNo={j.jobNo} title={of('Quality by section', s)} empty />)}
          {tab === 'materials' && h && <TrimsAndSamples past={h} />}
        </>}
      </div>
    </Shell>
  );
}
