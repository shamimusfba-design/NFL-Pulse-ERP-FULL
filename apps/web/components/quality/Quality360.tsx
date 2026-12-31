'use client';
import { useScreenState } from '../../lib/screens';
import Link from 'next/link';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { showPct } from '../../lib/quality';
import { CenterRow, KIND_NAME, KINDS, Kind, mainDefects, rateName, rateOf, tally } from '../../lib/quality-reports';
import { Tabs } from '../fabric/kit';
import type { StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { BLUE, Chart, RED } from '../reports/charts';
import Shell from '../Shell';
import { Alert, Badge, Button, Card, DataGrid, EmptyState, GridColumn, KpiCard, SkeletonTable, useCross } from '../ui';
import { DefectTable, FabricResults, SectionTable, useJobQuality } from './JobQuality';
import './quality.css';

const text = (key: string, header: string, width: number, value: (r: CenterRow) => string): GridColumn<CenterRow> => ({ key, header, width, value });
const num = (key: 'checks' | 'checked' | 'defective' | 'total', header: string): GridColumn<CenterRow> => ({ key, header, width: 95, numeric: true, value: (r) => r[key], decimals: 1 });
const COLUMNS: GridColumn<CenterRow>[] = [
  text('kind', 'Section', 190, (r) => KIND_NAME[r.kind]), { ...text('date', 'Date', 90, (r) => fmtDate(r.date)) }, text('color', 'Colour', 130, (r) => r.color || ''), text('place', 'Line or table', 120, (r) => r.lineName || r.place || ''), num('checks', 'Checks'), num('checked', 'Checked'), num('defective', 'Defective'), num('total', 'Defects'),
  { key: 'rate', header: 'Rate', width: 130, numeric: false, value: (r) => `${rateName(r.kind).replace(' %', '')} ${showPct(rateOf(r.kind, [r]))}` },
  { key: 'result', header: 'Result', width: 100, value: (r) => (r.failed ? 'Fail' : r.held ? 'Hold' : r.passed ? 'Pass' : ''), render: (r) => (r.failed ? <Badge tone="balance">Fail</Badge> : r.held ? <Badge tone="mid">Hold</Badge> : r.passed ? <Badge tone="done">Pass</Badge> : null) }, text('main', 'Main defects', 300, (r) => mainDefects([r])),
];

/** One job, quality only: every section from knitting to the final inspection, with lab and fabric results. */
export default function Quality360() {
  const x = useCross<CenterRow>([], { day: { of: (r) => r.date, name: fmtDate }, defect: { of: (r) => [...tally([r]).keys()] }, colour: { of: (r) => r.color }, line: { of: (r) => r.lineName || r.place } });
  const [style, setStyle] = useState<StyleHit | null>(null), [looking, setLooking] = useState(true), [error, setError] = useState(''), [kind, setKind] = useScreenState<Kind | ''>('Quality360.kind', '');
  useEffect(() => {
    const job = new URLSearchParams(window.location.search).get('job'); if (!job) return setLooking(false);
    api(`/production/styles?q=${encodeURIComponent(job)}`).then((r: StyleHit[]) => { const hit = Array.isArray(r) ? r.find((h) => h.jobNo === job) : null; if (hit) setStyle(hit); else setError(`Job ${job} not found`); }).catch((e) => setError(e.message)).finally(() => setLooking(false));
  }, []);
  const choose = (s: StyleHit | null) => { setStyle(s); setKind(''); setError(''); window.history.replaceState(window.history.state, '', `${window.location.pathname}${s ? `?job=${encodeURIComponent(s.jobNo)}` : ''}`); };
  const { data, error: failed } = useJobQuality(style?.styleId || ''), kinds = useMemo(() => KINDS.filter((k) => data?.rows.some((r) => r.kind === k)), [data]);
  const rows = useMemo(() => (data?.rows || []).filter((r) => !kind || r.kind === kind).sort((a, b) => b.date.localeCompare(a.date)), [data, kind]);
  // Without a chosen section the charts show the sewing line: kg of fabric and pieces are never mixed.
  const shown: Kind[] = kind ? [kind] : kinds.includes('END_LINE') ? ['END_LINE'] : kinds.slice(-1), every = (data?.rows || []).filter((r) => shown.includes(r.kind)), one = shown[0];
  const group = (dim: string, key: (r: CenterRow) => string) => { const of = x.rows(every, dim); return [...new Set(of.map(key))].filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => ({ name: k, v: Math.round((rateOf(one, of.filter((r) => key(r) === k)) || 0) * 100) / 100 })); };
  return (
    <Shell title="Quality 360">
      <div className="fl-page">
        {!looking && !style && <div style={{ maxWidth: 560 }}><StylePicker value={null} onChange={choose} /></div>}
        {(error || failed) && <Alert tone="danger">{error || failed}</Alert>}
        {(looking || (style && !data && !failed)) && <SkeletonTable rows={8} />}
        {data && <>
          <div className="mg-head"><h2>{displayJobNo(data.jobNo)}</h2><span>{data.buyer}</span><span>{data.styleNo}</span><span>{fmtNum(data.orderQty)} pcs</span>{data.ccd && <span>CCD {fmtDate(data.ccd)}</span>}{data.merchandiser && <span>{data.merchandiser}</span>}<Link href={`/jobs/${encodeURIComponent(data.jobNo)}`}>Job 360</Link><Button size="sm" onClick={() => choose(null)}>Change job</Button></div>
          {!data.rows.length && !data.fabric.length && <EmptyState title="No quality check is entered for this job yet" />}
          {kinds.length > 0 && <>
            <div className="rc-kpis">{kinds.map((k) => { const l = data.rows.filter((r) => r.kind === k), bad = l.reduce((a, r) => a + r.failed, 0), v = rateOf(k, l); return <KpiCard key={k} label={KIND_NAME[k]} value={v === null ? '—' : fmtNum(v, 1)} unit={rateName(k)} tone={bad ? 'balance' : 'ink'} sub={bad ? `${bad} failed` : `${fmtNum(l.reduce((a, r) => a + r.checked, 0))} ${k === 'KNIT' || k === 'FABRIC' ? 'kg' : 'pcs'} checked`} onClick={() => setKind(kind === k ? '' : k)} />; })}</div>
            <Card title="Quality by section"><SectionTable rows={data.rows} /></Card>
            {data.rows.some((r) => r.kind !== 'KNIT' && r.total > 0) && <Card title="Defects by stage"><DefectTable rows={data.rows} /></Card>}
          </>}
          {data.fabric.length > 0 && <Card title="Lab test and fabric inspection by colour"><FabricResults rows={data.fabric} /></Card>}
          {kinds.length > 0 && <>
            <Tabs<Kind | ''> value={kind} onChange={setKind} items={[['', 'All sections'], ...kinds.map((k): [Kind, string] => [k, KIND_NAME[k]])]} />
            <div className="rc-charts">
              <Chart title={`${KIND_NAME[one]}: ${rateName(one)} by day`} line {...x.chart('day')} data={group('day', (r) => r.date).map((d) => ({ ...d, id: d.name, name: fmtDay(d.name) }))} series={[['v', rateName(one), RED]]} />
              <Chart title={`${KIND_NAME[one]}: defects found most`} {...x.chart('defect')} data={[...tally(x.rows(every, 'defect'))].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([name, v]) => ({ name, v }))} series={[['v', 'Defects', RED]]} />
              {group('colour', (r) => r.color || '').length > 1 && <Chart title={`${KIND_NAME[one]}: ${rateName(one)} by colour`} {...x.chart('colour')} data={group('colour', (r) => r.color || '')} series={[['v', rateName(one), BLUE]]} />}
              {group('line', (r) => r.lineName || r.place || '').length > 1 && <Chart title={`${KIND_NAME[one]}: ${rateName(one)} by line`} {...x.chart('line')} data={group('line', (r) => r.lineName || r.place || '')} series={[['v', rateName(one), BLUE]]} />}
            </div>
            <DataGrid<CenterRow> storageKey="quality-360" exportName={`quality-${data.jobNo}`} columns={COLUMNS} {...x.table(rows)} rowKey={(r) => [r.kind, r.date, r.color, r.lineId, r.place].join('|')} frozenColumns={1} emptyText="No checks" />
          </>}
        </>}
      </div>
    </Shell>
  );
}
