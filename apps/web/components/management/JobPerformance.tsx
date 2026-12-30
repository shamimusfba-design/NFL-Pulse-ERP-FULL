'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { cutUse, Money, sewingFacts } from '../../lib/job-sewing';
import { Kpis, LoadError, useLists } from '../fabric/kit';
import { MinuteRate } from '../ie/MinuteRate';
import { Card, EmptyState } from '../ui';
import type { History, StylePast } from './JobHistory';
import { add, Col, num, Row, Table } from './JobTable';

const pct = (v: number) => `${fmtNum(v, 1)}%`, usd = (v: number) => `${v < 0 ? '-' : ''}$${fmtNum(Math.abs(v))}`, signed = (v: number, unit = '') => `${v > 0 ? '+' : ''}${fmtNum(v)}${unit}`;

/** Every colour from cutting to shipment. Print and embroidery stand here only for a job that has them. */
export function ProductionSummary({ style: s, title }: { style: Row; title: string }) {
  const rows: Row[] = s.production, sum = (f: (r: Row) => number) => num(rows.reduce((a, r) => a + f(r), 0)), rej = (p: string) => (r: Row) => Number(r.rejects?.[p]) || 0, waiting = (r: Row) => r.inCutting + r.atPrint + r.atEmb, extra = (r: Row) => (r.orderQty && r.CUT > r.orderQty ? r.CUT - r.orderQty : 0);
  const order = add(rows, 'orderQty'), more = rows.reduce((a, r) => a + extra(r), 0), col = (h: string, f: (r: Row) => number): Col => [h, (r) => num(f(r)), sum(f)], red = (h: string, f: (r: Row) => number): Col => [h, (r) => (f(r) ? <span className="t-late">{num(f(r))}</span> : ''), sum(f)];
  if (!rows.some((r) => r.CUT || r.INPUT || r.SEW || r.SHIP)) return <EmptyState title="No production is entered for this job yet" />;
  return <Card title={title}><Table total rows={rows} cols={[
    ['Colour', (r) => r.color], col('Order', (r) => r.orderQty), col('Cut', (r) => r.CUT), ['Extra cut', (r) => (extra(r) ? `${num(extra(r))} (${pct((extra(r) / r.orderQty) * 100)})` : ''), more ? `${num(more)} (${pct((more / order) * 100)})` : ''], red('Cutting reject', rej('CUT')),
    col('Print sent', (r) => r.PRINT_SEND), col('Print received', (r) => r.PRINT_RECEIVE), red('Print reject', rej('PRINT_RECEIVE')), col('Emb sent', (r) => r.EMB_SEND), col('Emb received', (r) => r.EMB_RECEIVE), red('Emb reject', rej('EMB_RECEIVE')),
    col('Input', (r) => r.INPUT), col('Input balance', waiting), col('Sewn', (r) => r.SEW), red('Sewing reject', rej('SEW')), col('Sewing WIP', (r) => r.sewingWip), col('Packing WIP', (r) => r.packingWip), red('Packing reject', (r) => rej('FINISH')(r) + rej('PACK')(r)), col('Packed', (r) => r.PACK), col('Shipped', (r) => r.SHIP),
  ]} /></Card>;
}

/** Fabric of the cut pieces against the consumption of the file. */
export function CuttingFabric({ past: s, title }: { past: StylePast; title: string }) {
  const rows = s.use, all = { used: add(rows, 'used'), pcs: add(rows, 'pcs') }, u = cutUse(all, s.fileKgDz), received = add(rows, 'received'), issued = add(rows, 'issued'), returned = add(rows, 'returned'), need = s.fileKgDz && s.toCut ? (s.fileKgDz * s.toCut) / 12 : null, over = need && s.bookedKg ? s.bookedKg - need : null;
  const word = (d: number) => (d > 0 ? 'More than the file' : 'Less than the file'), diff = (r: (typeof rows)[number]) => cutUse(r, s.fileKgDz).diff;
  if (!s.fileKgDz && !s.bookedKg && !rows.some((r) => r.received || r.issued || r.used)) return <Card title={title}><EmptyState title="No consumption and no fabric entered yet" /></Card>;
  return <Card title={title}>
    <Kpis items={[
      { label: 'Consumption in file', value: s.fileKgDz ? fmtNum(s.fileKgDz, 2) : 'Not entered', unit: s.fileKgDz ? 'kg/dz' : undefined, tone: 'blue' }, { label: 'Actual consumption', value: u.kgDz ? fmtNum(u.kgDz, 2) : 'Not entered', unit: u.kgDz ? 'kg/dz' : undefined, tone: !u.diff ? 'blue' : u.diff > 0 ? 'red' : 'green' },
      { label: 'Received from dyeing', value: received, unit: 'kg', tone: 'blue' }, { label: 'Used in cutting', value: all.used, unit: 'kg', tone: 'blue' }, ...(u.diff !== null ? [{ label: word(u.diff), value: Math.abs(u.diff), unit: `kg, ${pct((Math.abs(u.diff) / u.need!) * 100)}`, tone: u.diff > 0 ? 'red' as const : 'green' as const }] : []), { label: 'Returned to store', value: returned, unit: 'kg', tone: 'blue' }, { label: 'Left in store', value: Math.max(0, received - issued + returned), unit: 'kg', tone: 'blue' },
      ...(s.bookedKg ? [{ label: 'Ordered', value: s.bookedKg, unit: 'kg', tone: 'blue' as const }] : []), ...(over !== null ? [{ label: over >= 0 ? 'Excess ordered' : 'Short ordered', value: Math.abs(over), unit: `kg, ${pct((Math.abs(over) / need!) * 100)}`, tone: over >= 0 ? 'amber' as const : 'red' as const }] : []),
    ]} />
    {rows.length > 0 && <Table rows={rows} cols={[['Colour', (r) => r.colour || 'All colours'], ['Received (kg)', (r) => num(r.received), num(received)], ['Issued to cutting (kg)', (r) => num(r.issued), num(issued)], ['Used in cutting (kg)', (r) => num(r.used), num(all.used)], ['Returned (kg)', (r) => num(r.returned), num(returned)], ['Cut (pcs)', (r) => num(r.cut), num(add(rows, 'cut'))], ['Cut with fabric entered (pcs)', (r) => (r.pcs === r.cut ? '' : num(r.pcs)), num(all.pcs)], ['Need by file (kg)', (r) => num(cutUse(r, s.fileKgDz).need), num(u.need)], ['Actual kg/dz', (r) => { const v = cutUse(r, s.fileKgDz).kgDz; return v ? fmtNum(v, 2) : ''; }, u.kgDz ? fmtNum(u.kgDz, 2) : ''], ['More or less (kg)', (r) => { const d = diff(r); return d === null ? '' : <span className={d > 0 ? 't-late' : 't-done'}>{signed(d)}</span>; }, u.diff === null ? '' : signed(u.diff)]]} />}
  </Card>;
}

/** What sewing the job took, against the bulletin and, for a login that may see it, against the CM. */
export function SewingCards({ past: s, sewing, title }: { past: StylePast; sewing: History['sewing']; title: string }) {
  const { data, error, load } = useLists({ m: `/ie-cm/of/${s.id}` }), money: Money | undefined = data.m, f = sewingFacts(sewing.days.filter((d) => d.styleId === s.id), money), b = s.bulletin, part = f.known < f.sewn ? `of ${fmtNum(f.known)} pcs with manpower` : undefined;
  const machines = b?.machineQty || add(b?.machines || [], 'qty') || null;
  return <Card title={title} action={money?.money ? <MinuteRate rate={money.rate} can={!!money.can} onDone={load} /> : undefined}>
    <LoadError error={error} retry={load} />
    <Kpis items={[
      { label: 'Total hours to sew', value: f.hours ? fmtNum(f.hours, 1) : 'Not entered', unit: f.hours ? `line hours, ${f.days} days` : undefined, tone: 'blue' }, { label: 'Average output a day', value: f.perDay ?? 'Not entered', unit: f.perDay ? 'pcs' : undefined, tone: 'blue' },
      { label: 'Average efficiency', value: f.efficiency !== null ? pct(f.efficiency) : 'Not entered', unit: b?.efficiency ? `planned ${pct(b.efficiency)}` : undefined, tone: f.efficiency === null || !f.breakEven ? 'blue' : f.efficiency >= f.breakEven ? 'green' : 'red' }, { label: 'Average output an hour', value: f.perHour ?? 'Not entered', unit: f.perHour ? 'pcs a line' : undefined, tone: f.perHour === null || !f.breakEvenHour ? 'blue' : f.perHour >= f.breakEvenHour ? 'green' : 'red' },
      ...(money?.money ? [
        { label: 'Break-even efficiency', value: f.breakEven ? pct(f.breakEven) : 'Pending', tone: 'amber' as const }, { label: 'Break-even output an hour', value: f.breakEvenHour ? Math.ceil(f.breakEvenHour) : 'Pending', unit: f.breakEvenHour ? 'pcs a line' : undefined, tone: 'amber' as const },
        { label: 'Total cost to sew', value: f.cost !== null ? usd(f.cost) : money.rate ? 'Pending' : 'Cost per minute pending', unit: f.costPerDozen ? `$${fmtNum(f.costPerDozen, 2)}/dz` : part, tone: 'blue' as const }, { label: 'CM taken', value: f.earnedCm !== null ? usd(f.earnedCm) : money.cm ? `$${fmtNum(money.cm, 2)}/dz` : 'Not entered', unit: money.cm ? `${f.earnedCm !== null ? `$${fmtNum(money.cm, 2)}/dz, ` : ''}${money.from === 'CHART' ? 'by CM chart' : 'cost sheet'}` : undefined, tone: 'blue' as const },
        ...(f.gain !== null ? [{ label: f.gain >= 0 ? 'CM above the cost' : 'Cost above the CM', value: usd(Math.abs(f.gain)), unit: part, tone: f.gain >= 0 ? 'green' as const : 'red' as const }] : []),
      ] : []),
      { label: 'Machines', value: machines ?? 'Not entered', unit: b ? 'bulletin' : undefined, tone: 'blue' }, { label: 'Manpower', value: f.people ?? b?.manpower ?? 'Not entered', unit: f.people ? `average${b?.manpower ? `, bulletin ${fmtNum(b.manpower)}` : ''}` : b?.manpower ? 'bulletin' : undefined, tone: 'blue' },
    ]} />
    {!!b?.machines.length && <p className="mg-note">{b.machines.map((m) => `${m.machineType} ${m.qty}`).join(' · ')}</p>}
  </Card>;
}
