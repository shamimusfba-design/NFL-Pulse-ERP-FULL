'use client';
import React, { useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Alert, Button } from '../ui';
import { Facts, Field, N, Num, Pick, post, SidePanel, Status, Text } from '../fabric/kit';
import { todayDhaka, StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { Files } from './Files';
import { KIND, newestSheet, SampleRow, STAGE, STATE, TNA } from './sample';
import './sample.css';

type P = { onClose: () => void; onDone: (text: string, row: SampleRow, close?: boolean) => unknown };
const base = '/merch/samples';
const ACTOR: Record<string, keyof SampleRow['can']> = { design: 'make', send: 'make', plan: 'plan', order: 'merch', answer: 'merch', decide: 'merch', link: 'merch' };
const Area = ({ value, onText, ...p }: { value: string; onText: (v: string) => void } & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'>) => <textarea {...p} className="fl-input sm-text" value={value} onChange={(e) => onText(e.target.value)} />;

/** New or changed style from the buyer's tech pack. */
export function StyleForm({ row, buyers, onClose, onDone }: P & { row?: SampleRow; buyers: { id: string; name: string }[] }) {
  const [f, setF] = useState({ buyerId: row?.buyerId || '', subBrand: row?.subBrand || '', styleNo: row?.styleNo || '', styleName: row?.styleName || '', season: row?.season || '', techPackDate: row ? row.techPackDate || '' : todayDhaka(), requiredDate: row?.requiredDate || '' });
  const [rounds, setRounds] = useState<string[]>(row?.rounds || ['Proto', 'SMS']);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const fixed = Boolean(row?.styleId);
  const save = async () => { const body = { ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)), rounds }; onDone(`${f.styleNo} saved`, await post(row ? `${base}/${row.id}` : base, body, row ? 'PUT' : 'POST')); };
  return (
    <SidePanel title={row ? `Edit ${row.styleNo}` : 'New tech pack'} onClose={onClose} onSave={save}>
      <Field label="Buyer"><Pick required disabled={fixed} value={f.buyerId} onText={set('buyerId')} empty="Select" options={buyers.map((b) => [b.id, b.name])} /></Field>
      <Field label="Line / sub-brand"><Text value={f.subBrand} maxLength={60} onText={set('subBrand')} /></Field>
      <Field label="Style no."><Text required readOnly={fixed} value={f.styleNo} maxLength={60} onText={set('styleNo')} /></Field>
      <Field label="Season"><Text value={f.season} maxLength={40} onText={set('season')} /></Field>
      <Field label="Style name" wide><Text value={f.styleName} maxLength={120} onText={set('styleName')} /></Field>
      <Field label="Tech pack received"><Text type="date" max={todayDhaka()} value={f.techPackDate} onText={set('techPackDate')} /></Field>
      <Field label="Samples due"><Text type="date" value={f.requiredDate} onText={set('requiredDate')} /></Field>
      <div className="fl-f fl-wide">Samples before the order
        <div className="fl-chips">{['Proto', 'SMS'].map((k) => <button type="button" key={k} disabled={fixed} aria-pressed={rounds.includes(k)} onClick={() => setRounds(rounds.includes(k) ? rounds.filter((x) => x !== k) : [...rounds, k])}>{KIND[k]}</button>)}</div>
      </div>
    </SidePanel>
  );
}

/** One style: its samples so far, its papers and only the step that is due now. */
export function SamplePanel({ row, onClose, onDone, onEdit, onReload }: P & { row: SampleRow; onEdit?: () => void; onReload: () => unknown }) {
  const sheet = newestSheet(row), today = todayDhaka(), kind = row.kind || '', name = KIND[kind] || '';
  // The buyer may still ask for the salesman sample again while the order is being decided.
  const [mode, setMode] = useState<'' | 'drop' | 'return' | 'again'>('');
  const due = { DESIGN: 'design', DECISION: 'decide', WAITING_PO: 'link' }[row.stage] ?? ({ TO_ORDER: 'order', REVISE: 'order', RETURNED: 'order', PLANNING: 'plan', MAKING: 'send', WITH_BUYER: 'answer' }[row.state || ''] || '');
  // Only the form this user may save is shown.
  const act = mode || (row.can[ACTOR[due]] ? due : '');
  const orderKind = mode === 'again' ? 'SMS' : kind;
  const last = sheet || [...row.sheets].reverse()[0] || null, resend = row.state === 'RETURNED' ? sheet : null;
  const [f, setF] = useState<Record<string, string>>({ date: today, qty: act === 'send' ? String(sheet?.qty || '') : '', requiredDate: resend?.requiredDate || '', planned: sheet?.requiredDate || '', instructions: resend?.instructions || '', note: '', designer: row.designer || '', reference: '' });
  const set = (k: string) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const [colors, setColors] = useState(last?.colors.length ? last.colors.map((c) => ({ color: c.color, qty: String(c.qty) })) : [{ color: '', qty: '' }]);
  const [fabric, setFabric] = useState<string[][]>(last?.fabric?.length ? last.fabric : [['', '', '', '']]);
  const [dates, setDates] = useState<Record<string, { s: string; e: string }>>({});
  const [answer, setAnswer] = useState<'APPROVED' | 'REVISE'>('APPROVED');
  const [job, setJob] = useState<StyleHit | null>(null);
  const needsFabric = orderKind !== 'Proto';

  const send = async (text: string, path: string, body: unknown) => onDone(`${row.styleNo}: ${text}`, await post(`${base}/${row.id}/${path}`, body));
  const viaSheet = async (text: string, path: string, body: unknown, method = 'POST') => { await post(`/merch/sample/sheets/${sheet!.id}${path}`, body, method); onDone(`${row.styleNo}: ${text}`, await onReload() as SampleRow); };
  const forms: Record<string, [label: string, save: () => Promise<unknown>]> = {
    design: ['Design done', () => send('design done', 'design', { date: f.date, designer: f.designer || undefined })],
    order: [`Order ${KIND[orderKind]} sample`, () => {
      const c = colors.filter((x) => x.color.trim()).map((x) => ({ color: x.color.trim(), qty: N(x.qty) })), fb = fabric.filter((x) => x[0].trim() || x[1].trim());
      if (!c.length || c.some((x) => !(x.qty > 0))) throw new Error('Every colour needs a quantity');
      if (needsFabric && fabric.some((x) => (x[2] || x[3]) && !x[0].trim() && !x[1].trim())) throw new Error('Every fabric with kg needs a name');
      const body = { requiredDate: f.requiredDate, instructions: f.instructions || undefined, colors: c, ...(needsFabric ? { fabric: fb } : {}) };
      return resend ? viaSheet('sent again to Sample Planning', '', { ...body, buyerName: row.buyer, subBrand: row.subBrand || undefined, styleNo: row.styleNo, styleName: row.styleName || undefined, sampleTypes: [orderKind] }, 'PUT') : send('sample ordered', 'orders', { ...body, kind: orderKind });
    }],
    plan: ['Approve dates', () => viaSheet('dates approved', '/tna', { activities: Object.fromEntries(Object.entries(dates).filter(([, d]) => d.s && d.e)), plannedDelivery: f.planned })],
    return: ['Return', () => viaSheet('returned', '/return', { reason: f.note })],
    send: ['Sent to buyer', () => send('sent to buyer', 'send', { date: f.date, qty: N(f.qty), reference: f.reference || undefined })],
    answer: ['Save answer', () => send(answer === 'APPROVED' ? 'approved by buyer' : 'to make again', 'result', { result: answer, date: f.date, comments: f.note || undefined })],
    decide: ['Buyer orders it', () => send('ordered by buyer', 'decision', { decision: 'ORDER', date: f.date, qty: N(f.qty) || undefined, note: f.note || undefined })],
    drop: ['Drop style', () => send('dropped', 'decision', { decision: 'DROP', date: f.date, note: f.note })],
    link: ['Join job', () => { if (!job) throw new Error('Select the job'); return send(`joined to job ${job.jobNo}`, 'link', { styleId: job.styleId }); }],
  };
  forms.again = forms.order;
  const now = forms[act], canDrop = row.can.merch && !row.styleId && row.stage !== 'DROPPED';
  const extra = <>
    {mode && <Button type="button" onClick={() => setMode('')}>Back</Button>}
    {!mode && onEdit && row.can.merch && row.stage !== 'APPROVED' && <Button type="button" onClick={onEdit}>Edit</Button>}
    {!mode && act === 'plan' && <Button type="button" onClick={() => setMode('return')}>Return</Button>}
    {!mode && act === 'decide' && row.rounds.includes('SMS') && <Button type="button" onClick={() => setMode('again')}>Sample again</Button>}
    {!mode && canDrop && <Button type="button" onClick={() => setMode('drop')}>Drop</Button>}
  </>;
  const DateField = <Field label="Date"><Text type="date" required max={today} value={f.date} onText={set('date')} /></Field>;

  return (
    <div className="sm-panel"><SidePanel title={`${row.buyer} · ${row.styleNo}`} onClose={onClose} onSave={now?.[1]} saveLabel={now?.[0]} tone={['drop', 'return'].includes(act) ? 'danger' : 'primary'} extra={extra}>
      <Facts rows={[['Stage', <Status key="s" map={STAGE} value={row.stage} />], [name ? `${name} sample` : '', row.state && <Status key="t" map={STATE} value={row.state} />], ['Style name', row.styleName], ['Season', row.season], ['Tech pack', row.techPackDate && fmtDate(row.techPackDate)], ['Design done', row.designDoneAt && `${fmtDate(row.designDoneAt)}${row.designer ? ` · ${row.designer}` : ''}`], ['Job', row.jobNo && displayJobNo(row.jobNo, row.buyer)], ['Order', row.orderQty ?? row.decisionQty ? `${fmtNum(row.orderQty ?? row.decisionQty!)} pcs` : null], ['Note', row.decisionNote], ['PP sample skipped', row.ppWaived]]} />

      {act === 'design' && <><h3 className="sm-sec">Design</h3>{DateField}<Field label="Designer"><Text value={f.designer} maxLength={80} onText={set('designer')} /></Field></>}
      {(act === 'order' || act === 'again') && <>
        <h3 className="sm-sec">{KIND[orderKind]} sample order</h3>
        {resend?.returnReason && <div className="fl-wide"><Alert tone="warn">{resend.returnReason}</Alert></div>}
        <Field label="Needed by"><Text type="date" required min={today} value={f.requiredDate} onText={set('requiredDate')} /></Field>
        <div className="sm-lines">
          {colors.map((c, i) => <div className="r c" key={i}><Text aria-label="Colour" placeholder="Colour" value={c.color} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, color: v } : x)))} /><Num aria-label="Pcs" placeholder="Pcs" step="1" value={c.qty} onText={(v) => setColors(colors.map((x, j) => (j === i ? { ...x, qty: v } : x)))} /></div>)}
          <span><Button type="button" size="sm" onClick={() => setColors([...colors, { color: '', qty: '' }])}>+ Colour</Button></span>
        </div>
        {needsFabric && <div className="sm-lines">
          {fabric.map((r, i) => <div className="r f" key={i}>{['Part', 'Fabric', 'Knit kg', 'Dye kg'].map((h, k) => { const p = { 'aria-label': h, placeholder: h, value: r[k] || '', onText: (v: string) => setFabric(fabric.map((x, j) => (j === i ? x.map((y, m) => (m === k ? v : y)) : x))) }; return k < 2 ? <Text key={h} {...p} /> : <Num key={h} {...p} />; })}</div>)}
          <span><Button type="button" size="sm" onClick={() => setFabric([...fabric, ['', '', '', '']])}>+ Fabric</Button></span>
        </div>}
        <Field label="Instructions" wide><Area value={f.instructions} maxLength={1000} onText={set('instructions')} /></Field>
      </>}
      {act === 'plan' && sheet && <>
        <h3 className="sm-sec">Sample dates</h3>
        <div className="sm-lines">{TNA.map((k) => <div className="r t" key={k}><span>{k}</span>{(['s', 'e'] as const).map((x) => <Text key={x} type="date" required={k === 'Sewing'} aria-label={`${k} ${x === 's' ? 'start' : 'finish'}`} min={x === 'e' ? dates[k]?.s : undefined} value={dates[k]?.[x] || ''} onText={(v) => setDates({ ...dates, [k]: { s: dates[k]?.s || '', e: dates[k]?.e || '', [x]: v } })} />)}</div>)}</div>
        <Field label="Delivery"><Text type="date" required value={f.planned} onText={set('planned')} /></Field>
      </>}
      {act === 'return' && <Field label="Reason" wide><Area autoFocus required value={f.note} maxLength={500} onText={set('note')} /></Field>}
      {act === 'send' && <><h3 className="sm-sec">Send {name} sample</h3>{DateField}<Field label="Pcs"><Num required step="1" min={1} value={f.qty} onText={set('qty')} /></Field><Field label="Courier / AWB no." wide><Text value={f.reference} maxLength={80} onText={set('reference')} /></Field></>}
      {act === 'answer' && <>
        <h3 className="sm-sec">Buyer&apos;s answer</h3>
        <div className="fl-chips fl-wide">{([['APPROVED', 'Approved'], ['REVISE', 'Make again']] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={answer === k} onClick={() => setAnswer(k)}>{l}</button>)}</div>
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
          <p>{[s.sheetNo, s.colors.map((c) => `${c.color} ${c.qty}`).join(', '), s.requiredDate && `needed ${fmtDate(s.requiredDate)}`, s.plannedDelivery && `planned ${fmtDate(s.plannedDelivery)}`, s.sentAt && `sent ${fmtDate(s.sentAt)}${s.sentRef ? ` (${s.sentRef})` : ''}`].filter(Boolean).join(' · ')}</p>
          {s.comments && <p>{s.comments}</p>}
        </div>))}</div></>}
    </SidePanel></div>
  );
}
