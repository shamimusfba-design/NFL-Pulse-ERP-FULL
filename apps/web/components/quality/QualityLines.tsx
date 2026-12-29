'use client';
import React, { useMemo } from 'react';
import { toggle } from '../../lib/cross-filter';
import { displayJobNo } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { byLine, Check, dhuTone, filterQuality, FollowUp, isLine, kpis, Limits, oqlTone, QualityFilter, showPct, topDefects } from '../../lib/quality';
import { statusQuick } from '../../lib/quick';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { useFxScope } from '../fx';
import { BarItem, BarKey, Card, Columns, DataGrid, GridColumn, LineMap, useCross } from '../ui';
import '../merch/merch.css';

type Line = ReturnType<typeof byLine>[number];
const STATE: StatusMap = { due: ['Over the limit', 'red'], mid: ['Near the limit', 'amber'], done: ['In control', 'green'], '': ['No check', null] }, TONE = { due: 'red', mid: 'amber', done: 'green', '': 'blue' } as const, INK = { due: 'balance', mid: 'mid', done: 'done', '': 'ink' } as const;
/** Every sewing line with its DHU, the hours and the main defect. */
export default function QualityLines({ all, follow, limits, filter, setFilter, onLine }: { /** without the filter: a chart is added up without its own choice */ all: Check[]; follow: FollowUp[]; limits: Limits; filter: QualityFilter; setFilter: (f: QualityFilter) => void; onLine: (id: string) => void }) {
  const fx = useFxScope(), rows = useMemo(() => filterQuality(all, filter), [all, filter]), worst = (a: Line, b: Line) => (b.dhu ?? -1) - (a.dhu ?? -1), lines = useMemo(() => byLine(rows).sort(worst), [rows]), of = (l: Line) => dhuTone(l.dhu, limits.dhu);
  // a defect finds the lines that had it; their DHU stays the one of all their checks
  const had = useMemo(() => { const m = new Map<string, Set<string>>(); for (const r of all) if (isLine(r) && r.lineId) { const s = m.get(r.lineId) || new Set(); r.defects.forEach((d) => s.add(d.name)); m.set(r.lineId, s); } return m; }, [all]);
  const x = useCross<Line>(statusQuick<Line>(STATE, of, ['due', 'mid', 'done']), { defect: { of: (l) => [...(had.get(l.lineId) || [])] } }), left = (skip = '') => { const l = x.rows(lines, skip), keys = l === lines ? null : new Set(l.map((r) => r.lineId)); return keys ? rows.filter((r) => !isLine(r) || keys.has(r.lineId || '')) : rows; };
  const seen = x.rows(lines, 'cards'), k = kpis(left('cards'), limits), ofLine = useMemo(() => byLine(filterQuality(all, filter, 'line')).sort(worst), [all, filter]);
  const bars = [...x.rows(ofLine)].sort((a, b) => a.line.localeCompare(b.line, undefined, { numeric: true })).map((l): BarItem => ({ id: l.lineId, name: l.line, parts: [[l.dhu || 0, TONE[dhuTone(l.dhu, limits.dhu)]]], value: showPct(l.dhu), sub: l.top }));
  const defects = (() => { const top = topDefects(left('defect').filter(isLine)), total = top.reduce((n, d) => n + d.qty, 0); return top.slice(0, 7).map((d): BarItem => ({ id: d.name, name: d.name, parts: [[d.qty, 'red']], value: fmtNum(d.qty), sub: showPct((d.qty / total) * 100) })); })();
  const open = follow.filter((f) => f.state !== 'DONE'), late = open.filter((f) => f.state === 'LATE').length;
  const columns: GridColumn<Line>[] = [
    { key: 'line', header: 'Line', width: 85, value: (l) => l.line }, { key: 'floor', header: 'Floor', width: 130, value: (l) => l.floor }, { key: 'state', header: 'Status', width: 130, value: (l) => statusText(STATE, of(l)), render: (l) => <Status map={STATE} value={of(l)} /> }, { key: 'dhu', header: 'DHU', width: 85, value: (l) => showPct(l.dhu), order: (l) => l.dhu ?? -1, render: (l) => <b style={{ color: `var(--nos-${INK[of(l)]})` }}>{showPct(l.dhu)}</b> },
    { key: 'checked', header: 'Checked', width: 100, numeric: true, total: true, value: (l) => l.checked }, { key: 'defective', header: 'Defective', width: 105, numeric: true, total: true, value: (l) => l.defective }, { key: 'top', header: 'Main defect', width: 160, value: (l) => l.top },
    { key: 'hours', header: 'By hour', width: 230, value: (l) => [...l.hours].map(([h, v]) => `${h}: ${v}%`).join(' '), render: (l) => <span className="qc-hours qc-row-hours">{[...l.hours].sort((a, b) => a[0] - b[0]).map(([h, v]) => <i key={h} className={`is-${dhuTone(v, limits.dhu)}`} title={`Hour ${h}: ${showPct(v)}`}>{h}</i>)}</span> },
    { key: 'buyer', header: 'Buyer', width: 120, value: (l) => [...new Set(l.jobs.map((j) => j.buyer))].join(', ') }, { key: 'jobs', header: 'Job', width: 220, value: (l) => l.jobs.map((j) => displayJobNo(j.jobNo)).join(', ') },
  ];
  return <>
    <Kpis {...x.cards} items={[
      { label: `DHU, limit ${limits.dhu}%`, value: showPct(k.dhu), unit: `${fmtNum(k.checked)} pcs checked`, tone: TONE[dhuTone(k.dhu, limits.dhu)] }, { label: 'Lines over the limit', value: k.linesOver, unit: `of ${seen.length}`, tone: 'red', pick: 'due' },
      { label: 'Final audits failed', value: k.audits - k.passed, unit: `of ${k.audits} · OQL ${showPct(k.oql)}`, tone: k.audits > k.passed ? 'red' : TONE[oqlTone(k.oql, limits.oql)] }, { label: 'Follow-up open', value: open.length, unit: late ? `${late} late` : undefined, tone: 'amber' },
    ]} />
    <div className="sh-band" {...fx}>
      <Card title="DHU by line" className="is-wide" action={<BarKey items={[['red', 'Over the limit'], ['amber', 'Near'], ['green', 'In control']]} />}><LineMap items={bars} picked={filter.line} empty="No line check in this period" onPick={(id) => setFilter(toggle(filter, 'line', id))} /></Card>
      <Card title="Top defects, pcs"><Columns items={defects} {...x.chart('defect')} empty="No defect in this period" /></Card>
    </div>
    <DataGrid storageKey="quality-lines" exportName="quality-by-line" {...x.table(lines)} columns={columns} rowKey={(l) => l.lineId} frozenColumns={2} emptyText="No line check in this period" onRowClick={(l) => onLine(l.lineId)} />
  </>;
}
