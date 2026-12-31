'use client';
import { useScreenState } from '../../lib/screens';
import React, { useMemo, useState } from 'react';
import { Badge, DataGrid, KpiCard, type GridColumn, type GridGroup } from '../ui';
import { fmtNum } from '../../lib/format';
import { qtyText } from '../../lib/trims-history';
import { LOAN_DAYS, byMerchandiser, type LoanRow } from '../../lib/trims-loans';
import { partsOf } from '../../lib/trims-name';
import { Choice, countText, dateCell } from './shared';

const q = (v: number) => fmtNum(v, Number.isInteger(v) ? 0 : 2);
type Show = 'OPEN' | 'LATE' | 'RETURNED' | 'SETTLED';
type By = '' | 'jobNo' | 'person';
/** One loan seen from one of its jobs; without a side it is the loan itself. */
type Line = LoanRow & { key: string; side: 'GIVEN' | 'TAKEN' | null };
const inShow = (r: LoanRow, s: Show) => (s === 'LATE' ? r.state === 'OPEN' && r.days > LOAN_DAYS : r.state === s);
const STATE = { OPEN: { label: 'Open', tone: 'mid' }, RETURNED: { label: 'Returned', tone: 'done' }, SETTLED: { label: 'Settled', tone: 'quiet' } } as const;

/** Who lent what to whom. The cards and the merchandisers above the list filter it, both together. */
export default function LoanList({ rows, onOpen, openOnly }: { rows: LoanRow[]; /** the rows are open loans only */ openOnly?: boolean; onOpen?: (r: LoanRow) => void }) {
  const [show, setShow] = useScreenState<Show>('LoanList.show', 'OPEN'), [who, setWho] = useState<{ name: string; side: 'GIVEN' | 'TAKEN' | null } | null>(null), [by, setBy] = useScreenState<By>('LoanList.by', '');
  const ofWho = (r: LoanRow) => !who || (who.side !== 'TAKEN' && r.from.merchandiser === who.name) || (who.side !== 'GIVEN' && r.to.merchandiser === who.name);
  const inList = rows.filter((r) => inShow(r, show)), people = byMerchandiser(inList), shown = inList.filter(ofWho);
  const card = (key: Show, label: string, tone?: 'balance' | 'mid' | 'done' | 'plan') => {
    const n = rows.filter((r) => inShow(r, key) && ofWho(r)).length;
    return <div className={show === key ? 'is-on' : ''}><KpiCard label={label} value={fmtNum(n)} unit={n === 1 ? 'loan' : 'loans'} tone={n > 0 ? tone : undefined} onClick={() => setShow(key)} /></div>;
  };
  // By job or by merchandiser a loan stands with both: to get back with the one, to give back with the other.
  const lines = useMemo((): Line[] => shown.flatMap((r): Line[] => (by ? (['GIVEN', 'TAKEN'] as const).map((side) => ({ ...r, side, key: `${r.loan.id}|${side}` })) : [{ ...r, side: null, key: r.loan.id }]))
    .filter((l) => !who || !by || by === 'jobNo' || (l.side === 'GIVEN' ? l.from : l.to).merchandiser === who.name), [rows, show, who, by]); // eslint-disable-line react-hooks/exhaustive-deps -- `shown` follows from these
  const columns = useMemo((): GridColumn<Line>[] => {
    const item = (r: Line) => partsOf(r.from.item), own = (r: Line) => (r.side === 'TAKEN' ? r.to : r.from), other = (r: Line) => (r.side === 'TAKEN' ? r.from : r.to);
    const side = (band: string, key: string, of: (r: Line) => LoanRow['from']): GridColumn<Line>[] => [
      { key: `${key}Buyer`, header: 'Buyer', band, width: 85, value: (r) => of(r).job.buyer },
      { key: `${key}Job`, header: 'Job', band, width: 80, value: (r) => of(r).job.jobNo, render: (r) => <strong>{of(r).job.jobNo}</strong> },
      { key: `${key}Merch`, header: 'Merchandiser', band, width: 120, value: (r) => of(r).merchandiser },
    ];
    return [
      { key: 'day', header: 'Date', width: 100, value: (r) => dateCell(r.loan.day) },
      { key: 'item', header: 'Item', width: 118, value: (r) => item(r).name },
      ...(by ? [
        ...(by === 'jobNo' ? [{ key: 'jobNo', header: 'Job', hiddenByDefault: true, value: (r: Line) => own(r).job.jobNo }] : [{ key: 'person', header: 'Merchandiser', hiddenByDefault: true, value: (r: Line) => own(r).merchandiser }]),
        { key: 'way', header: 'Side', width: 130, value: (r: Line) => (r.side === 'GIVEN' ? 'To get back' : 'To give back'), render: (r: Line) => <Badge tone={r.side === 'GIVEN' ? 'info' : 'mid'}>{r.side === 'GIVEN' ? (r.state === 'OPEN' ? 'To get back' : 'Given') : r.state === 'OPEN' ? 'To give back' : 'Taken'}</Badge> },
        ...(by === 'person' ? side('Own job', 'own', own).slice(0, 2) : []), ...side('Other job', 'other', other),
      ] : [...side('Given by', 'from', (r) => r.from), ...side('Taken by', 'to', (r) => r.to)]),
      { key: 'qty', header: 'Loan', width: 78, numeric: true, value: (r) => r.loan.qty, render: (r) => q(r.loan.qty) },
      { key: 'returned', header: 'Returned', width: 104, numeric: true, value: (r) => r.loan.returnedQty, render: (r) => (r.loan.returnedQty > 0 ? <span className="is-done">{q(r.loan.returnedQty)}</span> : '') },
      { key: 'left', header: 'Left', width: 70, numeric: true, value: (r) => r.left, render: (r) => (r.left > 0 ? <strong className="is-balance">{q(r.left)}</strong> : '') },
      { key: 'unit', header: 'Unit', width: 75, value: (r) => r.from.item.unit },
      { key: 'days', header: 'Days', width: 75, numeric: true, value: (r) => r.days, render: (r) => <span className={r.state === 'OPEN' && r.days > LOAN_DAYS ? 'is-balance' : ''}>{r.days}</span> },
      { key: 'state', header: 'Status', width: 100, value: (r) => STATE[r.state].label, render: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge> },
      { key: 'colour', header: 'Colour', width: 120, value: (r) => item(r).colour },
      { key: 'measure', header: 'Measurement', width: 125, value: (r) => item(r).measure },
      { key: 'by', header: 'Entered by', width: 130, value: (r) => r.loan.by },
    ];
  }, [by]);
  const group: GridGroup<Line> = {
    by,
    say: (list) => {
      const text = (side: 'GIVEN' | 'TAKEN') => qtyText(list.filter((r) => r.side === side).map((r) => ({ qty: r.state === 'OPEN' ? r.left : r.loan.qty, unit: r.from.item.unit }))), get = text('GIVEN'), give = text('TAKEN'), open = show === 'OPEN' || show === 'LATE';
      return <>{by === 'jobNo' && `${(list[0].side === 'GIVEN' ? list[0].from : list[0].to).job.buyer} · `}{get && <>{open ? 'To get back' : 'Given'} <b>{get}</b></>}{get && give && ' · '}{give && <>{open ? 'To give back' : 'Taken'} <b className="is-balance">{give}</b></>}</>;
    },
  };
  const toggle = (name: string, side: 'GIVEN' | 'TAKEN' | null) => setWho(who?.name === name && who.side === side ? null : { name, side });
  const isOn = (name: string, side: 'GIVEN' | 'TAKEN' | null) => who?.name === name && who.side === side;
  return (
    <div className="ts-stack">
      <div className="ts-kpis ts-new">{card('OPEN', 'Open loans', 'plan')}{card('LATE', `Older than ${LOAN_DAYS} days`, 'balance')}{!openOnly && <>{card('RETURNED', 'Returned', 'done')}{card('SETTLED', 'Settled')}</>}</div>
      {people.length > 0 && <div className="ts-people" role="group" aria-label="Merchandiser">
        {people.map((m) => (
          <div key={m.name} className={who?.name === m.name ? 'is-on' : ''}>
            <button type="button" aria-pressed={isOn(m.name, null)} onClick={() => toggle(m.name, null)}><strong>{m.name}</strong>{(show === 'OPEN' || show === 'LATE') && <small className={m.oldest > LOAN_DAYS ? 'is-balance' : ''}>{m.oldest > 0 ? countText(m.oldest, 'day') : 'Today'}</small>}</button>
            <button type="button" aria-pressed={isOn(m.name, 'GIVEN')} disabled={m.given === 0} onClick={() => toggle(m.name, 'GIVEN')}>Given <b>{m.given}</b></button>
            <button type="button" aria-pressed={isOn(m.name, 'TAKEN')} disabled={m.taken === 0} onClick={() => toggle(m.name, 'TAKEN')}>Taken <b className={m.taken > 0 ? 'is-balance' : ''}>{m.taken}</b></button>
          </div>
        ))}
      </div>}
      <DataGrid key={by} columns={columns} rows={lines} rowKey={(r) => r.key} group={group} frozenColumns={2} onRowClick={onOpen}
        toolbarLeft={<Choice small label="Group by" value={by} onChange={setBy} options={[{ key: '', label: 'None' }, { key: 'person', label: 'Merchandiser' }, { key: 'jobNo', label: 'Job' }]} />}
        storageKey={`trims-loans-${by || 'list'}`} exportName="trims-loans" emptyText="No loans" />
    </div>
  );
}
