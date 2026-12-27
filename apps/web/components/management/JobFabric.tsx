'use client';
import Link from 'next/link';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { testName, testRows } from '../../lib/lab-tests';
import { Kpis } from '../fabric/kit';
import { Card, EmptyState } from '../ui';
import { FabricDays, History } from './JobHistory';
import { add, Col, day, JobFiles, num, Papers, Result, Row, Table } from './JobTable';

const left = (need: string, done: string): Col => ['Balance', (r) => (r[need] - r[done] > 1 ? <span className="t-late">{num(r[need] - r[done])}</span> : '')];
/** Knitting and dyeing of the job: machines, batches, lots and what had to be processed again. */
export function FabricStatus({ job: j, past: h }: { job: Row; past: History }) {
  const { batches, cutLots } = h.fabric, dyed = batches.filter((b) => b.dyed), next = batches.filter((b) => !b.dyed), machines = (l: (string | undefined)[]) => new Set(l.filter(Boolean)).size, checks = add(batches, 'checks'), knit = j.knitting.map((r: Row) => ({ ...r, ...h.fabric.knitting.find((k) => k.id === r.id) }));
  if (!j.knitting.length && !j.dyeing.length && !h.fabric.days.length) return <EmptyState title="No knitting and dyeing is entered for this job yet" />;
  return <>
    <Kpis items={[{ label: 'Knitted', value: add(j.knitting, 'knitted'), unit: `of ${fmtNum(Math.round(add(j.knitting, 'required')))} kg`, tone: 'blue' }, { label: 'Knitting machines', value: machines(knit.flatMap((k: Row) => k.machines || [])) || 'Not entered', tone: 'blue' }, { label: 'Dyed', value: add(j.dyeing, 'dyed'), unit: `of ${fmtNum(Math.round(add(j.dyeing, 'required')))} kg`, tone: 'blue' }, { label: 'Dyeing batches', value: dyed.length, unit: next.length ? `${next.length} more planned` : undefined, tone: 'blue' }, { label: 'Dyeing machines', value: machines(batches.map((b) => b.machine)) || 'Not entered', tone: 'blue' }, { label: 'Reprocess', value: checks ? add(batches, 'reprocess') : 'No shade check', unit: checks ? `of ${checks} shade checks` : undefined, tone: add(batches, 'reprocess') ? 'red' : 'green' }, { label: 'Cutting lots', value: cutLots || 'Not entered', tone: 'blue' }]} />
    {knit.length > 0 && <Card title="Knitting (kg)" action={<Link href="/modules/knitting" style={{ fontSize: 13 }}>Knitting</Link>}><Table rows={knit} cols={[['Colour', (r) => r.color], ['Fabric', (r) => r.fabric], ['Knitting at', (r) => r.at], ['Machine no.', (r) => (r.machines || []).join(', ')], ['Days', (r) => r.days || ''], ['Required', (r) => num(r.required), num(add(knit, 'required'))], ['Knitted', (r) => num(r.knitted), num(add(knit, 'knitted'))], left('required', 'knitted'), ['Rejected', (r) => num(r.rejected), num(add(knit, 'rejected'))]]} /></Card>}
    {j.dyeing.length > 0 && <Card title="Dyeing (kg)" action={<Link href="/modules/dyeing/entry" style={{ fontSize: 13 }}>Dyeing</Link>}><Table rows={j.dyeing} cols={[['Colour', (r) => r.color], ['Fabric', (r) => r.fabric], ['Dyeing at', (r) => r.factory], ['Required', (r) => num(r.required), num(add(j.dyeing, 'required'))], ['Dyed', (r) => num(r.dyed), num(add(j.dyeing, 'dyed'))], ['Delivered', (r) => num(r.delivered), num(add(j.dyeing, 'delivered'))], left('required', 'delivered'), ['T&A end', (r) => day(r.due)], ['Lab dip', (r) => r.labdip && <Result value={r.labdip} />], ['Lab test', (r) => r.test && <Result value={r.test} />], ['Inspection', (r) => r.inspection && <Result value={r.inspection} />]]} /></Card>}
    {batches.length > 0 && <Card title="Dyeing batches"><Table rows={batches} cols={[['Batch', (r) => r.batch || 'No batch no.'], ['Colour', (r) => r.colour], ['Fabric', (r) => r.fabric], ['Dyeing at', (r) => r.factory], ['Machine no.', (r) => r.machine], ['Kg', (r) => num(r.kg), num(add(batches, 'kg'))], ['State', (r) => (r.dyed ? 'Dyed' : 'Planned')], ['Date', (r) => day(r.date)], ['Shade checks', (r) => r.checks || ''], ['Reprocess', (r) => (r.reprocess ? <span className="t-late">{r.reprocess}</span> : r.checks ? 0 : ''), num(add(batches, 'reprocess'))], ['Reason', (r) => r.reasons]]} /></Card>}
    <FabricDays rows={h.fabric.days} />
  </>;
}

/** Lab dips and every test that applies to the job, with what was required and what came out. */
export function JobLab({ job: j, past: h, papers }: { job: Row; past: History; papers: Papers[] }) {
  const c = h.fabric.colours, known = new Set(c.filter((x) => x.labdip).map((x) => x.colour)), dips: Row[] = [...c.filter((x) => x.labdip).map((x) => ({ colour: x.colour, ...x.labdip })), ...[...new Set<string>(j.dyeing.map((d: Row) => d.color))].filter((x) => x && !known.has(x)).map((colour) => ({ colour, status: j.dyeing.find((d: Row) => d.color === colour)?.labdip || 'Pending' }))], tests = testRows(c), all = tests.flatMap((g) => g.rows), failed = all.filter((r) => r.result === 'Fail').length, count = (s: string) => dips.filter((d) => d.status === s).length;
  const notes = c.filter((x) => x.test?.note);
  return <>
    <Kpis items={[{ label: 'Colours with approved shade', value: `${count('Approved')} of ${dips.length}`, tone: dips.length && count('Approved') === dips.length ? 'green' : 'amber' }, { label: 'Tests done', value: all.length, tone: 'blue' }, { label: 'Passed', value: all.length - failed, tone: 'green' }, { label: 'Failed', value: failed, tone: failed ? 'red' : 'green' }]} />
    <Card title="Dyeing lab, shade approval" action={<Link href="/modules/dyeing" style={{ fontSize: 13 }}>Dyeing</Link>}>{dips.length ? <Table rows={dips} cols={[['Colour', (r) => r.colour], ['Pantone', (r) => r.pantone], ['Lab dip no.', (r) => r.no], ['Approved shade', (r) => r.shade], ['Round', (r) => r.round], ['Submitted on', (r) => day(r.sent || (r.status === 'Submitted' ? r.date : ''))], ['Approved on', (r) => day(r.approved)], ['Status', (r) => <Result value={r.status} />], ['Findings', (r) => r.note]]} /> : <EmptyState title="No colour of this job is with the dyeing lab yet" />}</Card>
    {!all.length && <Card title="Testing lab"><EmptyState title="No lab test is entered for this job yet" /></Card>}
    {tests.map((g) => <Card key={g.group} title={`${g.group} tests`}><Table rows={g.rows} cols={[['Test', (r) => testName(r.test)], ['Colour', (r) => r.colour || 'All colours'], ['Batch', (r) => r.batch], ['Requirement', (r) => r.need], ['Result', (r) => r.got], ['Pass / fail', (r) => <Result value={r.result} />], ['Date', (r) => day(r.date)]]} /></Card>)}
    {notes.length > 0 && <Card title="Findings of the lab"><Table rows={notes} cols={[['Colour', (r) => r.color || 'All colours'], ['Findings', (r) => r.test.note]]} /></Card>}
    {papers.map((p) => <JobFiles key={p.styleId} papers={p} title="Test and lab dip reports" kinds={['TEST_REPORT', 'LAB_DIP_REPORT']} />)}
  </>;
}
