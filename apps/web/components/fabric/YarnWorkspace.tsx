'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtDay } from '../../lib/format';
import { NO_FILTER, QualityFilter, startFilter } from '../../lib/quality';
import { isPast, isSoon, Quick, statusQuick } from '../../lib/quick';
import { arrivals, cutYarn, isOpen, KnitRow, Lot, Outside, Pipe, slotOf, sum, toIssue, YarnBy, yarnChoices, yarnKey, YarnCount, YarnData, YarnMove, YarnReport, yarnReport } from '../../lib/yarn';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, Choice, DataGrid, GridColumn, SkeletonTable, ToastProvider, useCross, useToast } from '../ui';
import { CorrectPanel, FilterBar, KgChart, Selects, useDeskPeriod } from '../yarnknit/shared';
import YarnStock from '../yarnknit/YarnStock';
import YarnBuy, { BuyByJob, BuyPanel } from '../yarnknit/YarnBuy';
import { toggle } from '../../lib/cross-filter';
import { buyIn, buyRows, buyWhen } from '../../lib/yarn-buy';
import { Tools, day, Facts, Field, kg, Kpis, LinePicker, LoadError, N, newId, Num, Pick, PickList, post, SidePanel, Status, StatusMap, statusText, Tabs, Text } from './kit';
import { monthText } from '../../lib/week';
import { readYarnBook, yarnTemplate } from './yarn-import';

const QC: StatusMap = { PASSED: ['Passed', 'green'], PENDING: ['Pending', 'amber'], HOLD: ['Hold', 'amber'], REJECTED: ['Rejected', 'red'] };
const REQ: StatusMap = { PENDING_STORE: ['Store review', 'amber'], WITH_PURCHASE: ['To order', 'red'], ORDERED: ['Ordered', 'blue'], PARTLY_RECEIVED: ['Partly received', 'amber'], RECEIVED: ['Received', 'green'], RETURNED: ['Returned', null], CANCELLED: ['Cancelled', null] };
const PIPE: StatusMap = { ORDERED: ['Ordered', 'blue'], LC_OPENED: ['LC opened', 'blue'], SHIPPED: ['Shipped', 'blue'], IN_TRANSIT: ['In transit', 'amber'], AT_PORT: ['At port', 'amber'], PARTLY_RECEIVED: ['Partly received', 'amber'], RECEIVED: ['Received', 'green'], CANCELLED: ['Cancelled', null] };
const IDLE: StatusMap = { ACTIVE: ['Active', 'green'], SLOW: ['Slow-moving', 'amber'], DEAD: ['Dead stock', 'red'], NO_DATE: ['No date', null] };
const DEAD: [string, string][] = [['REVIEW', 'Review'], ['REALLOCATE', 'Use in another job'], ['RETURN_TO_SUPPLIER', 'Return to supplier'], ['SELL', 'Sell'], ['WRITE_OFF', 'Write off'], ['KEEP', 'Keep']];
const QC_OPTIONS = Object.keys(QC).map((k) => [k, QC[k][0]] as [string, string]);

const ENTRY: StatusMap = { SAVED: ['Saved', 'green'], CORRECTION: ['Correction', 'amber'], REVERSED: ['Reversed', null], COUNT: ['Counted', 'blue'] };
const KIND: Record<YarnMove['kind'], string> = { RECEIPT: 'Receive', ISSUE: 'Issue', RETURN: 'Return', COUNT: 'Stock count' }, PATH: Record<string, string> = { RECEIPT: 'receipts', ISSUE: 'issues', RETURN: 'returns' };

const IN_HOUSE = ['NFL Knitting'];
type View = 'purchase' | 'store';
type Row = Record<string, any>;
type Open = { kind: 'req' | 'po' | 'receive' | 'issue' | 'import'; line?: KnitRow; count?: YarnCount } | { kind: 'reqView' | 'lot' | 'pipe' | 'move' | 'buy'; id: string };
type Tab = 'lots' | 'issue' | 'entries' | 'buy' | 'jobs' | 'reqs' | 'pipe' | 'report';
const moveState = (m: YarnMove) => (m.kind === 'COUNT' ? 'COUNT' : m.reversalOfId ? 'CORRECTION' : m.reversed ? 'REVERSED' : 'SAVED');

export default function YarnWorkspace({ view }: { view: View }) {
  return <Shell title={view === 'purchase' ? 'Yarn Purchasing' : 'Yarn Store'}><ToastProvider><Workspace view={view} /></ToastProvider></Shell>;
}

function Workspace({ view }: { view: View }) {
  const { show } = useToast(), store = view === 'store', desk = useDeskPeriod<YarnData>('/yarn/desk', (d) => Array.isArray(d?.counts) && Array.isArray(d?.moves)), { data, load } = desk;
  const [tab, setTab] = useState<Tab>(store ? 'lots' : 'buy'), [open, setOpen] = useState<Open | null>(null), [filter, setFilter] = useState<QualityFilter>(startFilter);
  const cut = useMemo(() => (data ? cutYarn(data, filter) : null), [data, filter]), pool = useMemo(() => (data ? yarnChoices(data) : []), [data]);
  const wide = useMemo(() => (data && store && filter.floor ? cutYarn(data, { ...filter, floor: '' }) : cut), [data, store, filter, cut]);
  const [need, setNeed] = useState(''), today = data?.today || todayDhaka(), all = useMemo(() => (data && cut && !store ? buyRows(data, cut, filter) : []), [data, cut, filter, store]), buy = useMemo(() => buyIn(all, need, today), [all, need, today]), when = useMemo(() => buyWhen(all, today), [all, today]);
  const counts = useMemo(() => { if (!data || store || !filter.floor) return buy; const f = { ...filter, floor: '' }; return buyIn(buyRows(data, cutYarn(data, f), f), need, today); }, [data, store, filter, need, today, buy]);
  const done = (text: string) => { show(text); setOpen(null); return load(); }, close = () => setOpen(null), can = data?.can;
  const bar = <Selects ta={{ step: 'knitting', own: true }} pool={pool} filter={filter} setFilter={setFilter} extra={[['floor', 'Yarn count', 'All counts']]} />;
  const waiting = cut?.reqs.filter((r) => r.state === 'PENDING_STORE' || r.state === 'WITH_PURCHASE').length, issue = useMemo(() => (cut && data ? toIssue(cut.lines, data.lots) : []), [cut, data]);
  const lots = data?.lots.filter((l) => l.balanceKg > 0) || [], row = open && 'id' in open ? open : null, lot = row?.kind === 'lot' ? data?.lots.find((l) => l.id === row.id) : undefined, req = row?.kind === 'reqView' ? data?.reqs.find((r) => r.id === row.id) : undefined, pipe = row?.kind === 'pipe' ? data?.pipe.find((p) => p.id === row.id) : undefined, bought = row?.kind === 'buy' ? buy.find((r) => r.id === row.id) : undefined, move = row?.kind === 'move' ? data?.moves.find((m) => m.id === row.id) : undefined;
  const openIssue = (line: KnitRow) => { if (can?.store) setOpen({ kind: 'issue', line }); };
  const dated = tab === 'entries' || tab === 'report', needList = !store && (tab === 'buy' || tab === 'jobs') && <PickList aria-label="Needed by" value={need} onText={setNeed} empty="Needed: all dates" options={[...when.map((w) => [w.id, w.name] as [string, string]), ...(need && !when.some((w) => w.id === need) ? [[need, need === '0' ? 'Date passed' : need === '9' ? 'No date' : monthText(need)] as [string, string]] : [])]} />;
  return (
    <div className="fl-page">
      <Tools>
        {store
          ? <>{can?.store && <><Button variant="primary" onClick={() => setOpen({ kind: 'receive' })}>+ Receive</Button><Button onClick={() => setOpen({ kind: 'issue' })}>+ Issue</Button></>}{can?.import && <Button onClick={() => setOpen({ kind: 'import' })}>Import</Button>}</>
          : <>{can?.request && <Button variant="primary" onClick={() => setOpen({ kind: 'req' })}>+ Requisition</Button>}{can?.purchase && <Button onClick={() => setOpen({ kind: 'po' })}>+ Purchase order</Button>}</>}
        <span className="spacer" />
        <Tabs<Tab> value={tab} onChange={setTab} items={store ? [['lots', 'Stock'], ['issue', 'To issue', issue.length], ['entries', 'Entries'], ['report', 'Report']] : [['buy', 'Yarn'], ['jobs', 'Orders'], ['reqs', 'Requisitions', waiting], ['pipe', 'Purchase orders', cut?.pipe.filter(isOpen).length]]} />
      </Tools>
      <FilterBar filter={filter} setFilter={(f) => { setFilter(f); if (f === NO_FILTER) setNeed(''); }} hint="Job, count, lot or PO" after={dated && desk.dates}>{dated && desk.pick}{bar}{needList}</FilterBar>
      <LoadError error={desk.error} retry={load} />
      {!data || !cut ? !desk.error && <SkeletonTable rows={8} /> : <>
        {tab === 'lots' && <YarnStock cut={cut} wide={wide || cut} issue={issue} filter={filter} setFilter={setFilter} quick={LOT_QUICK} lots={(table) => <DataGrid storageKey="yarn-lots" exportName="yarn-stock" {...table} columns={LOT_COLS} rowKey={(r) => r.id} emptyText="No yarn here" onRowClick={(r) => setOpen({ kind: 'lot', id: r.id })} />} />}
        {tab === 'issue' && <DataGrid storageKey="yarn-to-issue" exportName="yarn-to-issue" rows={issue} quick={toIssueQuick(todayDhaka())} columns={ISSUE_COLS} rowKey={(r) => r.id} emptyText="No program pending for yarn" onRowClick={openIssue} />}
        {tab === 'entries' && <DataGrid storageKey="yarn-entries" exportName="yarn-entries" rows={cut.moves} columns={MOVE_COLS} rowKey={(r) => r.id} emptyText="No entry in this period" onRowClick={(r) => setOpen({ kind: 'move', id: r.id })} />}
        {tab === 'report' && <Report moves={cut.moves} />}
        {tab === 'buy' && <YarnBuy rows={buy} today={today} need={need} onNeed={(id) => setNeed(need === id ? '' : id)} all={all} counts={counts} count={filter.floor} onCount={(code) => setFilter(toggle(filter, 'floor', code))} onOpen={(r) => setOpen({ kind: 'buy', id: r.id })} />}
        {tab === 'jobs' && <BuyByJob rows={buy} today={data.today} />}
        {bought && <BuyPanel row={bought} today={data.today} onClose={close} onOrder={can?.minimum && can.request ? (count) => setOpen({ kind: 'req', count }) : undefined} onMinimum={can?.minimum ? async (code, moqKg, pipeKg) => { await post(`/yarn/minimum/${encodeURIComponent(code)}`, { moqKg, pipeKg }, 'PATCH'); return done(`Minimum of ${code} saved`); } : undefined} />}
        {tab === 'reqs' && <DataGrid storageKey="yarn-reqs" exportName="yarn-requisitions" rows={cut.reqs} quick={REQ_QUICK} columns={REQ_COLS} rowKey={(r) => r.id} emptyText="No requisition here" onRowClick={(r) => setOpen({ kind: 'reqView', id: r.id })} />}
        {tab === 'pipe' && <Orders rows={cut.pipe} onOpen={(id) => setOpen({ kind: 'pipe', id })} />}

        {open?.kind === 'req' && <ReqPanel counts={data.counts} preset={open.count} settle={!data.can.minimum} onClose={close} onDone={done} />}
        {req && <ReqPanel counts={data.counts} row={req} canApprove={data.can.approve} canReturn={data.can.purchase} onClose={close} onDone={done} />}
        {open?.kind === 'po' && <PoPanel counts={data.counts} reqs={data.reqs.filter((r) => r.state === 'WITH_PURCHASE')} onClose={close} onDone={done} />}
        {pipe && <PipePanel row={pipe} can={data.can.purchase && isOpen(pipe)} onClose={close} onDone={done} />}
        {open?.kind === 'receive' && <ReceivePanel pipe={data.pipe.filter(isOpen)} onClose={close} onDone={done} />}
        {open?.kind === 'issue' && <IssuePanel lots={lots} lines={data.lines.filter((l) => l.stage === 'ACTIVE' && l.yarnNeedKg > 0)} initial={open.line} onClose={close} onDone={done} />}
        {lot && <LotPanel key={lot.id} row={lot} can={data.can} outside={data.outside.filter((o) => o.lotId === lot.id)} onClose={close} onDone={done} />}
        {move && <CorrectPanel title={move.no || 'Stock count'} path={`/yarn/${PATH[move.kind]}/${move.id}/reverse`} fixed={!data.can.store || moveState(move) !== 'SAVED'} note={move.reason} onClose={close} onDone={done} rows={[['Entry', KIND[move.kind]], ['Date', fmtDate(move.date)], ['Quantity', `${kg(move.kg)} kg`], ['Yarn', move.yarnDesc], ['Lot', move.lotNo], ['Job', move.jobNo], ['Colour', move.colour], ['Issued to', move.party], ['Program', move.programNo], ['PO', move.poNo], ['Challan', move.challanNo], ['Entered by', move.by], ['Status', statusText(ENTRY, moveState(move))]]} />}
        {open?.kind === 'import' && <YarnImport onClose={close} onDone={done} />}
      </>}
    </div>
  );
}

const col = (key: string, header: string, width = 120, value?: (r: any) => string): GridColumn<any> => ({ key, header, width, value: value || ((r) => r[key] || '') });
const kgCol = (key: string, header: string, width = 105, f?: (r: any) => number): GridColumn<any> => ({ key, header, width, numeric: true, total: true, unit: 'kg', value: (r) => Math.round(f ? f(r) : N(r[key])) });
const dateCol = (key: string, header: string): GridColumn<any> => ({ key, header, width: 90, value: (r) => (r[key] ? fmtDate(day(r[key])) : '') });
const statCol = (key: string, header: string, map: StatusMap, width = 125, f?: (r: any) => string): GridColumn<any> => ({ key, header, width, value: (r) => statusText(map, f ? f(r) : r[key]), render: (r) => <Status map={map} value={f ? f(r) : r[key]} /> });
const REQ_COLS = [statCol('state', 'Status', REQ, 130), col('reqNo', 'Requisition', 125), dateCol('createdAt', 'Date'), col('type', 'For', 100, (r) => (r.type === 'BULK' ? 'Order' : r.type === 'SAMPLE' ? 'Sample' : 'Minimum stock')), col('buyerName', 'Buyer', 120), col('jobNo', 'Job', 125), col('styleNo', 'Style', 130), col('counts', 'Yarn', 230, (r) => (r.lines || []).map((l: Row) => l.countCode).join(', ')), kgCol('totalKg', 'Quantity'), col('basis', 'Basis', 100, (r) => (r.basis === 'PROJECTED' ? 'Projected' : 'Confirmed')), dateCol('requiredDate', 'Need by'), col('note', 'Remarks', 180, (r) => r.returnNote || r.note || '')];
const PO_COLS = [statCol('state', 'Status', PIPE, 130), col('poNo', 'PO', 120), col('supplier', 'Supplier', 150), col('countCode', 'Count', 160), kgCol('orderedKg', 'Ordered'), kgCol('receivedKg', 'Received'), kgCol('balanceKg', 'Balance'), { key: 'eta', header: 'ETA', width: 95, value: (r: any) => (r.eta ? fmtDate(day(r.eta)) : ''), render: (r: any) => (r.eta ? <span style={r.overdue ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(day(r.eta))}</span> : '') } as GridColumn<any>, col('slot', 'Slot', 110, (r) => (r.eta && isOpen(r) ? `${slotOf(day(r.eta)).from.slice(8)}–${fmtDay(slotOf(day(r.eta)).to)}` : '')), col('piNo', 'PI', 100), col('lcNo', 'LC', 110)];
const LOT_COLS = [col('yarnDesc', 'Yarn', 230), col('countCode', 'Count', 135), col('lotNo', 'Lot', 95), col('lpNo', 'LP no.', 90), col('supplier', 'Supplier', 125), col('location', 'Location', 105), kgCol('balanceKg', 'Stock'), statCol('qcStatus', 'QC', QC, 95), dateCol('receivedAt', 'Received'), { key: 'idleDays', header: 'Idle days', width: 90, numeric: true, value: (r: any) => r.idleDays } as GridColumn<any>, statCol('idleClass', 'Movement', IDLE, 100), col('deadAction', 'Action', 140, (r) => DEAD.find(([k]) => k === r.deadAction)?.[1] || '')];
const ISSUE_COLS = [col('buyer', 'Buyer', 90), col('jobNo', 'Job', 150), dateCol('start', 'Start'), col('colour', 'Colour', 130), col('fabric', 'Fabric', 150), col('factory', 'Knitted at', 125, (r) => r.machineId || r.factory), col('countCode', 'Count', 135, (r) => r.countCode || r.yarnCount || ''), col('yarnLot', 'Program lot', 100), kgCol('reqKg', 'To knit'), kgCol('yarnIssuedKg', 'Issued'), kgCol('yarnNeedKg', 'To issue'), kgCol('cover', 'In stock for it', 120), kgCol('short', 'Short', 90, (r) => (r.countCode ? r.yarnNeedKg - r.cover : 0)), dateCol('ccd', 'Shipment'), col('merchandiser', 'Merchandiser', 130)];
const MOVE_COLS = [dateCol('date', 'Date'), col('kind', 'Entry', 100, (r: YarnMove) => KIND[r.kind]), col('no', 'No.', 130), kgCol('kg', 'Quantity'), col('yarnDesc', 'Yarn', 210), col('countCode', 'Count', 135), col('lotNo', 'Lot', 95), col('jobNo', 'Job', 125), col('colour', 'Colour', 115), col('party', 'From / to', 140, (r: YarnMove) => r.party || r.supplier || ''), col('poNo', 'PO', 105), col('programNo', 'Program', 95), col('challanNo', 'Challan', 110), { key: 'bags', header: 'Bags', width: 70, numeric: true, value: (r: any) => r.bags || '' } as GridColumn<any>, col('by', 'Entered by', 125), statCol('state', 'Status', ENTRY, 110, moveState), col('reason', 'Reason', 170)];

const LOT_QUICK: Quick<Lot>[] = [
  { key: 'QC', label: 'QC not passed', tone: 'amber', test: (l) => l.qcStatus !== 'PASSED' }, { key: 'SLOW', label: 'Slow, 91 to 180 days', tone: 'amber', test: (l) => l.idleClass === 'SLOW' },
  { key: 'DEAD', label: 'Dead stock, over 180 days', tone: 'red', test: (l) => l.idleClass === 'DEAD' }, { key: 'MINUS', label: 'Below zero', tone: 'red', test: (l) => l.balanceKg < 0 }, { key: 'NONE', label: 'No count', tone: null, test: (l) => !l.countCode },
];
const REQ_QUICK = statusQuick<Row>(REQ, (r) => r.state, ['PENDING_STORE', 'WITH_PURCHASE', 'ORDERED', 'PARTLY_RECEIVED', 'RECEIVED']);
/** Without a button the list holds the open orders. */
const PO_QUICK: Quick<Pipe>[] = [{ key: 'late', label: 'Overdue', tone: 'red', test: (p) => isOpen(p) && !!p.overdue }, ...statusQuick<Pipe>(PIPE, (p) => p.state, ['IN_TRANSIT', 'AT_PORT', 'PARTLY_RECEIVED', 'RECEIVED'])];
const toIssueQuick = (today: string): Quick<any>[] => [
  { key: 'soon', label: 'Starts in 7 days', tone: 'amber', test: (r) => isSoon(day(r.start), today, 7) }, { key: 'past', label: 'Start date passed', tone: 'red', test: (r) => isPast(day(r.start), today) },
  { key: 'full', label: 'In stock for it', tone: 'green', test: (r) => !!r.countCode && r.cover >= r.yarnNeedKg }, { key: 'short', label: 'Short', tone: 'red', test: (r) => !!r.countCode && r.yarnNeedKg - r.cover > 0.5 },
];
function Orders({ rows, onOpen }: { rows: Pipe[]; onOpen: (id: string) => void }) {
  const list = useMemo(() => [...rows].sort((a, b) => (a.eta || '9').localeCompare(b.eta || '9')), [rows]), next = useMemo(() => arrivals(rows).filter((s) => s.from).slice(0, 2), [rows]);
  const quick = useMemo((): Quick<Pipe>[] => [...PO_QUICK, ...next.map((s): Quick<Pipe> => ({ key: s.key, label: `${fmtDay(s.from!)} to ${fmtDay(s.to!)}`, tone: 'green', card: true, test: (p) => isOpen(p) && !p.overdue && !!p.eta && slotOf(p.eta).from === s.key }))], [next]), x = useCross<Pipe>(quick), seen = x.rows(list, 'cards'), open = seen.filter(isOpen), late = open.filter((p) => p.overdue);
  return <>
    <Kpis {...x.cards} items={[{ label: 'On order', value: sum(open, (p) => p.balanceKg), unit: `kg · ${open.length} lines`, tone: 'blue' }, { label: 'Overdue', value: sum(late, (p) => p.balanceKg), unit: 'kg', tone: 'red', pick: 'late' }, ...quick.filter((q) => q.card).map((q) => ({ label: q.label, value: sum(seen.filter(q.test), (p) => p.balanceKg), unit: 'kg', tone: 'green' as const, pick: q.key }))]} />
    <DataGrid storageKey="yarn-pipe" exportName="yarn-purchase-orders" {...x.table(list)} quickBase={isOpen} columns={PO_COLS} rowKey={(r) => r.id} emptyText="No purchase order here" onRowClick={(r) => onOpen(r.id)} />
  </>;
}
const BY: [YarnBy, string][] = [['date', 'Day'], ['count', 'Count'], ['job', 'Job'], ['party', 'Supplier / factory']];
const MOVE_QUICK: Quick<YarnMove>[] = (['RECEIPT', 'ISSUE', 'RETURN', 'COUNT'] as const).map((k) => ({ key: k, label: KIND[k], tone: null, card: true, test: (m) => m.kind === k }));
function Report({ moves }: { moves: YarnMove[] }) {
  const [by, setBy] = useState<YarnBy>('date'), x = useCross<YarnMove>(MOVE_QUICK, Object.fromEntries(BY.map(([k]) => [k, { of: (m: YarnMove) => yarnKey(m, k), name: (id: string) => (k === 'date' ? fmtDate(id) : id === 'none' ? 'Not written' : id) }]))), list = yarnReport(x.rows(moves, by), by), days = yarnReport(x.rows(moves, 'date'), 'date').reverse(), counts = yarnReport(x.rows(moves, 'count'), 'count').filter((r, i) => i < 10 || r.id === x.chart('count').picked), seen = yarnReport(x.rows(moves, 'cards'), 'date'), all = (f: (r: YarnReport) => number) => sum(seen, f), bars: [string, string, string][] = [['received', 'Received', '#16a34a'], ['issued', 'Issued', '#2563eb']];
  return <>
    <Kpis {...x.cards} items={[{ label: 'Received', value: all((r) => r.received), unit: 'kg', tone: 'green', pick: 'RECEIPT' }, { label: 'Issued', value: all((r) => r.issued), unit: 'kg', tone: 'blue', pick: 'ISSUE' }, { label: 'Returned', value: all((r) => r.returned), unit: 'kg', tone: 'amber', pick: 'RETURN' }, { label: 'Count difference', value: all((r) => r.counted), unit: 'kg', tone: 'red', pick: 'COUNT' }]} />
    {days.length > 0 && <div className="ct-charts"><KgChart title="By day (kg)" rows={days} x="date" name={(v) => fmtDay(v)} bars={bars} {...x.chart('date')} /><KgChart title="By count (kg)" rows={counts} x="id" name={(v) => (v === 'none' ? 'Not written' : v)} bars={bars} {...x.chart('count')} /></div>}
    <Tools><Tabs<YarnBy> value={by} onChange={setBy} items={BY} /></Tools>
    <DataGrid key={by} storageKey={`yarn-report-${by}`} exportName={`yarn-by-${by}`} rows={list} columns={[by === 'date' ? dateCol('date', 'Date') : col('name', BY.find(([k]) => k === by)![1], 200), kgCol('received', 'Received'), kgCol('issued', 'Issued'), kgCol('returned', 'Returned'), kgCol('counted', 'Count difference', 130)]} rowKey={(r) => r.id} chips={x.chips} selectedRowKey={x.chart(by).picked || undefined} onRowClick={(r) => x.chart(by).onPick(r.id)} emptyText="Nothing in this period" />
  </>;
}

type P = { onClose: () => void; onDone: (text: string) => Promise<void> };
type LineDraft = { countCode: string; kg: string };
function LineEditor({ counts, lines, onChange, locked, est }: { counts: Row[]; lines: LineDraft[]; onChange: (l: LineDraft[]) => void; locked?: boolean; est?: boolean }) {
  const edit = (i: number, p: Partial<LineDraft>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <div className="fl-f fl-wide">{est ? 'Yarn and kg (est.)' : 'Yarn and kg'}
      <datalist id="yarn-counts">{counts.map((c) => <option key={c.code} value={c.code} />)}</datalist>
      <div className="fb-lines">{lines.map((l, i) => <div key={i}>
        <Text list="yarn-counts" aria-label="Yarn count" placeholder="Count" value={l.countCode} readOnly={locked} onText={(countCode) => edit(i, { countCode })} />
        <Num aria-label="Kg" value={l.kg} readOnly={locked} onText={(v) => edit(i, { kg: v })} />
        {!locked && lines.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label="Remove line" onClick={() => onChange(lines.filter((_, j) => j !== i))}>✕</Button>}
      </div>)}</div>
      {!locked && <span><Button type="button" size="sm" onClick={() => onChange([...lines, { countCode: '', kg: '' }])}>+ Line</Button></span>}
    </div>
  );
}
const cleanLines = (lines: LineDraft[]) => { const out = lines.filter((l) => l.countCode.trim() || N(l.kg)).map((l) => ({ countCode: l.countCode.trim(), kg: N(l.kg) })); if (!out.length || out.some((l) => !l.countCode || !(l.kg > 0))) throw new Error('Every line needs a count and kg'); return out; };

type Suggested = { from: 'PROGRAM' | 'CAD' | 'PO' | 'SAMPLE' | 'NONE'; estimate: boolean; rows: { part: string; fabric: string; composition?: string | null; gsm?: string | number | null; kg: number | null; suggestion: { yarns: { code: string }[]; from: string; jobs: number; same: number; other: string | null } | null }[]; lines: { countCode: string; kg: number | null }[] };
const basisOf = (s: NonNullable<Suggested['rows'][number]['suggestion']>, from: Suggested['from']) => (from === 'PROGRAM' ? 'Knitting program' : s.from === 'STANDARD' ? 'General standard' : `${s.same} of ${s.jobs} jobs`);
/** `job`: a requisition for one order, from the merchandiser's list. The fabrics and kg come from its records, the count is suggested, and the merchandiser confirms it. `settle`: the count must be confirmed. */
export function ReqPanel({ counts, row, preset, job, settle = true, canApprove, canReturn, onClose, onDone }: P & { counts: Row[]; row?: Row; preset?: YarnCount; job?: { jobNo?: string; styleId?: string; sampleId?: string; buyer: string; style: string; qty?: number; /** PROJECTED: estimated, before the order is confirmed */ basis?: string }; settle?: boolean; canApprove?: boolean; /** the supply chain sends a requisition back */ canReturn?: boolean }) {
  const [f, setF] = useState({ buyer: row?.buyerName || job?.buyer || '', style: row?.styleNo || job?.style || '', basis: row?.basis || job?.basis || 'CONFIRMED', requiredDate: day(row?.requiredDate), note: row?.note || '' });
  const [lines, setLines] = useState<LineDraft[]>(row ? row.lines.map((l: Row) => ({ countCode: l.countCode, kg: String(l.kg) })) : [{ countCode: preset?.code || '', kg: preset?.baseShort ? String(Math.ceil(preset.baseShort)) : '' }]);
  const [sure, setSure] = useState(false), [tip, setTip] = useState<Suggested | null>(null), [ask, setAsk] = useState({ fabric: '', composition: '', gsm: '' }), [qty, setQty] = useState(job?.qty ? String(job.qty) : ''), [wait, setWait] = useState(!!job), [tipError, setTipError] = useState(''), turn = useRef(0);
  const suggest = async (typed?: boolean) => {
    const mine = ++turn.current; setWait(true); setTipError('');
    try {
      const p = Object.entries({ styleId: job?.styleId, sampleId: job?.sampleId, qty, ...(typed ? ask : {}) }).filter(([, v]) => v) as [string, string][], t: Suggested = await api(`/yarn/suggest?${new URLSearchParams(p)}`); if (mine !== turn.current) return;
      setTip(t); setSure(false); if (t.lines.length) setLines(t.lines.map((l) => ({ countCode: l.countCode, kg: l.kg ? String(l.kg) : '' })));
      const bare = t.rows.find((r) => !r.suggestion); if (bare && !typed) setAsk((x) => ({ fabric: x.fabric || bare.fabric, composition: x.composition || bare.composition || '', gsm: x.gsm || String(bare.gsm || '') })); // what was typed meanwhile stays
    } catch (e: any) { if (mine === turn.current) setTipError(e.message); } finally { if (mine === turn.current) setWait(false); }
  };
  useEffect(() => { if (job) suggest(); }, []);
  const [back, setBack] = useState(''); const [returning, setReturning] = useState(false); const edited = useRef(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const review = canApprove && row?.state === 'PENDING_STORE'; const locked = Boolean(row) && !review, sendBack = canReturn && row?.state === 'WITH_PURCHASE';
  const body = () => ({ job: row ? undefined : job?.jobNo, confirmed: row ? undefined : sure, buyer: f.buyer || undefined, style: f.style || undefined, basis: f.basis, requiredDate: f.requiredDate || undefined, note: f.note || undefined, lines: cleanLines(lines) });
  const save = async () => {
    if (!row) { const r = await post('/yarn/requisitions', body()); return onDone(`Requisition ${r.reqNo} saved`); }
    if (returning) { await post(`/yarn/requisitions/${row.id}/return`, { note: back }); return onDone(`${row.reqNo} returned`); }
    await post(`/yarn/requisitions/${row.id}`, body(), 'PUT'); edited.current = true;
    try { await post(`/yarn/requisitions/${row.id}/approve`); } catch (e: any) { throw new Error(`The changes are saved, but not approved: ${e.message}`); }
    return onDone(`${row.reqNo} approved`);
  };
  return (
    <SidePanel title={row ? row.reqNo : 'Yarn requisition'} onClose={() => (edited.current && row ? onDone(`${row.reqNo} changed, not approved`) : onClose())} onSave={locked && !(sendBack && returning) ? undefined : save} saveLabel={!row ? 'Send to supply chain' : returning ? 'Return' : 'Approve'} tone={returning ? 'danger' : 'primary'} extra={(review || sendBack) && <Button type="button" onClick={() => setReturning(!returning)}>{returning ? 'Back' : 'Return'}</Button>}>
      {row && <Facts rows={[['Status', statusText(REQ, row.state)], ['Job', row.jobNo], ['Quantity', `${kg(row.totalKg)} kg`], ['Returned because', row.returnNote]]} />}
      {job?.jobNo && <Facts rows={[['Job', job.jobNo]]} />}
      <Field label="Buyer"><Text value={f.buyer} readOnly={Boolean(row || job)} maxLength={40} onText={set('buyer')} /></Field>
      <Field label="Style"><Text value={f.style} readOnly={Boolean(row || job)} maxLength={60} onText={set('style')} /></Field>
      <Field label="Basis"><Pick value={f.basis} disabled={locked} onText={set('basis')} options={[['CONFIRMED', 'Confirmed order'], ['PROJECTED', 'Projected']]} /></Field>
      <Field label="Need by"><Text type="date" value={f.requiredDate} readOnly={locked} onText={set('requiredDate')} /></Field>
      {job && !job.styleId && <Field label="Expected quantity (pcs)"><Num step={1} value={qty} onText={setQty} onBlur={() => suggest(!!ask.fabric && !!ask.gsm)} /></Field>}
      {tip && tip.rows.length > 0 && <table className="yb-jobs"><thead><tr><th>Fabric</th><th>GSM</th><th>{tip.from === 'PROGRAM' ? 'Count' : 'Suggested count'}</th><th>From</th></tr></thead><tbody>{tip.rows.map((r, i) => <tr key={i}><td>{[r.part, r.fabric].filter(Boolean).join(', ')}</td><td>{r.gsm || ''}</td><td>{r.suggestion ? r.suggestion.yarns.map((y) => y.code).join(' + ') : ''}</td><td>{r.suggestion ? <>{basisOf(r.suggestion, tip.from)}{r.suggestion.other && <small> · else {r.suggestion.other}</small>}</> : ''}</td></tr>)}</tbody></table>}
      {job && (!wait || tip) && (!tip || !tip.rows.length || tip.rows.some((r) => !r.suggestion) || !!ask.fabric) && <div className="fl-f fl-wide yb-ask"><Text aria-label="Fabric" placeholder="Fabric" list="yarn-fabrics" value={ask.fabric} onText={(v) => setAsk({ ...ask, fabric: v })} /><Text aria-label="Composition" placeholder="Composition" value={ask.composition} onText={(v) => setAsk({ ...ask, composition: v })} /><Num aria-label="GSM" placeholder="GSM" value={ask.gsm} onText={(v) => setAsk({ ...ask, gsm: v })} /><Button type="button" disabled={!ask.fabric || !ask.gsm} onClick={() => suggest(true)}>Suggest count</Button><datalist id="yarn-fabrics">{['Single jersey', '1x1 rib', '2x1 rib', 'Interlock', 'Pique', 'Terry', 'Fleece'].map((x) => <option key={x} value={x} />)}</datalist></div>}
      {tipError && <p role="alert" className="fl-wide yb-late">{tipError}</p>}
      {wait ? <p className="fl-wide" role="status">Loading the yarn of this order</p> : <LineEditor counts={counts} lines={lines} onChange={(l) => { setLines(l); if (l.some((x, i) => x.countCode !== lines[i]?.countCode)) setSure(false); }} locked={locked} est={!!tip?.estimate} />}
      {!row && settle && <label className="fl-wide yb-sure"><input type="checkbox" required checked={sure} onChange={(e) => setSure(e.target.checked)} /> Count confirmed with knitting</label>}
      {returning ? <Field label="Reason for return" wide><Text required autoFocus value={back} maxLength={300} onText={setBack} /></Field> : <Field label="Remarks" wide><Text value={f.note} readOnly={locked} maxLength={300} onText={set('note')} /></Field>}
    </SidePanel>
  );
}

function PoPanel({ counts, reqs, onClose, onDone }: P & { counts: Row[]; reqs: Row[] }) {
  const [f, setF] = useState({ requisitionId: '', supplier: '', poNo: '', piNo: '', lcNo: '', lcDate: '', eta: '' });
  const [lines, setLines] = useState<LineDraft[]>([{ countCode: '', kg: '' }]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const pick = (id: string) => { set('requisitionId')(id); const r = reqs.find((x) => x.id === id); setLines(r ? r.lines.map((l: Row) => ({ countCode: l.countCode, kg: String(l.kg) })) : [{ countCode: '', kg: '' }]); };
  return (
    <SidePanel title="Yarn purchase order" onClose={onClose} onSave={async () => { await post('/yarn/purchase-orders', { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), supplier: f.supplier, poNo: f.poNo, lines: cleanLines(lines) }); return onDone(`PO ${f.poNo} saved`); }}>
      <Field label="Requisition" wide><Pick value={f.requisitionId} onText={pick} empty="Without requisition" options={reqs.map((r) => [r.id, `${r.reqNo} · ${r.jobNo || r.styleNo || r.buyerName || 'Stock'} · ${kg(r.totalKg)} kg`])} /></Field>
      <Field label="PO no."><Text required value={f.poNo} maxLength={40} onText={set('poNo')} /></Field>
      <Field label="Supplier"><Choice list="SUPPLIER_YARN" required value={f.supplier} maxLength={60} onText={set('supplier')} /></Field>
      <Field label="PI no."><Text value={f.piNo} onText={set('piNo')} /></Field>
      <Field label="ETA"><Text type="date" value={f.eta} onText={set('eta')} /></Field>
      <Field label="LC no."><Text value={f.lcNo} onText={set('lcNo')} /></Field>
      <Field label="LC date"><Text type="date" value={f.lcDate} onText={set('lcDate')} /></Field>
      <LineEditor counts={counts} lines={lines} onChange={setLines} />
    </SidePanel>
  );
}

function PipePanel({ row, can, onClose, onDone }: P & { row: Row; can: boolean }) {
  const [status, setStatus] = useState(row.status); const [eta, setEta] = useState(day(row.eta));
  return (
    <SidePanel title={`PO ${row.poNo}`} onClose={onClose} onSave={!can ? undefined : async () => { await post(`/yarn/pipeline/${row.id}`, { status, eta: eta || undefined }, 'PATCH'); return onDone(`PO ${row.poNo} updated`); }}>
      <Facts rows={[['Yarn', row.countCode], ['Supplier', row.supplier], ['Ordered', `${kg(row.orderedKg)} kg`], ['Received', `${kg(row.receivedKg)} kg`], ['Balance', `${kg(row.balanceKg)} kg`], ['PI', row.piNo], ['LC', row.lcNo], ['ETA', !can && row.eta ? fmtDate(day(row.eta)) : ''], ['Status', can ? '' : statusText(PIPE, row.state)]]} />
      {can && <><Field label="Status"><Pick value={status} onText={setStatus} options={['ORDERED', 'LC_OPENED', 'SHIPPED', 'IN_TRANSIT', 'AT_PORT', 'CANCELLED'].map((k) => [k, PIPE[k][0]] as [string, string])} /></Field>
      <Field label="ETA"><Text type="date" value={eta} onText={setEta} /></Field></>}
    </SidePanel>
  );
}

function ReceivePanel({ pipe, onClose, onDone }: P & { pipe: Row[] }) {
  const [p, setP] = useState<Row | null>(null); const [ref] = useState(newId);
  const [f, setF] = useState({ date: todayDhaka(), yarnDesc: '', lotNo: '', lpNo: '', location: '', invoiceNo: '', challanNo: '', bags: '', cones: '', kg: '', qcStatus: 'PENDING' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <SidePanel title="Receive yarn" onClose={onClose} disabled={!p} onSave={async () => {
      const { bags, cones, kg: q, ...rest } = f;
      const r = await post('/yarn/receipts', { ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v)), purchaseLineId: p!.id, kg: N(q), bags: bags ? N(bags) : undefined, cones: cones ? N(cones) : undefined, clientRef: ref });
      return onDone(`${r.grnNo || r.receipt?.grnNo}: ${kg(q)} kg received`);
    }}>
      <LinePicker label="Purchase order" rows={pipe} value={p} onPick={(r) => { setP(r); if (r) set('yarnDesc')(r.countCode); }} id={(r) => r.id} text={(r) => `${r.poNo} · ${r.countCode}`} sub={(r) => `${r.supplier} · ${kg(r.balanceKg)} kg to come`} />
      {p && <>
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        <Field label="Received (kg)"><Num required value={f.kg} onText={set('kg')} /></Field>
        <Field label="Yarn description" wide><Text required maxLength={160} value={f.yarnDesc} onText={set('yarnDesc')} /></Field>
        <Field label="Lot no."><Text required maxLength={40} value={f.lotNo} onText={set('lotNo')} /></Field>
        <Field label="LP no."><Text value={f.lpNo} onText={set('lpNo')} /></Field>
        <Field label="Challan no."><Text value={f.challanNo} onText={set('challanNo')} /></Field>
        <Field label="Invoice no."><Text value={f.invoiceNo} onText={set('invoiceNo')} /></Field>
        <Field label="Bags"><Num step={1} value={f.bags} onText={set('bags')} /></Field>
        <Field label="Cones"><Num step={1} value={f.cones} onText={set('cones')} /></Field>
        <Field label="Location"><Text value={f.location} onText={set('location')} /></Field>
        <Field label="QC"><Pick value={f.qcStatus} onText={set('qcStatus')} options={QC_OPTIONS} /></Field>
      </>}
    </SidePanel>
  );
}

function IssuePanel({ lots, lines, initial, onClose, onDone }: P & { lots: Lot[]; lines: KnitRow[]; initial?: KnitRow }) {
  const [l, setL] = useState<Lot | null>(null), [k, setK] = useState<KnitRow | null>(null), [ref] = useState(newId);
  const [f, setF] = useState({ date: todayDhaka(), jobCode: '', colour: '', party: 'NFL Knitting', programNo: '', kg: '', bags: '', challanNo: '' });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const pick = (r: KnitRow | null) => { setK(r); if (r) setF((x) => ({ ...x, jobCode: r.jobNo, colour: r.colour, programNo: r.programNo || r.outside?.programNo || x.programNo, party: r.mode === 'IN_HOUSE' ? 'NFL Knitting' : r.outside?.factory || '' })); };
  const first = useRef(false); useEffect(() => { if (initial && !first.current) { first.current = true; pick(initial); } }, [initial]);
  // The lot written in the program first, then the count of the program, the oldest first.
  const passed = useMemo(() => lots.filter((x) => x.qcStatus === 'PASSED').sort((a, b) => Number(b.lotNo === k?.yarnLot) - Number(a.lotNo === k?.yarnLot) || Number(b.countCode === k?.countCode) - Number(a.countCode === k?.countCode) || (a.receivedAt || '').localeCompare(b.receivedAt || '')), [lots, k]);
  const choose = (x: Lot | null) => { setL(x); if (x && k) set('kg')(String(Math.min(x.balanceKg, k.yarnNeedKg))); }, other = !!(l && k?.countCode && l.countCode && k.countCode !== l.countCode);
  return (
    <SidePanel title="Issue yarn" onClose={onClose} disabled={!l} onSave={async () => {
      const r = await post('/yarn/issues', { lotId: l!.id, knitLineId: k?.id, jobCode: f.jobCode, colour: f.colour || undefined, party: f.party, programNo: f.programNo, date: f.date, kg: N(f.kg), bags: f.bags ? N(f.bags) : undefined, challanNo: f.challanNo || undefined, clientRef: ref });
      return onDone(`${r.issueNo || r.issue?.issueNo}: ${kg(f.kg)} kg issued`);
    }}>
      <LinePicker label="Knitting program" rows={lines} value={k} id={(r) => r.id} text={(r) => `${r.jobNo} · ${r.colour}`} sub={(r) => `${r.fabric} · ${r.countCode || r.yarnCount || 'no count'} · ${kg(r.yarnNeedKg)} kg to give`} onPick={pick} />
      {k && <Facts rows={[['To knit', `${kg(k.reqKg)} kg`], ['Yarn issued', `${kg(k.yarnIssuedKg)} kg`], ['To issue', `${kg(k.yarnNeedKg)} kg`], ['Program lot', k.yarnLot], ['Start', k.start && fmtDate(k.start)]]} />}
      <LinePicker key={k?.id || 'any'} label="Lot" rows={passed} value={l} onPick={choose} id={(r) => r.id} text={(r) => `${r.yarnDesc} · ${r.lotNo}`} sub={(r) => `${r.countCode || 'no count'} · ${kg(r.balanceKg)} kg${r.location ? ` · ${r.location}` : ''}`} />
      {l && <>
        {other && <div className="fl-wide" style={{ color: 'var(--nos-mid)', fontSize: 13, fontWeight: 600 }}>The program asks for {k!.countCode}, this lot is {l.countCode}</div>}
        <Field label="Job no."><Text required maxLength={60} value={f.jobCode} readOnly={!!k} onText={set('jobCode')} /></Field>
        <Field label="Colour"><Text value={f.colour} readOnly={!!k} onText={set('colour')} /></Field>
        <Field label="Issued to"><Choice list="SUPPLIER_KNITTING" used={IN_HOUSE} required maxLength={60} value={f.party} onText={set('party')} /></Field>
        <Field label="Program no."><Text required maxLength={40} value={f.programNo} onText={set('programNo')} /></Field>
        <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field>
        <Field label="Issue (kg)"><Num required max={l.balanceKg} value={f.kg} onText={set('kg')} /></Field>
        <Field label="Bags"><Num step={1} value={f.bags} onText={set('bags')} /></Field>
        <Field label="Challan no."><Text value={f.challanNo} onText={set('challanNo')} /></Field>
      </>}
    </SidePanel>
  );
}

function LotPanel({ row, outside, can, onClose, onDone }: P & { row: Lot; outside: Outside[]; can: YarnData['can'] }) {
  const from = outside.map((o, i) => [String(i), `${o.party} · ${o.jobNo || 'no job'} · ${kg(o.kg)} kg`] as [string, string]), [counted, setCounted] = useState({ kg: '', reason: '' });
  const [qc, setQc] = useState<string>(row.qcStatus); const [dead, setDead] = useState(row.deadAction || ''); const [note, setNote] = useState('');
  const [ret, setRet] = useState({ from: '0', kg: '', reason: '' });
  const saved = useRef<string[]>([]), sentQc = useRef(''), sentDead = useRef(''), sentReturn = useRef(false); const [ref] = useState(newId);
  return (
    <SidePanel title={`Lot ${row.lotNo}`} onClose={() => (saved.current.length ? onDone(`Lot ${row.lotNo}: ${saved.current.join(', ')}`) : onClose())} onSave={!can.qc && !can.store ? undefined : async () => {
      const said = saved.current; // a second try after an error sends only what is not saved yet
      try {
        if (qc !== (sentQc.current || row.qcStatus)) { await post(`/yarn/lots/${row.id}/qc`, { qcStatus: qc }, 'PATCH'); sentQc.current = qc; said.push(`QC ${QC[qc][0].toLowerCase()}`); }
        if (dead && `${dead}|${note}` !== (sentDead.current || `${row.deadAction || ''}|`)) { await post(`/yarn/lots/${row.id}/dead-action`, { action: dead, note: note || undefined }, 'PUT'); sentDead.current = `${dead}|${note}`; if (!said.includes('action saved')) said.push('action saved'); }
        if (N(ret.kg) > 0 && !sentReturn.current) { const o = outside[Number(ret.from)]; await post('/yarn/returns', { lotId: row.id, party: o.party, jobCode: o.jobNo || undefined, knitLineId: o.lineId || undefined, date: todayDhaka(), kg: N(ret.kg), reason: ret.reason || undefined, clientRef: ref }); sentReturn.current = true; said.push(`${kg(ret.kg)} kg returned`); }
        if (counted.kg !== '') { await post(`/yarn/lots/${row.id}/count`, { kg: N(counted.kg), reason: counted.reason }); said.push(`stock is ${kg(counted.kg)} kg`); }
      } catch (e: any) { throw new Error(said.length ? `Saved: ${said.join(', ')}. Not saved: ${e.message}` : e.message); }
      if (!said.length) throw new Error('Nothing changed');
      return onDone(`Lot ${row.lotNo}: ${said.join(', ')}`);
    }}>
      <Facts rows={[['Yarn', row.yarnDesc], ['Stock', `${kg(row.balanceKg)} kg`], ['Supplier', row.supplier], ['LP no.', row.lpNo], ['LC', row.lcNo], ['Location', row.location], ['Received', row.receivedAt && fmtDate(row.receivedAt)], ['Idle', row.idleDays === null ? '' : `${row.idleDays} days`]]} />
      <Field label="QC"><Pick value={qc} disabled={!can.qc} onText={setQc} options={QC_OPTIONS} /></Field>
      {can.store && row.idleClass !== 'ACTIVE' && <><Field label="Slow stock action"><Pick value={dead} onText={setDead} empty="Select" options={DEAD} /></Field><Field label="Remarks" wide><Text value={note} onText={setNote} /></Field></>}
      {can.store && <><h3 className="fb-h fl-wide">Stock count</h3>
        <Field label="Counted (kg)"><Num value={counted.kg} onText={(v) => setCounted({ ...counted, kg: v })} /></Field><Field label="Why it is different"><Text required={counted.kg !== ''} maxLength={200} value={counted.reason} onText={(reason) => setCounted({ ...counted, reason })} /></Field></>}
      {can.store && from.length > 0 && <>
        <h3 className="fb-h fl-wide">Return to store</h3>
        <Field label="From"><Pick value={ret.from} onText={(v) => setRet({ ...ret, from: v })} options={from} /></Field>
        <Field label="Return (kg)"><Num value={ret.kg} onText={(v) => setRet({ ...ret, kg: v })} /></Field>
        <Field label="Reason" wide><Text value={ret.reason} onText={(reason) => setRet({ ...ret, reason })} /></Field>
      </>}
    </SidePanel>
  );
}

function YarnImport({ onClose, onDone }: P) {
  const [asOf, setAsOf] = useState(todayDhaka()); const [book, setBook] = useState<Awaited<ReturnType<typeof readYarnBook>> | null>(null); const [bad, setBad] = useState('');
  const asked = useRef(0);
  const pick = async (file?: File) => { const n = ++asked.current; setBook(null); setBad(''); if (!file) return; try { const b = await readYarnBook(file); if (n === asked.current) setBook(b); } catch (e: any) { if (n === asked.current) setBad(e.message); } };
  return (
    <SidePanel title="Import yarn stock" onClose={onClose} disabled={!book} saveLabel={book ? `Save ${kg(book.lots.length)} lots` : 'Save'} extra={<Button type="button" onClick={yarnTemplate}>Blank sheet</Button>} onSave={async () => { const r = await post('/yarn/import', { asOf, counts: book!.counts, lots: book!.lots }); return onDone(`${kg(r.lotsWithOpening)} lots and ${kg(r.counts)} counts saved${r.known ? `. ${kg(r.known)} lots were already here and stay as they are` : ''}`); }}>
      <Field label="Stock date"><Text type="date" required max={todayDhaka()} value={asOf} onText={setAsOf} /></Field>
      <Field label="File" wide><input className="fl-input" type="file" accept=".xlsx,.xls" onChange={(e) => pick(e.target.files?.[0])} /></Field>
      {bad && <div className="fl-wide" style={{ color: 'var(--nos-balance)', fontSize: 13 }}>{bad}</div>}
      {book && <Facts rows={[['Lots', kg(book.lots.length)], ['Stock', `${kg(book.lots.reduce((s, l) => s + l.closingKg, 0))} kg`], ['Counts with MOQ', kg(book.counts.length)], ['Lots without a count', kg(book.lots.filter((l) => !l.countCode).length)]]} />}
    </SidePanel>
  );
}
