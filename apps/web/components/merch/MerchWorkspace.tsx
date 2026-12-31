'use client';
import { useScreenState } from '../../lib/screens';
import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import { pictureColumn } from '../sample/ItemPicture';
import { fmtDate, fmtNum } from '../../lib/format';
import { isShipped, MerchRow, Need, needs, trimsOf as trims } from '../../lib/merch';
import { Quick, QuickTone } from '../../lib/quick';
import { sum } from '../../lib/yarn';
import { Kpis, LoadError, Pick, post, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Badge, Button, DataGrid, GridColumn, SkeletonTable, useToast } from '../ui';
import { TnaPopup } from '../planning/TnaPopup';
import { nowColumn } from '../planning/NowStatus';
import { JobWorkflowPanel } from '../workflow/JobWorkflowPanel';
import { JobPanel, LAB_DIP, PACKING, PICTURE } from './JobPanel';
import { JobViews, jobText, TRIMS, useMerchFilter } from './parts';

const lab = (r: MerchRow) => (r.labDip.includes('/') ? `${r.labDip.replace('_APPROVED', '')} approved` : statusText(LAB_DIP, r.labDip));

/** The follow-up sheet of the jobs. `switcher`: shown as the Job list of the Order Tracking page. */
export function BulkJobs({ switcher }: { switcher?: boolean }) {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ jobs: '/merch/bulk/jobs?all=1', people: '/merch/bulk/merchandisers' });
  const [tab, setTab] = useScreenState<'mine' | 'all' | 'open'>('MerchWorkspace.BulkJobs.tab', 'all');
  const [open, setOpen] = useState<string | null>(null), [flow, setFlow] = useState<string | null>(null), [ta, setTa] = useState<string | null>(null), [person, setPerson] = useState('');
  const rows: MerchRow[] = data.jobs?.rows || [], people = data.people || { users: [], canAssign: false };
  const lists = useMemo(() => ({ all: rows, mine: rows.filter((r) => r.mine), open: rows.filter((r) => !r.merchandiser) }), [rows]);
  const today = todayDhaka(), f = useMerchFilter(lists[tab], today, true), shown = f.shown;
  const columns: GridColumn<MerchRow>[] = [
    { key: 'buyer', header: 'Buyer', width: 125, value: (r) => r.buyer }, { key: 'jobNo', header: 'Job', width: 115, value: (r) => jobText(r) },
    { key: 'ta', header: 'T&A', width: 80, value: (r) => (r.ta ? 'T&A' : 'No T&A'), render: (r) => (r.ta ? <Button size="sm" aria-label={`T&A of ${jobText(r)}`} onClick={(e) => { e.stopPropagation(); setTa(r.styleId); }}>T&A</Button> : null) },
    { key: 'styleNo', header: 'Style', width: 140, value: (r) => r.styleNo }, pictureColumn((r) => ({ image: r.image, item: r.itemDescription || r.item, styleNo: r.styleNo })), { key: 'item', header: 'Item', width: 170, value: (r) => r.itemDescription || r.item || '' },
    { key: 'merchandiser', header: 'Merchandiser', width: 135, value: (r) => r.merchandiser || '' }, { key: 'po', header: 'PO', width: 130, value: (r) => r.pos.join(', ') }, { key: 'qty', header: 'Order qty', width: 100, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty, render: (r) => fmtNum(r.qty) },
    { key: 'shipDate', header: 'CCD', width: 90, value: (r) => fmtDate(r.shipDate), render: (r) => <span style={r.shipDate && r.shipDate < today && !isShipped(r) ? { color: 'var(--nos-balance)', fontWeight: 600 } : undefined}>{fmtDate(r.shipDate)}</span> },
    nowColumn<MerchRow>((r) => r.made),
    { key: 'colors', header: 'Colours', width: 90, numeric: true, value: (r) => r.colors || null, render: (r) => (r.colors ? <span className={r.sized !== r.qty ? 'mj-bad' : undefined} title={r.sized !== r.qty ? `${fmtNum(r.sized)} of ${fmtNum(r.qty)} pcs` : undefined}>{r.colors}</span> : '') }, { key: 'labDip', header: 'Lab dip', width: 115, value: lab, render: (r) => (r.labDip.includes('/') ? <Badge tone="mid">{lab(r)}</Badge> : <Status map={LAB_DIP} value={r.labDip} />) },
    { key: 'trims', header: 'Trims', width: 115, value: (r) => statusText(TRIMS, trims(r)), render: (r) => <Status map={TRIMS} value={trims(r)} /> }, { key: 'packing', header: 'Packing list', width: 115, value: (r) => statusText(PACKING, r.packingList || 'NOT_STARTED'), render: (r) => <Status map={PACKING} value={r.packingList || 'NOT_STARTED'} /> },
    { key: 'picture', header: 'Picture', width: 105, value: (r) => statusText(PICTURE, r.picture), render: (r) => <Status map={PICTURE} value={r.picture} /> },
    { key: 'fob', header: 'FOB $', width: 80, numeric: true, decimals: 2, value: (r) => r.fob }, { key: 'orderValue', header: 'Order value $', width: 120, numeric: true, total: true, value: (r) => (r.orderValue === null ? null : Math.round(r.orderValue)), render: (r) => (r.orderValue === null ? '' : fmtNum(Math.round(r.orderValue))) },
  ];
  const assign = async (list: MerchRow[]) => { try { const r = await post('/merch/bulk/assign', { styleIds: list.map((x) => x.styleId), merchandiserId: person }, 'PUT'); toast(`${fmtNum(r.orders)} jobs given to ${r.merchandiser}`); load(); } catch (e: any) { toast(e.message, 'err'); } };
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  const ask = (key: Need, label: string, tone: QuickTone): Quick<MerchRow> => ({ key, label, tone, test: (r) => needs(r, key, today) });
  const quick: Quick<MerchRow>[] = [ask('passed', 'Ship date passed', 'red'), ask('near', 'Ship in 45 days, not in production', 'red'), ask('dip', 'Lab dip to approve', 'amber'), ask('trims', 'Trims to order', 'amber'), ask('size', 'Colour and size missing', 'red'), ask('fob', 'FOB missing', 'red')];
  const card = (label: string, need: Need, tone: 'amber' | 'red') => ({ label, value: shown.filter((r) => needs(r, need, today)).length, unit: 'jobs', tone });
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'Orders', value: sum(shown, (r) => r.qty), unit: `pcs · ${fmtNum(shown.length)} jobs`, tone: 'blue' }, card('Ship in 45 days, not in production', 'near', 'red'), card('Lab dip to approve', 'dip', 'amber'), card('Trims to order', 'trims', 'amber'), card('Colour and size missing', 'size', 'red'), card('FOB missing', 'fob', 'red'),
      ]} />
      <Tools>{switcher && <JobViews value="list" />}<Tabs value={tab} onChange={setTab} items={[['all', 'All jobs', lists.all.length], ['mine', 'My jobs', lists.mine.length], ['open', 'No merchandiser', lists.open.length]]} /><span className="spacer" />{people.canEdit && <Link className="nos-btn nos-btn-primary" href="/modules/order-entry">+ Order</Link>}</Tools>
      {f.bar}
      <DataGrid storageKey="merch-bulk" exportName="bulk-merchandising" rows={shown} columns={columns} rowKey={(r) => r.styleId} frozenColumns={2} quick={quick} emptyText="No jobs here" onRowClick={(r) => setOpen(r.styleId)}
        selectable={people.canAssign} bulkActions={(list) => <><Pick aria-label="Merchandiser" value={person} onText={setPerson} empty="Merchandiser" options={people.users.map((u: any) => [u.id, u.name])} /><Button size="sm" variant="primary" disabled={!person} onClick={() => assign(list)}>Assign jobs</Button></>} />
      {open && !flow && !ta && <JobPanel key={open} styleId={open} onClose={() => setOpen(null)} onChanged={(t) => { toast(t); load(); }} onWorkflow={() => setFlow(open)} onTa={() => setTa(open)} />}
      {ta && <TnaPopup key={ta} styleId={ta} onClose={() => setTa(null)} />}
      {flow && <JobWorkflowPanel merch key={flow} styleId={flow} onClose={() => setFlow(null)} onChanged={(t) => { toast(t); load(); }} />}
    </div>
  );
}
