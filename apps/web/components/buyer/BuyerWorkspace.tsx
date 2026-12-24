'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, refreshSession, signOut } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Facts, Kpis, LoadError, SidePanel, Status, statusText, Tabs, Tools, useLists } from '../fabric/kit';
import { PagePath } from '../PagePath';
import { Button, DataGrid, GridColumn, SkeletonTable } from '../ui';
import './buyer.css';

type Step = 'CUT' | 'SEW' | 'FINISH' | 'PACK' | 'SHIP';
type Order = {
  id: string; buyer: string; jobNo: string; styleNo: string; item: string | null; orderQty: number; shipDate: string | null; stage: string; done: Record<Step, number>;
  pos: { poNumber: string | null; qty: number; shipDate: string | null; destination: string | null }[]; colors: { color: string; qty: number; sizes: { size: string; qty: number }[] }[];
};
const STEPS: [Step, string][] = [['CUT', 'Cut'], ['SEW', 'Sewn'], ['FINISH', 'Finished'], ['PACK', 'Packed'], ['SHIP', 'Shipped']];
const STAGE: Record<string, [string, 'blue' | 'green' | 'amber' | null]> = {
  NOT_STARTED: ['In preparation', null], CUTTING: ['Cutting', 'blue'], SEWING: ['Sewing', 'blue'], FINISHING: ['Finishing', 'blue'], PACKING: ['Packing', 'amber'], PART_SHIPPED: ['Part shipped', 'amber'], SHIPPED: ['Shipped', 'green'],
};
const pct = (o: Order, s: Step) => (o.orderQty ? Math.min(100, Math.round((o.done[s] / o.orderQty) * 100)) : 0);

/** The whole ERP for a buyer: its own orders, read only. */
export default function BuyerWorkspace() {
  const { data, ready, error, load } = useLists({ mine: '/buyer/orders' });
  const [name, setName] = useState(''); const [open, setOpen] = useState<Order | null>(null); const [tab, setTab] = useState<'OPEN' | 'SHIPPED' | 'ALL'>('OPEN');
  useEffect(() => {
    // Only for buyers: staff go to their own home page.
    api('/auth/me').then((d: any) => { if (d?.user && !d.user.roles.includes('BUYER')) window.location.replace('/'); setName(d?.user?.name || ''); }).catch(() => {});
    const timer = setInterval(refreshSession, 10 * 60 * 1000); return () => clearInterval(timer);
  }, []);
  const orders: Order[] = data.mine?.orders || [];
  const rows = orders.filter((o) => tab === 'ALL' || (o.stage === 'SHIPPED') === (tab === 'SHIPPED'));
  const several = new Set(orders.map((o) => o.buyer)).size > 1;
  const sum = (f: (o: Order) => number) => orders.reduce((t, o) => t + f(o), 0);
  const columns = useMemo<GridColumn<Order>[]>(() => [
    { key: 'styleNo', header: 'Style', width: 130, value: (o) => o.styleNo },
    { key: 'jobNo', header: 'Job', width: 120, value: (o) => o.jobNo },
    ...(several ? [{ key: 'buyer', header: 'Brand', width: 110, value: (o: Order) => o.buyer }] : []),
    { key: 'item', header: 'Item', width: 200, value: (o) => o.item || '' },
    { key: 'po', header: 'PO', width: 150, value: (o) => o.pos.map((p) => p.poNumber).filter(Boolean).join(', ') },
    { key: 'orderQty', header: 'Order pcs', width: 105, align: 'right', value: (o) => o.orderQty, render: (o) => fmtNum(o.orderQty) },
    { key: 'shipDate', header: 'Ship date', width: 105, value: (o) => o.shipDate || '', render: (o) => fmtDate(o.shipDate) },
    { key: 'stage', header: 'Status', width: 130, value: (o) => statusText(STAGE, o.stage), render: (o) => <Status map={STAGE} value={o.stage} /> },
    ...STEPS.map(([s, label]) => ({ key: s, header: label, width: 100, align: 'right' as const, value: (o: Order) => o.done[s], render: (o: Order) => fmtNum(o.done[s]) })),
  ], [several]);
  return (
    <main className="by-page">
      <header className="by-head">
        <img src="/branding/northern-fashions-logo.jpg" alt="" />
        <div><PagePath section={several ? null : orders[0] ? { name: orders[0].buyer } : null} /><h1>My Orders</h1></div>
        <span>{name}</span><Button onClick={signOut}>Sign out</Button>
      </header>
      <LoadError error={error} retry={load} />
      {!ready ? !error && <SkeletonTable rows={8} /> : <div className="fl-page">
        <Kpis items={[
          { label: 'Orders', value: orders.length, tone: 'blue' },
          { label: 'Order quantity', value: sum((o) => o.orderQty), unit: 'pcs', tone: 'blue' },
          { label: 'Sewn', value: sum((o) => o.done.SEW), unit: 'pcs', tone: 'amber' },
          { label: 'Packed', value: sum((o) => o.done.PACK), unit: 'pcs', tone: 'amber' },
          { label: 'Shipped', value: sum((o) => o.done.SHIP), unit: 'pcs', tone: 'green' },
        ]} />
        <Tools><Tabs value={tab} onChange={setTab} items={[['OPEN', 'Running', orders.filter((o) => o.stage !== 'SHIPPED').length], ['SHIPPED', 'Shipped', orders.filter((o) => o.stage === 'SHIPPED').length], ['ALL', 'All', orders.length]]} /></Tools>
        <DataGrid storageKey="buyer-orders" exportName="orders" rows={rows} columns={columns} rowKey={(o) => o.id} frozenColumns={1} onRowClick={setOpen} emptyText="No orders" />
      </div>}
      {open && <SidePanel title={`${open.styleNo} · ${open.jobNo}`} onClose={() => setOpen(null)}>
        <Facts rows={[['Item', open.item], ['Order', `${fmtNum(open.orderQty)} pcs`], ['Ship date', fmtDate(open.shipDate)], ['Status', <Status key="s" map={STAGE} value={open.stage} />]]} />
        <div className="by-steps fl-wide">{STEPS.map(([s, label]) => <div key={s}><span>{label}</span><i><em style={{ width: `${pct(open, s)}%` }} /></i><b>{fmtNum(open.done[s])} pcs</b><small>{pct(open, s)}%</small></div>)}</div>
        {open.pos.length > 0 && <table className="fl-hours fl-wide by-table"><thead><tr><th>PO</th><th>Destination</th><th>Pcs</th><th>Ship date</th></tr></thead><tbody>{open.pos.map((p, i) => <tr key={i}><td>{p.poNumber}</td><td>{p.destination}</td><td>{fmtNum(p.qty)}</td><td>{fmtDate(p.shipDate)}</td></tr>)}</tbody></table>}
        {open.colors.length > 0 && <table className="fl-hours fl-wide by-table"><thead><tr><th>Colour</th><th>Sizes</th><th>Pcs</th></tr></thead><tbody>{open.colors.map((c) => <tr key={c.color}><td>{c.color}</td><td>{c.sizes.map((s) => `${s.size} ${fmtNum(s.qty)}`).join(' · ')}</td><td>{fmtNum(c.qty)}</td></tr>)}</tbody></table>}
      </SidePanel>}
    </main>
  );
}
