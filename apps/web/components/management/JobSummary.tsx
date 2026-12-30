'use client';
import React, { useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import { NO_PICTURE, shrink, storePictures } from '../../lib/pictures';
import { byPo } from '../../lib/job-qty';
import { post } from '../fabric/kit';
import { shapeOf } from '../sample/ItemPicture';
import { NowStatus } from '../planning/NowStatus';
import { Badge, Card } from '../ui';
import { add, Col, day, empty, JobFiles, num, Papers, Row, Table } from './JobTable';

/** The garment itself, large and first. Without a picture the merchandiser adds it here. */
export function Picture({ style: s, can, onChange }: { style: Row; can: boolean; onChange: () => unknown }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), shown: string[] = [s.imageUrl, s.backImageUrl, s.bottomImageUrl].filter(Boolean);
  const take = async (file?: File) => { if (!file) return; setBusy(true); setError(''); try { const { front } = await storePictures({ front: await shrink(file) }); await post(`/orders/styles/${s.id}/pictures`, { front }, 'PATCH'); await onChange(); } catch (e: any) { setError(e.message || NO_PICTURE); } finally { setBusy(false); } };
  if (shown.length) return <div className="js-pic">{shown.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className={i ? 'is-small' : ''}><img src={u} alt={i ? '' : `${s.styleNo} ${s.item || ''}`} /></a>)}</div>;
  return <div className="js-pic"><div className="js-none"><svg viewBox="0 0 48 48" aria-hidden="true"><path d={shapeOf(s.item || '')} /></svg><span>No picture</span>{can && <label className="nos-btn nos-btn-secondary nos-btn-sm">{busy ? 'Uploading…' : 'Add picture'}<input type="file" hidden accept="image/*" disabled={busy} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} /></label>}{error && <small role="alert" className="t-late">{error}</small>}</div></div>;
}

/** What the order is: quantity and shipment, buyer and style, fabric, colours and POs. How far the work is stands under Order completion. */
export default function JobSummary({ job: j, ship, papers, reload }: { job: Row; /** the factory's own ship date, by style */ ship: (styleId: string) => Row | null | undefined; papers: (styleId: string) => Papers | undefined; reload: () => unknown }) {
  let last = '';
  return <>{j.styles.map((s: Row) => {
    const colours: Row[] = s.production, packed = add(colours, 'PACK'), shipped = add(colours, 'SHIP'), left = Math.max(0, s.qty - shipped), own = ship(s.id), pos: Row[] = s.purchaseOrders.filter((p: Row) => p.poNumber && !/^IMPORT/.test(p.poNumber)), sizes = [...new Set<string>([...s.sizes, ...pos.flatMap((p) => p.breakdowns || [])].map((x: Row) => x.size).filter((z) => z && z !== 'ALL'))], lines = byPo(pos as Parameters<typeof byPo>[0]), own1 = papers(s.id), /** one PO that has it all says the same as the table by colour */ same = pos.length === 1 && add(pos, 'qty') === s.qty && lines.some((l) => l.color);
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
        <div className="js-order"><Picture style={s} can={!!own1?.can.includes('ARTWORK')} onChange={reload} /><div className="js-main"><div className="js-figs">{figures.filter(([, v]) => v).map(([k, v, c]) => <div key={k}><span>{label(k)}</span><b className={c}>{v}</b></div>)}</div><dl className="js-facts">{facts.filter(([, v]) => !empty(v)).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd>{v}</dd></div>)}</dl></div></div>
      </Card>
      {!same && <Card title="Order quantity by colour and size" action={!sizes.length ? <Badge tone="mid">Sizes not entered</Badge> : undefined}>{ordered.length > 0 ? <Table total rows={ordered} cols={[['Colour', (r) => r.color], ...sizes.map((z): Col => [z, (r) => num(add(s.sizes.filter((x: Row) => x.color === r.color && x.size === z), 'qty')), num(add(s.sizes.filter((x: Row) => x.size === z), 'qty'))]), ['Total', (r) => num(r.orderQty), num(add(ordered, 'orderQty'))]]} /> : <p>Colours not entered</p>}{rest > 0 && ordered.length > 0 && <p className="mg-note">{fmtNum(rest)} pcs of the order without a colour</p>}</Card>}
      {lines.length > 0 && <Card title="Order quantity by PO, colour and size"><Table total rows={lines} cols={[['PO no.', (r) => r.po], ['Destination', (r) => r.destination], ['Ship date', (r) => day(r.ccd)], ['Colour', (r) => (r.sub ? label('Total') : r.color)], ...sizes.map((z): Col => [z, (r) => num(r.at[z]), num(lines.reduce((t, r) => t + (r.sub ? 0 : r.at[z] || 0), 0))]), ['Total', (r) => num(r.qty), num(add(pos, 'qty'))]]} /></Card>}
      {s.fabrics.length > 0 && !again && <Card title="Fabric"><Table rows={s.fabrics} cols={[['Part', (r) => r.part], ['Fabric type', (r) => r.fabric], ['Composition', (r) => r.composition], ['Yarn composition', (r) => r.yarn], ['GSM', (r) => r.gsm], ['Dia', (r) => r.dia], ['Colours', (r) => r.colours || ''], ['Required (kg)', (r) => num(r.kg), num(add(s.fabrics, 'kg'))]]} /></Card>}
      {own1 && <JobFiles papers={own1} title="Documents" />}
    </React.Fragment>;
  })}</>;
}
