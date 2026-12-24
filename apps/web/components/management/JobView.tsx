'use client';
import React from 'react';
import Link from 'next/link';
import { displayJobNo } from '../../lib/display';
import { fmtDate } from '../../lib/format';
import { kg, LoadError, Status, StatusMap, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Badge, Card, SkeletonTable } from '../ui';
import './management.css';

type Row = Record<string, any>;
const STEP: Record<string, string> = { ORDER: 'Order', CAD: 'CAD', IE: 'IE', PP_SAMPLE: 'PP sample', THREAD: 'Thread', FABRIC_SHEET: 'Fabric sheet', TNA: 'T&A', FILE_HANDOVER: 'File handover', PRE_PRODUCTION: 'Pre-production', SIZE_SET: 'Size set', PP_MEETING: 'PP meeting' };
const STEP_STATUS: StatusMap = { DONE: ['Done', 'green'], READY: ['To do', 'amber'], SENT: ['Sent', 'blue'], REVIEW: ['Review', 'red'], WAIT: ['Waiting', null] };
const RESULT: StatusMap = { Pass: ['Pass', 'green'], PASS: ['Pass', 'green'], Fail: ['Fail', 'red'], FAIL: ['Fail', 'red'], Hold: ['Hold', 'amber'], Retest: ['Retest', 'amber'], Approved: ['Approved', 'green'], Submitted: ['Submitted', 'amber'], Rejected: ['Rejected', 'red'], 'Not recorded': ['Not recorded', null] };
const CHECK: Record<string, string> = { END_LINE: 'End line', IN_LINE: 'In line', AUDIT: 'Final audit' };
const PCS: [string, string][] = [['CUT', 'Cut'], ['PRINT_RECEIVE', 'Print received'], ['EMB_RECEIVE', 'Embroidery received'], ['INPUT', 'Sewing input'], ['SEW', 'Sewn'], ['FINISH', 'Finished'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];
const DATES: [string, string][] = [['orderConfirmDate', 'Order confirmed'], ['yarnInhouseDate', 'Yarn in-house'], ['knittingStart', 'Knitting start'], ['knittingEnd', 'Knitting end'], ['dyeingFinishingStart', 'Dyeing start'], ['dyeingFinishingEnd', 'Dyeing end'], ['trimsInhouseDate', 'Trims in-house'], ['ppMeetingDate', 'PP meeting'], ['cuttingStart', 'Cutting start'], ['sewingStartDate', 'Sewing start'], ['sewingEnd', 'Sewing end'], ['finishingEnd', 'Finishing end'], ['exFactoryDate', 'Ex-factory'], ['cargoClosingDate', 'Cargo closing']];
const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((a, r) => a + (f(r) || 0), 0);

function Step({ label, done, need, unit, note }: { label: string; done: number; need?: number; unit: string; note?: string }) {
  const pct = need ? Math.min(100, Math.round((done / need) * 100)) : null;
  return <div className="mg-step"><span>{label}</span><b>{kg(done)} <small>{need ? `of ${kg(need)} ` : ''}{unit}</small></b>{pct !== null ? <div className="mg-bar" data-fx-ignore><i className={pct >= 98 ? 'ok' : ''} style={{ width: `${pct}%` }} /></div> : note ? <small>{note}</small> : null}</div>;
}

/** One job from order to shipment, each figure from the department that owns it. */
export default function JobView({ jobNo }: { jobNo: string }) {
  const { data, ready, error, load } = useLists({ j: `/management/jobs/${encodeURIComponent(jobNo)}` });
  const j: Row | undefined = data.j;
  const pieces = j ? j.styles.flatMap((s: Row) => s.production) as Row[] : [];
  return (
    <Shell title="Job 360">
      <div className="fl-page">
        <LoadError error={error} retry={load} />
        {!ready && !error && <SkeletonTable rows={10} />}
        {j && <>
          <div className="mg-head"><h2>{displayJobNo(j.jobNo, j.buyer)}</h2><span>{j.buyer}</span><span>{j.factory}</span><span>{kg(j.orderQty)} pcs</span>{j.styles[0]?.ccd && <span>CCD {fmtDate(j.styles[0].ccd)}{sum(pieces, (r) => r.SHIP) < j.orderQty && <b style={{ color: j.styles[0].daysLeft < 0 ? 'var(--nos-balance)' : 'var(--nos-mid)' }}> · {j.styles[0].daysLeft < 0 ? `${-j.styles[0].daysLeft} days passed` : `${j.styles[0].daysLeft} days left`}</b>}</span>}</div>
          <Card title="From yarn to shipment"><div className="mg-flow">
            <Step label="Yarn issued" done={j.yarn.issued} unit="kg" note={j.yarn.requisitions[0]?.reqNo} />
            <Step label="Knitted" done={sum(j.knitting, (r) => r.knitted)} need={sum(j.knitting, (r) => r.required)} unit="kg" />
            <Step label="Greige received" done={j.greige.received} need={j.greige.required} unit="kg" />
            <Step label="Dyed" done={sum(j.dyeing, (r) => r.dyed)} unit="kg" />
            <Step label="Dyeing delivered" done={sum(j.dyeing, (r) => r.delivered)} need={sum(j.dyeing, (r) => r.required)} unit="kg" />
            <Step label="Fabric in store" done={j.finished.received - j.finished.issued} unit="kg" note={`${kg(j.finished.issued)} kg to cutting`} />
            {PCS.filter(([p]) => !['PRINT_RECEIVE', 'EMB_RECEIVE'].includes(p) || sum(pieces, (r) => r[p]) > 0).map(([p, label]) => <Step key={p} label={label} done={sum(pieces, (r) => r[p])} need={j.orderQty} unit="pcs" />)}
          </div></Card>
          {j.styles.map((s: Row) => <React.Fragment key={s.id}>
            <Card title={`Style ${s.styleNo}${s.item ? ` · ${s.item}` : ''}`} action={<Link href="/order-workflow" style={{ fontSize: 13 }}>Order workflow</Link>}>
              <div className="mg-head" style={{ marginBottom: 10 }}><span>{kg(s.qty)} pcs</span>{s.printEmb && <span>{s.printEmb}</span>}{s.line && <span>Line {s.line.name} · {fmtDate(s.line.start)} to {fmtDate(s.line.finish)}{s.line.target ? ` · ${kg(s.line.target)} pcs a day` : ''}</span>}{s.taStatus && <span>T&A {s.taStatus === 'APPROVED' ? <Badge tone="done">Approved</Badge> : <Badge tone="mid">{s.taStatus.toLowerCase().replace(/_/g, ' ')}</Badge>}</span>}{s.trims && <span>Trims {s.trims.inHouse} of {s.trims.items} in-house{s.trims.status === 'REVIEW_REQUESTED' ? ', list sent back' : ''}</span>}</div>
              {s.steps.length > 0 && <div className="mg-flow" style={{ marginBottom: 10 }}>{s.steps.map((x: Row) => <div className="mg-step" key={x.step}><span>{STEP[x.step] || x.step}</span><div><Status map={STEP_STATUS} value={x.status} />{x.doneAt && <small> {fmtDate(x.doneAt)}</small>}</div></div>)}</div>}
              <div className="mg-two">
                <div className="mg-list">{DATES.filter(([d]) => s.taDates[d]).map(([d, label]) => <div key={d}><span>{label}</span><b>{fmtDate(s.taDates[d])}</b></div>)}</div>
                <div className="mg-list">{s.purchaseOrders.map((p: Row) => <div key={p.poNumber}><span>PO {p.poNumber}{p.destination ? ` · ${p.destination}` : ''}</span><b>{kg(p.qty)} pcs{p.ccd ? ` · ${fmtDate(p.ccd)}` : ''}</b></div>)}{s.labDips.map((l: Row) => <div key={l.color}><span>Lab dip · {l.color}</span><b>{String(l.status).toLowerCase().replace(/_/g, ' ')}</b></div>)}{s.subcontracts.map((w: Row, i: number) => <div key={i}><span>Sub-contract · {w.workOrderNo}</span><b>{w.subcontractor || w.vendor || ''}</b></div>)}</div>
              </div>
            </Card>
            {s.production.length > 0 && <Card title="Production by colour (pcs)"><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Colour</th><th>Order</th>{PCS.map(([p, l]) => <th key={p}>{l}</th>)}<th>Reject</th><th>Sewing WIP</th><th>Packed stock</th></tr></thead><tbody>{s.production.map((r: Row) => <tr key={r.color}><td className="l">{r.color}</td><td>{r.orderQty ? kg(r.orderQty) : ''}</td>{PCS.map(([p]) => <td key={p}>{r[p] ? kg(r[p]) : ''}</td>)}<td style={{ color: 'var(--nos-balance)' }}>{r.reject || ''}</td><td>{r.sewingWip || ''}</td><td>{r.packedStock || ''}</td></tr>)}</tbody></table></div></Card>}
          </React.Fragment>)}
          {j.dyeing.length > 0 && <Card title="Dyeing by colour (kg)" action={<Link href="/modules/dyeing/entry" style={{ fontSize: 13 }}>Dyeing</Link>}><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Colour</th><th className="l">Fabric</th><th className="l">Dyeing at</th><th>Required</th><th>Dyed</th><th>Delivered</th><th>Balance</th><th>T&A end</th><th>Lab dip</th><th>Lab test</th><th>Inspection</th></tr></thead><tbody>{j.dyeing.map((r: Row) => <tr key={r.id}><td className="l">{r.color}</td><td className="l">{r.fabric}</td><td className="l">{r.factory}</td><td>{kg(r.required)}</td><td>{kg(r.dyed)}</td><td style={{ color: 'var(--nos-done)' }}>{kg(r.delivered)}</td><td style={{ color: r.required - r.delivered > 1 ? 'var(--nos-balance)' : undefined }}>{kg(Math.max(0, r.required - r.delivered))}</td><td>{r.due ? fmtDate(r.due) : ''}</td><td><Status map={RESULT} value={r.labdip} /></td><td><Status map={RESULT} value={r.test} /></td><td><Status map={RESULT} value={r.inspection} /></td></tr>)}</tbody></table></div></Card>}
          {(j.quality.checks.length > 0 || j.tasks.length > 0) && <div className="mg-two">
            {j.quality.checks.length > 0 && <Card title={`Quality${j.quality.dhu !== null ? ` · DHU ${j.quality.dhu}%` : ''}${j.quality.oql !== null ? ` · OQL ${j.quality.oql}%` : ''}`}><div className="mg-list">{j.quality.checks.map((c: Row) => <div key={c.id}><span>{fmtDate(c.date)} · {CHECK[c.type]}</span><b>{kg(c.defective)} of {kg(c.checked)} defective {c.result && <Status map={RESULT} value={c.result} />}</b></div>)}</div></Card>}
            {j.tasks.length > 0 && <Card title="Pending work"><div className="mg-list">{j.tasks.map((t: Row) => <div key={t.id}><span>{t.title}</span><b>{t.createdAt && fmtDate(t.createdAt)}</b></div>)}</div></Card>}
          </div>}
        </>}
      </div>
    </Shell>
  );
}
