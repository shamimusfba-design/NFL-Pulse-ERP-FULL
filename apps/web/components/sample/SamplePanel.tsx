'use client';
import { TypePick } from './TypePick';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { buyerName } from '../../lib/buyer';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { useList } from '../../lib/list-store';
import { Alert, Button, Choice } from '../ui';
import { Facts, Field, N, Num, Pick, post, SidePanel, Status, statusText, Text } from '../fabric/kit';
import { todayDhaka, StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { QuotaCheck, SampleRoom, useSubBrands } from '../quota/QuotaCheck';
import { Files } from './Files';
import { BACK, defaultRounds, KIND, LAB_DIP, newestSheet, SampleRow, STAGE, STATE, TNA, TRIMS } from './sample';
import { MAKE_STAGES } from './schedule';
import { stageFrom, Track } from '../../lib/sample-track';
import { TrackFields } from './TrackFields';
import './sample.css';

type P = { onClose: () => void; onDone: (text: string, row: SampleRow, close?: boolean) => unknown };
const base = '/merch/samples';
const ACTOR: Record<string, keyof SampleRow['can']> = { design: 'make', send: 'make', plan: 'plan', order: 'merch', answer: 'merch', decide: 'merch', link: 'merch' };
const Area = ({ value, onText, ...p }: { value: string; onText: (v: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'>) => <textarea {...p} className="fl-input sm-text" value={value} onChange={(e) => onText(e.target.value)} />;

/** New or changed style from the buyer's tech pack. */
export function StyleForm({ row, onClose, onDone }: P & { row?: SampleRow }) {
  const [buyers, setBuyers] = useState<{ id: string; name: string }[]>(row ? [{ id: row.buyerId, name: row.buyer }] : []), [staff, setStaff] = useState<{ id: string; name: string }[]>([]), [mr, setMr] = useState(row?.merchandiserId || '');
  useEffect(() => { api('/masters/buyers').then((l) => Array.isArray(l) && setBuyers(l)).catch(() => null); api('/merch/bulk/merchandisers').then((m) => m?.canAssign && setStaff(m.users)).catch(() => null); }, []);
  const [f, setF] = useState({ buyerId: row?.buyerId || '', subBrand: row?.subBrand || '', styleNo: row?.styleNo || '', styleName: row?.styleName || '', season: row?.season || '', techPackDate: row ? row.techPackDate || '' : todayDhaka(), requiredDate: row?.requiredDate || '', start: '' });
  const [rounds, setRounds] = useState<string[]>(row?.rounds || ['Proto', 'SMS']), [touched, setTouched] = useState(false);
  // A new style starts with the samples its buyer asks for; the chips change them for this style.
  const buyerOf = (id: string) => buyers.find((b) => b.id === id)?.name, pickBuyer = (id: string) => { setF((x) => ({ ...x, buyerId: id })); if (!row && !touched) setRounds(defaultRounds(buyerOf(id))); };
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const fixed = Boolean(row?.styleId), brands = useSubBrands(), own = brands.filter((l) => l.buyers.includes(buyerName(buyers.find((b) => b.id === f.buyerId)?.name))).map((l) => l.name);
  const save = async () => { const body = { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), rounds }; let r: SampleRow = await post(row ? `${base}/${row.id}` : base, body, row ? 'PUT' : 'POST'); if (mr && mr !== r.merchandiserId) r = await post(`${base}/${r.id}/merchandiser`, { merchandiserId: mr }, 'PUT'); onDone(`${f.styleNo} saved`, r); };
  return (
    <SidePanel title={row ? `Edit ${row.styleNo}` : 'New tech pack'} onClose={onClose} onSave={save}>
      <Field label="Buyer"><Pick required disabled={fixed} value={f.buyerId} onText={pickBuyer} empty="Select" options={buyers.map((b) => [b.id, b.name])} /></Field>
      <Field label="Sub-brand">{own.length ? <Pick required value={f.subBrand} onText={set('subBrand')} empty="Select" options={f.subBrand && !own.includes(f.subBrand) ? [f.subBrand, ...own] : own} /> : <Text value={f.subBrand} maxLength={120} onText={set('subBrand')} />}</Field>
      <Field label="Style no."><Text required readOnly={fixed} value={f.styleNo} maxLength={60} onText={set('styleNo')} /></Field>
      <Field label="Season"><Text value={f.season} maxLength={40} onText={set('season')} /></Field>
      <Field label="Style name" wide><Text value={f.styleName} maxLength={120} onText={set('styleName')} /></Field>
      {!row && <Field label="Started as"><Pick value={f.start} onText={set('start')} empty="Not set" options={[['DEVELOPMENT', 'Development'], ['OFFER', 'Offer']]} /></Field>}
      <Field label="Tech pack received"><Text type="date" max={todayDhaka()} value={f.techPackDate} onText={set('techPackDate')} /></Field>
      <Field label="Samples due"><Text type="date" value={f.requiredDate} onText={set('requiredDate')} /></Field>
      {staff.length > 0 && <Field label="Merchandiser"><Pick value={mr} onText={setMr} empty={row ? 'Not given' : 'Me'} options={staff.map((u) => [u.id, u.name])} /></Field>}
      <div className="fl-f fl-wide">Samples of this style
        <div className="fl-chips">{['Proto', 'SMS', 'Fit'].map((k) => <button type="button" key={k} disabled={fixed && k !== 'Fit'} aria-pressed={rounds.includes(k)} onClick={() => { setTouched(true); setRounds(rounds.includes(k) ? rounds.filter((x) => x !== k) : [...rounds, k]); }}>{KIND[k]}</button>)}<button type="button" disabled aria-pressed>PP</button></div>
      </div>
    </SidePanel>
  );
}

/** One style: its samples so far, its papers and only the step that is due now. */
export function SamplePanel({ row, onClose, onDone, onEdit, onReload }: P & { row: SampleRow; onEdit?: () => void; onReload: () => unknown }) {
  const sheet = newestSheet(row), today = todayDhaka(), kind = row.kind || '', name = KIND[kind] || '';
  // The buyer may still ask for the salesman sample again while the order is being decided.
  const [mode, setMode] = useState<'' | 'drop' | 'return' | 'again' | 'back' | 'follow' | 'progress' | 'send'>('');
  const due = { DESIGN: 'design', DECISION: 'decide', WAITING_PO: 'link' }[row.stage] ?? ({ TO_ORDER: 'order', REVISE: 'order', RETURNED: 'order', PLANNING: 'plan', MAKING: 'send', WITH_BUYER: 'answer' }[row.state || ''] || '');
  // Only the form this user may save is shown.
  const room = row.state === 'MAKING' && row.can.room && !!sheet, sewn = room && sheet!.sewnQty >= sheet!.qty;
  const act = mode || (room && !sewn ? 'progress' : row.can[ACTOR[due]] ? due : '');
  const orderKind = mode === 'again' ? 'SMS' : kind;
  const [types, setTypes] = useState(''), orderTypes = types || (row.state === 'RETURNED' && sheet?.kind) || orderKind;
  const last = sheet || [...row.sheets].reverse()[0] || null, resend = row.state === 'RETURNED' ? sheet : null;
  const [track, setTrack] = useState<Track>(sheet?.track || {});
  const places = useList('SAMPLE_PLACE', [sheet?.place]);
  const [f, setF] = useState<Record<string, string>>({ date: today, qty: row.state === 'MAKING' ? String(sheet?.qty || '') : '', requiredDate: resend?.requiredDate || '', planned: sheet?.requiredDate || '', instructions: resend?.instructions || '', note: act === 'progress' || room ? sheet?.makeNote || '' : '', stage: sheet?.makeStage || '', sewnQty: String(sheet?.sewnQty || ''), sewnOn: sheet?.sewnOn || '', place: sheet?.place || 'Sample room', delayReason: sheet?.delayReason || '', reason: '', labDip: last?.labDipStatus || 'NOT_STARTED', trims: last?.trimsStatus || 'NOT_STARTED', fob: last?.fob ? String(last.fob) : '', designer: row.designer || '', reference: '' });
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const [colors, setColors] = useState(last?.colors.length ? last.colors.map((c) => ({ color: c.color, qty: String(c.qty) })) : [{ color: '', qty: '' }]);
  const [fabric, setFabric] = useState<string[][]>(last?.fabric?.length ? last.fabric : [['', '', '', '']]);
  const [dates, setDates] = useState<Record<string, { s: string; e: string }>>({});
  const [answer, setAnswer] = useState<'APPROVED' | 'REVISE'>('APPROVED');
  const [job, setJob] = useState<StyleHit | null>(null);
  const [yarn, setYarn] = useState([{ countCode: '', kg: '' }]);
  const needsFabric = orderKind !== 'Proto';
  const [why, setWhy] = useState(''), [quotaOk, setQuotaOk] = useState(false), brand = useSubBrands().find((l) => l.name === row.subBrand);

  const send = async (text: string, path: string, body: unknown) => onDone(`${row.styleNo}: ${text}`, await post(`${base}/${row.id}/${path}`, body));
  const viaSheet = async (text: string, path: string, body: unknown, method = 'POST') => { await post(`/merch/sample/sheets/${sheet!.id}${path}`, body, method); onDone(`${row.styleNo}: ${text}`, await onReload() as SampleRow); };
  const forms: Record<string, [label: string, save: () => Promise<unknown>]> = {
    design: ['Design done', () => send('design done', 'design', { date: f.date, designer: f.designer || undefined })],
    order: [`Order ${orderTypes} sample`, () => {
      const c = colors.filter((x) => x.color.trim()).map((x) => ({ color: x.color.trim(), qty: N(x.qty) })), fb = fabric.filter((x) => x[0].trim() || x[1].trim());
      if (!c.length || c.some((x) => !(x.qty > 0))) throw new Error('Every colour needs a quantity');
      if (needsFabric && fabric.some((x) => (x[2] || x[3]) && !x[0].trim() && !x[1].trim())) throw new Error('Every fabric with kg needs a name');
      const body = { requiredDate: f.requiredDate, instructions: f.instructions || undefined, colors: c, ...(needsFabric ? { fabric: fb } : {}) };
      return resend ? viaSheet('sent again to Sample Planning', '', { ...body, buyerName: row.buyer, subBrand: row.subBrand || undefined, styleNo: row.styleNo, styleName: row.styleName || undefined, sampleTypes: orderTypes.split(' + ') }, 'PUT') : send('sample ordered', 'orders', { ...body, kind: orderKind, withPp: orderTypes.includes('PP') && orderKind === 'Fit' || undefined });
    }],
    plan: ['Approve dates', () => viaSheet('dates approved', '/tna', { activities: Object.fromEntries(Object.entries(dates).filter(([, d]) => d.s && d.e)), plannedDelivery: f.planned, quotaReason: why || undefined })],
    return: ['Return', () => viaSheet('returned', '/return', { reason: f.note })],
    send: ['Sent to buyer', () => send('sent to buyer', 'send', { date: f.date, qty: N(f.qty), reference: f.reference || undefined })],
    answer: ['Save answer', () => send(answer === 'APPROVED' ? 'approved by buyer' : 'to make again', 'result', { result: answer, date: f.date, comments: f.note || undefined })],
    decide: ['Buyer orders it', () => send('ordered by buyer', 'decision', { decision: 'ORDER', date: f.date, qty: N(f.qty) || undefined, note: f.note || undefined })],
    drop: ['Drop style', () => send('dropped', 'decision', { decision: 'DROP', date: f.date, note: f.note })],
    link: ['Join job', () => { if (!job) throw new Error('Select the job'); return send(`joined to job ${job.jobNo}`, 'link', { styleId: job.styleId }); }],
  };
  forms.progress = ['Save', () => send(f.stage === 'Sewing ok' ? 'sewing done' : 'progress saved', 'progress', { stage: f.stage, sewnQty: f.sewnQty === '' ? undefined : N(f.sewnQty), sewnOn: f.sewnOn || undefined, place: f.place || undefined, delayReason: f.delayReason || undefined, note: f.note || undefined, track })];
  forms.back = ['Take back', () => send(`${BACK[row.back || '']} taken back`, 'back', { reason: f.reason })];
  forms.follow = ['Save', async () => {
    const y = yarn.filter((x) => x.countCode.trim() || x.kg); if (y.some((x) => !x.countCode.trim() || !(N(x.kg) > 0))) throw new Error('Every yarn needs a count and kg');
    const change = { ...(f.labDip !== last!.labDipStatus ? { labDipStatus: f.labDip } : {}), ...(f.trims !== last!.trimsStatus ? { trimsStatus: f.trims } : {}), ...(N(f.fob) > 0 && N(f.fob) !== last!.fob ? { fob: N(f.fob) } : {}) };
    if (!y.length && !Object.keys(change).length) throw new Error('Nothing is changed');
    if (Object.keys(change).length) await post(`/merch/sample/sheets/${last!.id}/follow`, change, 'PATCH');
    if (y.length) await post(`/merch/sample/sheets/${last!.id}/yarn`, { lines: y.map((x) => ({ countCode: x.countCode.trim(), kg: N(x.kg) })) });
    onDone(`${row.styleNo}: follow-up saved`, await onReload() as SampleRow);
  }];
  forms.again = forms.order;
  const now = forms[act], canDrop = row.can.merch && !row.styleId && row.stage !== 'DROPPED';
  const extra = <>
    {mode && <Button type="button" onClick={() => setMode('')}>Back</Button>}
    {!mode && onEdit && row.can.merch && row.stage !== 'APPROVED' && <Button type="button" onClick={onEdit}>Edit</Button>}
    {!mode && act === 'plan' && <Button type="button" onClick={() => setMode('return')}>Return</Button>}
    {!mode && act === 'decide' && row.rounds.includes('SMS') && <Button type="button" onClick={() => setMode('again')}>Sample again</Button>}
    {!mode && act === 'progress' && <Button type="button" onClick={() => setMode('send')}>Send to buyer</Button>}
    {!mode && act === 'send' && room && <Button type="button" onClick={() => setMode('progress')}>Progress</Button>}
    {!mode && last && row.can.merch && row.stage !== 'DROPPED' && <Button type="button" onClick={() => setMode('follow')}>Follow-up</Button>}
    {!mode && row.back && <Button type="button" onClick={() => setMode('back')}>Take back</Button>}
    {!mode && canDrop && <Button type="button" onClick={() => setMode('drop')}>Drop</Button>}
  </>;
  const DateField = <Field label="Date"><Text type="date" required max={today} value={f.date} onText={set('date')} /></Field>;

  return (
    <div className="sm-panel"><SidePanel title={`${row.buyer} · ${row.styleNo}`} onClose={onClose} onSave={now?.[1]} saveLabel={now?.[0]} disabled={act === 'plan' && !quotaOk} tone={['drop', 'return', 'back'].includes(act) ? 'danger' : 'primary'} extra={extra}>
      <Facts rows={[['Stage', <Status key="s" map={STAGE} value={row.stage} />], [name ? `${name} sample` : '', row.state && <Status key="t" map={STATE} value={row.state} />], ['Merchandiser', row.merchandiser], ['Style name', row.styleName], ['Season', row.season], ['Tech pack', row.techPackDate && fmtDate(row.techPackDate)], ['Design done', row.designDoneAt && `${fmtDate(row.designDoneAt)}${row.designer ? ` · ${row.designer}` : ''}`], ['Job', row.jobNo && displayJobNo(row.jobNo, row.buyer)], ['Order', row.orderQty ?? row.decisionQty ? `${fmtNum(row.orderQty ?? row.decisionQty!)} pcs` : null], ['Note', row.decisionNote], ['PP sample skipped', row.ppWaived], ['Lab dip', last && last.labDipStatus !== 'NOT_STARTED' && statusText(LAB_DIP, last.labDipStatus)], ['Trims', last && last.trimsStatus !== 'NOT_STARTED' && statusText(TRIMS, last.trimsStatus)], ['Yarn', last && last.yarnReqStatus !== 'NOT_STARTED' && 'Requested'], ['Price', last?.fob && `$${last.fob.toFixed(2)}`]].map(([k, v]) => [k, v || null] as [string, React.ReactNode])} />

      {act === 'design' && <><h3 className="sm-sec">Design</h3>{DateField}<Field label="Designer"><Text value={f.designer} maxLength={80} onText={set('designer')} /></Field></>}
      {(act === 'order' || act === 'again') && <>
        <h3 className="sm-sec">{orderTypes} sample order</h3>
        {orderKind === 'Fit' && <TypePick only={['Fit', 'PP']} value={orderTypes} onText={setTypes} />}
        {brand && !resend && <SampleRoom line={brand} kind={orderKind} />}
        {resend?.returnReason && <div className="fl-wide"><Alert tone="warn">{resend.returnReason}</Alert></div>}
        <Field label="Needed by"><Text type="date" required min={today} value={f.requiredDate} onText={set('requiredDate')} /></Field>
        <div className="sm-lines">
          {colors.map((c, i) => <div className="r c" key={i}><Choice list="COLOUR" cell aria-label="Colour" placeholder="Colour" value={c.color} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, color: v } : x)))} /><Num aria-label="Pcs" placeholder="Pcs" step="1" value={c.qty} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, qty: v } : x)))} /></div>)}
          <span><Button type="button" size="sm" onClick={() => setColors([...colors, { color: '', qty: '' }])}>+ Colour</Button></span>
        </div>
        {needsFabric && <div className="sm-lines">
          {fabric.map((r, i) => <div className="r f" key={i}>{['Part', 'Fabric', 'Knit kg', 'Dye kg'].map((h, k) => { const p = { 'aria-label': h, placeholder: h, value: r[k] || '', onText: (v: string) => setFabric(fabric.map((x, j) => (j === i ? x.map((y, m) => (m === k ? v : y)) : x))) }; return k < 2 ? <Text key={h} {...p} /> : <Num key={h} {...p} />; })}</div>)}
          <span><Button type="button" size="sm" onClick={() => setFabric([...fabric, ['', '', '', '']])}>+ Fabric</Button></span>
        </div>}
        <Field label="Instructions" wide><Area value={f.instructions} maxLength={1000} onText={set('instructions')} /></Field>
      </>}
      {act === 'plan' && sheet && <>
        <div className="fl-wide"><QuotaCheck of="sheet" id={sheet.id} reason={why} onReason={setWhy} onState={setQuotaOk} /></div>
        <h3 className="sm-sec">Sample dates</h3>
        <div className="sm-lines">{TNA.map((k) => <div className="r t" key={k}><span>{k}</span>{(['s', 'e'] as const).map((x) => <Text key={x} type="date" required={k === 'Sewing'} aria-label={`${k} ${x === 's' ? 'start' : 'finish'}`} min={x === 'e' ? dates[k]?.s : undefined} value={dates[k]?.[x] || ''} onText={(v) => setDates({ ...dates, [k]: { s: dates[k]?.s || '', e: dates[k]?.e || '', [x]: v } })} />)}</div>)}</div>
        <Field label="Delivery"><Text type="date" required value={f.planned} onText={set('planned')} /></Field>
      </>}
      {act === 'return' && <Field label="Reason" wide><Area autoFocus required value={f.note} maxLength={500} onText={set('note')} /></Field>}
      {act === 'progress' && sheet && <>
        <h3 className="sm-sec">{name} sample in the sample room</h3>
        <Field label="Status"><Pick value={f.stage} onText={(v) => setF((x) => ({ ...x, stage: v, sewnQty: v === 'Sewing ok' && !N(x.sewnQty) ? String(sheet.qty) : x.sewnQty }))} options={MAKE_STAGES} /></Field><Field label="Place"><Pick value={f.place} onText={set('place')} options={places} /></Field>
        <Field label={`Sewn, of ${fmtNum(sheet.qty)} pcs`}><Num step="1" max={sheet.qty} value={f.sewnQty} onText={set('sewnQty')} /></Field><Field label="Sewn on"><Text type="date" max={today} value={f.sewnOn} onText={set('sewnOn')} /></Field>
        <Field label="Delay reason"><Choice list="SAMPLE_DELAY" maxLength={80} value={f.delayReason} onText={set('delayReason')} /></Field><Field label="Note"><Text maxLength={300} value={f.note} onText={set('note')} /></Field>
        <TrackFields track={track} finish={null} today={today} onChange={(t) => { setTrack(t); setF((x) => ({ ...x, stage: stageFrom(t, x.stage) })); }} />
      </>}
      {act === 'back' && <><h3 className="sm-sec">Take back: {BACK[row.back || '']}</h3><Field label="Reason" wide><Text autoFocus required value={f.reason} maxLength={300} onText={set('reason')} /></Field></>}
      {act === 'follow' && last && <>
        <h3 className="sm-sec">Follow-up of the {KIND[last.kind] || last.kind} sample</h3>
        <Field label="Lab dip"><Pick value={f.labDip} onText={set('labDip')} options={Object.entries(LAB_DIP).map(([k, v]) => [k, v[0]])} /></Field><Field label="Trims"><Pick value={f.trims} onText={set('trims')} options={Object.entries(TRIMS).map(([k, v]) => [k, v[0]])} /></Field>
        <Field label="Price, $ per pc"><Num value={f.fob} onText={set('fob')} /></Field>
        {last.yarnReqStatus === 'NOT_STARTED' && <div className="sm-lines"><b className="sm-lab">Yarn needed</b>
          {yarn.map((c, i) => <div className="r c" key={i}><Text aria-label="Yarn count" placeholder="Count, such as 30/1 Combed" value={c.countCode} onText={(v) => setYarn(yarn.map((x, j) => (j === i ? { ...x, countCode: v } : x)))} /><Num aria-label="Yarn kg" placeholder="Kg" value={c.kg} onText={(v) => setYarn(yarn.map((x, j) => (j === i ? { ...x, kg: v } : x)))} /></div>)}
          <span><Button type="button" size="sm" onClick={() => setYarn([...yarn, { countCode: '', kg: '' }])}>+ Yarn</Button></span></div>}
      </>}
      {act === 'send' && <><h3 className="sm-sec">Send {name} sample</h3>{DateField}<Field label="Pcs"><Num required step="1" min={1} value={f.qty} onText={set('qty')} /></Field><Field label="Courier / AWB no." wide><Text value={f.reference} maxLength={80} onText={set('reference')} /></Field></>}
      {act === 'answer' && <>
        <h3 className="sm-sec">Buyer&apos;s answer</h3>
        <div className="fl-chips fl-wide">{([['APPROVED', 'Approved'], ['REVISE', 'Remake']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={answer === k} onClick={() => setAnswer(k)}>{l}</button>)}</div>
        {DateField}<Field label="Comments" wide><Area required={answer === 'REVISE'} value={f.note} maxLength={2000} onText={set('note')} /></Field>
      </>}
      {act === 'decide' && <><h3 className="sm-sec">Buyer&apos;s decision</h3>{DateField}<Field label="Order (pcs)"><Num step="1" value={f.qty} onText={set('qty')} /></Field><Field label="Note" wide><Text value={f.note} maxLength={500} onText={set('note')} /></Field></>}
      {act === 'drop' && <><h3 className="sm-sec">Drop style</h3>{DateField}<Field label="Reason" wide><Text autoFocus required value={f.note} maxLength={500} onText={set('note')} /></Field></>}
      {act === 'link' && <><h3 className="sm-sec">PO entered under another style no.?</h3><StylePicker value={job} onChange={setJob} /></>}

      <h3 className="sm-sec">Files</h3>
      <Files files={row.files} owner={{ sampleStyleId: row.id }} readOnly={!row.can.file} onChange={onReload} />
      {row.sheets.length > 0 && <><h3 className="sm-sec">Samples</h3><div className="sm-rounds">{[...row.sheets].reverse().map((s) => (
        <div className="sm-round" key={s.id}>
          <div><b>{KIND[s.kind] || s.kind}{s.round > 1 ? ` ${s.round}` : ''} · {fmtNum(s.qty)} pcs</b><Status map={STATE} value={s.result || (s.sentAt ? 'WITH_BUYER' : s.status === 'APPROVED' ? 'MAKING' : s.status === 'RETURNED' ? 'RETURNED' : 'PLANNING')} /></div>
          <p>{[s.sheetNo, s.colors.map((c) => `${c.color} ${c.qty}`).join(', '), s.requiredDate && `needed ${fmtDate(s.requiredDate)}`, s.plannedDelivery && `planned ${fmtDate(s.plannedDelivery)}`, s.status === 'APPROVED' && !s.sentAt && `${s.makeStage}${s.sewnQty ? `, ${fmtNum(s.sewnQty)} sewn` : ''}`, s.sentAt && `sent ${fmtDate(s.sentAt)}${s.sentRef ? ` (${s.sentRef})` : ''}`].filter(Boolean).join(' · ')}</p>
          {s.comments && <p>{s.comments}</p>}
        </div>))}</div></>}
    </SidePanel></div>
  );
}
