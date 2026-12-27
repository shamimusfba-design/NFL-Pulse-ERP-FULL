'use client';
import React from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { NowStatus } from '../planning/NowStatus';
import { Badge, Card } from '../ui';

type Row = Record<string, any>;
type Col = [head: string, cell: (r: Row) => React.ReactNode, total?: React.ReactNode];
const add = (l: Row[], k: string): number => l.reduce((a, r) => a + (Number(r[k]) || 0), 0), num = (v: unknown) => (Number(v) ? fmtNum(Math.round(Number(v))) : ''), empty = (v: unknown) => v === '' || v === null || v === undefined || v === false;

/** A column that has nothing in any row is left out. */
function Table({ rows, cols, total }: { rows: Row[]; cols: Col[]; /** the totals row also stands under a single row */ total?: boolean }) {
  const shown = cols.filter(([, cell]) => rows.some((r) => !empty(cell(r)))), sums = (total || rows.length > 1) && shown.some((c) => c[2] !== undefined);
  return <div className="fl-scroll" data-no-export=""><table className="mg-table js-table"><thead><tr>{shown.map(([h]) => <th key={h}>{label(h)}</th>)}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{shown.map(([h, cell]) => <td key={h}>{cell(r)}</td>)}</tr>)}</tbody>{sums && <tfoot><tr>{shown.map((c, i) => <td key={c[0]}>{c[2] ?? (i ? '' : label('Total'))}</td>)}</tr></tfoot>}</table></div>;
}

/** What the order is: quantity and shipment, buyer and style, fabric, colours and POs. How far the work is stands under Order completion. */
export default function JobSummary({ job: j, ship }: { job: Row; /** the factory's own ship date, by style */ ship: (styleId: string) => Row | null | undefined }) {
  let last = '';
  return <>{j.styles.map((s: Row) => {
    const colours: Row[] = s.production, packed = add(colours, 'PACK'), shipped = add(colours, 'SHIP'), left = Math.max(0, s.qty - shipped), own = ship(s.id), pos: Row[] = s.purchaseOrders.filter((p: Row) => p.poNumber && !/^IMPORT/.test(p.poNumber)), sizes = [...new Set<string>(s.sizes.map((x: Row) => x.size))];
    /** An imported job without colours has one line for all of them: that is no colour. */
    const ordered = colours.filter((r) => r.orderQty > 0 && !/^all colou?rs?$/i.test(r.color)), rest = s.qty - add(ordered, 'orderQty');
    const key = JSON.stringify(s.fabrics), again = key === last; last = key;
    const figures: [string, React.ReactNode, string?][] = [['Order qty', <>{fmtNum(s.qty)} <small>pcs</small></>], ['Packed', <>{fmtNum(packed)} <small>pcs</small></>], ['Shipped', <>{fmtNum(shipped)} <small>pcs</small></>, shipped > 0 ? 't-done' : ''], ['Balance to ship', <>{fmtNum(left)} <small>pcs</small></>, left > 0 && s.daysLeft < 0 ? 't-late' : ''], ['Ship date (CCD)', s.ccd ? <>{fmtDate(s.ccd)} {left > 0 && <small className={s.daysLeft < 0 ? 't-late' : 't-mid'}>{s.daysLeft < 0 ? `${-s.daysLeft} days passed` : `${s.daysLeft} days left`}</small>}</> : '']];
    const facts: [string, React.ReactNode][] = [
      ['Buyer', j.buyer], ['Brand', s.brand && s.brand !== j.buyer && s.brand], ['Style', s.styleNo], ['Item', s.item], ['Season', s.season], ['Collection', s.collection], ['Merchandiser', j.merchandiser], ['Factory', `${j.factory} (${j.factoryCode})`],
      ['PO', pos.length ? (pos.length > 3 ? fmtNum(pos.length) : pos.map((p) => p.poNumber).join(', ')) : 'Not entered'], ['Colours', ordered.length || ''], ['Print / embroidery', [s.printEmb || 'None', s.printEmbDesc].filter(Boolean).join(', ')], ['SMV', s.smv], ['PO received', s.poReceived && fmtDate(s.poReceived)], ['Confirmed', j.confirmedAt && fmtDate(j.confirmedAt)],
      ['Factory ship date', own && !own.cancelled && own.date && `${fmtDate(own.date)}${own.reason ? `, ${own.reason}` : ''}`], ['Sewing line', s.line && `${s.line.name} · ${fmtDate(s.line.start)} to ${fmtDate(s.line.finish)}`], ['Trims', s.trims && s.trims.items ? `${s.trims.inHouse} of ${s.trims.items} in-house` : ''],
      ['Present Status', s.now.length ? <NowStatus job={{ now: s.now, orderQty: s.qty } as any} made={Object.fromEntries(['CUT', 'PRINT_SEND', 'PRINT_RECEIVE', 'EMB_SEND', 'EMB_RECEIVE', 'INPUT', 'SEW', 'FINISH', 'PACK', 'SHIP'].map((p) => [p, add(colours, p)]))} /> : ''],
    ];
    return <React.Fragment key={s.id}>
      <Card title={j.styles.length > 1 ? `Order · ${s.styleNo}` : 'Order'}>
        <div className="js-figs">{figures.filter(([, v]) => v).map(([k, v, c]) => <div key={k}><span>{label(k)}</span><b className={c}>{v}</b></div>)}</div>
        <div className="js-order">{(s.imageUrl || s.backImageUrl) && <div className="js-pic">{[s.imageUrl, s.backImageUrl].filter(Boolean).map((u: string) => <img key={u} src={u} alt="" />)}</div>}<dl className="js-facts">{facts.filter(([, v]) => !empty(v)).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd>{v}</dd></div>)}</dl></div>
      </Card>
      {s.fabrics.length > 0 && !again && <Card title="Fabric"><Table rows={s.fabrics} cols={[['Part', (r) => r.part], ['Fabric type', (r) => r.fabric], ['Composition', (r) => r.composition], ['Yarn composition', (r) => r.yarn], ['GSM', (r) => r.gsm], ['Dia', (r) => r.dia], ['Colours', (r) => r.colours || ''], ['Required (kg)', (r) => num(r.kg), num(add(s.fabrics, 'kg'))]]} /></Card>}
      <Card title="Order quantity by colour and size" action={!sizes.length ? <Badge tone="mid">Sizes not entered</Badge> : undefined}>{ordered.length > 0 ? <Table total rows={ordered} cols={[['Colour', (r) => r.color], ...sizes.map((z): Col => [z, (r) => num(add(s.sizes.filter((x: Row) => x.color === r.color && x.size === z), 'qty')), num(add(s.sizes.filter((x: Row) => x.size === z), 'qty'))]), ['Total', (r) => num(r.orderQty), num(add(ordered, 'orderQty'))]]} /> : <p>Colours not entered</p>}{rest > 0 && ordered.length > 0 && <p className="mg-note">{fmtNum(rest)} pcs of the order without a colour</p>}</Card>
      {pos.length > 0 && <Card title="Purchase orders"><Table rows={pos} cols={[['PO no.', (r) => r.poNumber], ['Destination', (r) => r.destination], ['Pcs', (r) => num(r.qty), num(add(pos, 'qty'))], ['Ship date', (r) => r.ccd && fmtDate(r.ccd)]]} /></Card>}
    </React.Fragment>;
  })}</>;
}
