'use client';
import React, { useMemo } from 'react';
import { bySewingLine, CuttingData, filterLines, Info, sum } from '../../lib/cutting';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { LIMIT } from '../../lib/limits';
import { QualityFilter } from '../../lib/quality';
import { statusQuick } from '../../lib/quick';
import { Kpis, Status, StatusMap, statusText } from '../fabric/kit';
import { DataGrid, GridColumn, useCross } from '../ui';

type Row = ReturnType<typeof bySewingLine>[number];
const STATE: StatusMap = { DRY: ['Input critical', 'red'], LOW: ['Input low', 'amber'], OK: ['Sufficient input', 'green'], EMPTY: ['No input', null], NONE: ['No target', null] }, FROM = { IE: 'IE target', PLAN: 'Line plan', AVERAGE: 'Own average' };
const stateOf = (l: Row) => (!l.pieces ? 'EMPTY' : l.tone === 'due' ? 'DRY' : l.tone === 'mid' ? 'LOW' : l.tone === 'done' ? 'OK' : 'NONE');
/** Every sewing line with the pieces waiting on it, the days they last and what can go in next. */
export default function InputLines({ data, info, filter }: { data: CuttingData; info: Map<string, Info>; filter: QualityFilter }) {
  const rows = useMemo(() => filterLines(bySewingLine(data.sewing, data.jobs), info, filter).sort((a, b) => Number(!a.pieces) - Number(!b.pieces) || (a.days ?? 1e9) - (b.days ?? 1e9)), [data, info, filter]);
  const x = useCross<Row>([...statusQuick<Row>(STATE, stateOf, ['DRY', 'LOW', 'OK', 'EMPTY']), { key: 'empty', label: 'Nothing ready next', tone: 'amber', test: (l) => !l.ready }, { key: 'on', label: 'On the lines', tone: 'blue', card: true, test: (l) => l.pieces > 0 }, { key: 'ready', label: 'Ready for these lines', tone: 'green', card: true, test: (l) => l.ready > 0 }]), seen = x.rows(rows, 'cards'), count = (s: string) => seen.filter((l) => stateOf(l) === s).length;
  const columns = useMemo<GridColumn<Row>[]>(() => {
    const job = (id: string) => { const i = info.get(id); return i ? displayJobNo(i.jobNo, i.buyer) : ''; };
    return [
      { key: 'line', header: 'Line', width: 85, value: (l) => l.line }, { key: 'floor', header: 'Floor', width: 130, value: (l) => l.floor }, { key: 'state', header: 'Status', width: 130, value: (l) => statusText(STATE, stateOf(l)), render: (l) => <Status map={STATE} value={stateOf(l)} /> },
      { key: 'days', header: 'Days in hand', width: 115, numeric: true, decimals: 1, value: (l) => l.days ?? '' }, { key: 'pieces', header: 'On the line', width: 105, numeric: true, total: true, value: (l) => l.pieces }, { key: 'target', header: 'Target / day', width: 110, numeric: true, total: true, value: (l) => l.target || '' }, { key: 'from', header: 'Target from', width: 115, value: (l) => (l.targetFrom ? FROM[l.targetFrom] : '') },
      { key: 'now', header: 'Job on the line', width: 200, value: (l) => l.jobs.filter((j) => j.wip > 0).map((j) => job(j.styleId)).filter(Boolean).join(', ') }, { key: 'next', header: 'Next job', width: 130, value: (l) => (l.next[0] ? displayJobNo(l.next[0].jobNo, l.next[0].buyer) : '') }, { key: 'nextBuyer', header: 'Next buyer', width: 120, value: (l) => l.next[0]?.buyer || '' },
      { key: 'nextReady', header: 'Next job ready', width: 125, numeric: true, value: (l) => l.next[0]?.ready || '' }, { key: 'nextStart', header: 'Next job starts', width: 125, value: (l) => fmtDate(l.next[0]?.sewingStart) }, { key: 'ready', header: 'All ready', width: 95, numeric: true, total: true, value: (l) => l.ready },
    ];
  }, [info]);
  return <>
    <Kpis {...x.cards} items={[
      { label: 'Input critical', value: count('DRY'), unit: `lines · under ${LIMIT.inputRed} day`, tone: 'red', pick: 'DRY' }, { label: 'No input', value: count('EMPTY'), unit: 'lines', tone: 'amber', pick: 'EMPTY' },
      { label: 'On the lines', value: sum(seen, (l) => l.pieces), unit: `pcs · ${fmtNum(seen.filter((l) => l.pieces).length)} lines`, tone: 'blue', pick: 'on' }, { label: 'Ready for these lines', value: sum(seen, (l) => l.ready), unit: 'pcs', tone: 'green', pick: 'ready' },
    ]} />
    <DataGrid storageKey="cutting-lines" exportName="input-in-hand" {...x.table(rows)} columns={columns} rowKey={(l) => l.key} frozenColumns={2} emptyText="No line here" />
  </>;
}
