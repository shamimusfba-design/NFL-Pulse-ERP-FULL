'use client';
import React, { useCallback, useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, isFine, NO_SAMPLE_FILTER, SampleData, SampleFilter, statusTone } from '../../lib/sample-list';
import { Cloth, ColourLine, colourLines, cutLeft, tnaOf } from '../../lib/sample-qty';
import { byUrgency, RANK, rankOf } from '../../lib/sample-work';
import { LoadError, post, Status } from '../fabric/kit';
import { useFxScope } from '../fx';
import Shell from '../Shell';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { SampleOpen } from './SampleOpen';
import { Left, Rank } from './marks';
import { MATERIAL_MAP, SampleFilters, sampleName } from './SampleTracking';
import { useSamples } from './SampleWork';
import '../merch/merch.css';
import './sample.css';

/** Every colour of every sample in the works on one line, from the fabric to the courier. */
export default function SampleFollow() { return <Shell title="Sample Follow-up"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { d, ready, error, load } = useSamples();
  return !ready || !d ? error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} /> : <><LoadError error={error} retry={load} /><List d={d} load={load} /></>;
}
type Line = ColourLine & { late: boolean; due: string | null };
function List({ d, load }: { d: SampleData; load: () => void }) {
  const { today } = d, { show } = useToast(), fx = useFxScope(), [filter, setFilter] = useState<SampleFilter>(NO_SAMPLE_FILTER), [open, setOpen] = useState<string | null>(null), can = d.can.room || d.can.plan;
  const lines = useCallback((without: (keyof SampleFilter)[]) => colourLines(cutSamples(d.room!, filter, today, ['now', ...without]), d.tasks).map((l): Line => ({ ...l, late: l.row.delayed, due: l.row.due })).sort(byUrgency), [d.room, d.tasks, filter, today]), list = useMemo(() => lines([]), [lines]);
  const way = useMemo(() => { const all = lines(['status']); return d.status.map((s) => { const l = all.filter((x) => x.row.status === s); return { s, n: l.length, late: l.filter((x) => x.late).length }; }).filter((x) => x.n); }, [lines, d.status]);
  const columns = useMemo((): GridColumn<Line>[] => {
    const at = (key: string, band: string, header: string, day: (l: Line) => string | null | undefined): GridColumn<Line> => ({ key, band, header, width: 98, value: (l) => fmtDate(day(l)), order: (l) => day(l) || '' }), cell = (l: Line, k: string) => l.row.cells[d.tasks.findIndex((t) => t.key === k)];
    const step = (key: string, band: string, header: string, day: (l: Line) => string | null | undefined, task: string): GridColumn<Line> => { const word = (l: Line) => { const [s] = cell(l, task) || []; return day(l) ? fmtDate(day(l)) : s === 'na' ? 'Not needed' : s === 'done' ? 'Done' : ''; }; return { key, band, header, width: 92, value: word, order: (l) => day(l) || word(l) }; };
    const kg = (k: keyof Cloth, band: string, header: string): GridColumn<Line> => ({ key: k, band, header, width: 82, numeric: true, total: true, value: (l) => (l.cloth?.[k] as number) || null }), left = (k: 'knitLeft' | 'deliverLeft', band: string): GridColumn<Line> => { const v = (l: Line) => (l.cloth?.orderKg ? l.cloth[k] : null); return { key: k, band, header: 'Balance', width: 82, numeric: true, total: true, value: v, render: (l) => <Left left={v(l)} late={l.late} /> }; };
    return [
      { key: 'buyer', header: 'Buyer', width: 104, value: (l) => l.row.buyer }, { key: 'styleNo', header: 'Style', width: 160, value: (l) => l.row.styleNo }, { key: 'color', header: 'Colour', width: 140, value: (l) => l.color }, { key: 'kind', header: 'Sample type', width: 104, value: (l) => sampleName(l.row) },
      { key: 'rank', header: 'Priority', width: 88, value: (l) => RANK[rankOf(l.row, l.late)], order: (l) => rankOf(l.row, l.late), render: (l) => <Rank rank={rankOf(l.row, l.late)} /> }, { key: 'qty', header: 'Pcs', width: 64, numeric: true, total: true, value: (l) => l.qty },
      { key: 'due', header: 'Delivery', width: 92, value: (l) => fmtDate(l.due), order: (l) => l.due || '9', render: (l) => <span className={l.late ? 'mj-bad' : undefined}>{fmtDate(l.due)}</span> }, { key: 'status', header: 'Present status', width: 140, value: (l) => l.row.status, render: (l) => <Badge tone={statusTone(l.row)}>{l.row.status}</Badge> },
      { key: 'fabric', header: 'Fabric type', width: 140, value: (l) => l.cloth?.fabrics || [...new Set((l.row.fabric || []).map((f) => f[1]).filter(Boolean))].join(', ') },
      at('knitStart', 'Knitting T&A', 'Start', (l) => tnaOf(l, 'knit').start), at('knitEnd', 'Knitting T&A', 'End', (l) => tnaOf(l, 'knit').end), at('dyeStart', 'Dyeing T&A', 'Start', (l) => tnaOf(l, 'dye').start), at('dyeEnd', 'Dyeing T&A', 'End', (l) => tnaOf(l, 'dye').end),
      kg('orderKg', 'Fabric, kg', 'Required'), kg('knitKg', 'Knitting, kg', 'Knitted'), left('knitLeft', 'Knitting, kg'), kg('dyed', 'Dyeing, kg', 'Dyed'), kg('deliveredKg', 'Dyeing, kg', 'Delivered'), left('deliverLeft', 'Dyeing, kg'),
      { key: 'trims', header: 'Trims', width: 118, value: (l) => MATERIAL_MAP.trims[l.row.trims || '']?.[0] || (l.row.track.trims ? 'In house' : 'No update'), render: (l) => (l.row.trims ? <Status map={MATERIAL_MAP.trims} value={l.row.trims} /> : l.row.track.trims ? <Badge tone="done">In house</Badge> : <span className="ot-plan">No update</span>) },
      { key: 'cut', band: 'Cutting, pcs', header: 'Cut', width: 82, numeric: true, total: true, value: (l) => l.cut || null }, { key: 'cutLeft', band: 'Cutting, pcs', header: 'Balance', width: 82, numeric: true, total: true, value: cutLeft, render: (l) => <Left left={cutLeft(l)} late={l.late} /> }, step('printOut', 'Print', 'Sent', (l) => l.row.track.printOut, 'print'), at('printIn', 'Print', 'Received', (l) => l.row.track.printIn), step('embOut', 'Embroidery', 'Sent', (l) => l.row.track.embOut, 'emb'), at('embIn', 'Embroidery', 'Received', (l) => l.row.track.embIn),
      step('sewStart', 'Sewing', 'Started', (l) => l.row.track.sewStart, ''), step('sewn', 'Sewing', 'Completed', () => null, 'sew'), step('finish', 'Delivery', 'Finished', (l) => l.row.track.finish, 'finish'), at('handover', 'Delivery', 'Given to merch.', (l) => l.row.track.handover),
      { key: 'note', header: 'Remarks', width: 220, value: (l) => l.row.note || '' }, { key: 'cloth', header: 'Remarks of knitting and dyeing', width: 220, value: (l) => l.cloth?.remarks || '' }, { key: 'merchandiser', header: 'Merchandiser', width: 118, value: (l) => l.row.merchandiser || '' }, { key: 'brand', header: 'Sub-brand', width: 130, value: (l) => l.row.brand, hiddenByDefault: true }, { key: 'delayReason', header: 'Delay reason', width: 130, value: (l) => l.row.delayReason || '', hiddenByDefault: true },
    ];
  }, [d.tasks]);
  const quick: Quick<Line>[] = [{ key: 'special', label: 'Special', tone: 'red', test: (l) => l.priority }, { key: 'late', label: 'Delayed', tone: 'red', test: (l) => l.late }, { key: 'hold', label: 'On hold', tone: 'red', test: (l) => /\bhold\b/i.test(`${l.cloth?.remarks || ''} ${l.row.note || ''}`) }, { key: 'pp', label: 'PP', tone: 'blue', test: (l) => l.row.group === 'PP' }, { key: 'sms', label: 'SMS', tone: null, test: (l) => l.row.group === 'SMS' }, { key: 'trims', label: 'Trims not ordered', tone: 'amber', test: (l) => ['SMS', 'PP'].includes(l.row.group) && !isFine(l.row, 'trims') && !l.row.track.trims }];
  const mark = async (picked: Line[], priority: boolean) => { try { await post('/merch/sample-tracking/priority', { keys: picked.map((l) => l.key), on: priority }); show('Saved'); load(); } catch (e: any) { show(e.message); } }, row = open ? d.room!.find((r) => r.id === open) : null;
  return (
    <div className="fl-page">
      <div className="sd-way" role="group" aria-label="Present status" {...fx}>{way.map((x) => <button key={x.s} type="button" aria-pressed={filter.status === x.s} onClick={() => setFilter({ ...filter, status: filter.status === x.s ? '' : x.s })}><b>{fmtNum(x.n)}{x.late > 0 && <em>{fmtNum(x.late)} delayed</em>}</b><span>{x.s}</span></button>)}</div>
      <SampleFilters d={d} filter={filter} setFilter={setFilter} short />
      <DataGrid storageKey="sample-follow" exportName="sample-follow-up" rows={list} columns={columns} rowKey={(l) => l.key} frozenColumns={3} quick={quick} onRowClick={(l) => setOpen(l.row.id)} emptyText="No sample here" selectable={can}
        bulkActions={(picked) => <span className="sl-bulk"><Button size="sm" variant="primary" disabled={!picked.length} onClick={() => mark(picked, true)}>Special priority</Button><Button size="sm" disabled={!picked.some((l) => l.priority)} onClick={() => mark(picked.filter((l) => l.priority), false)}>Remove priority</Button></span>} />
      {row && <SampleOpen row={row} onClose={() => setOpen(null)} onSaved={(t) => { show(t); load(); }} />}
    </div>
  );
}
