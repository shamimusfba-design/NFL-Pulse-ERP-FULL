'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
import { buyerShortCode } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { addStyles, formTotal, formValue, fromFile, newPo, newStyle, poTotal, problems, setPerPo, StyleForm, styleUsed, toOrder } from '../../lib/order-entry';
import { Field, LoadError, N, Num, Pick, post, SidePanel, Tabs, Text, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { todayDhaka } from '../production/floor';
import { Alert, Button, Card, SkeletonTable } from '../ui';
import { PoTable, SizeTable } from './OrderParts';
import { hasSheet, PoSheetView, SheetPo } from './PoSheet';
import '../packing/packing.css';

type Source = { fileName: string; fileSha256?: string; parserFamily?: string; parserVersion?: string; warnings?: string[]; metadata?: any };
type Draft = { type: 'NEW' | 'REPEAT'; buyerId: string; merchandiserId: string; base: string; lot: string; styles: StyleForm[]; files: Source[] };
type Base = { base: string; buyer: string; nextLot: string };
const EMPTY = (): Draft => ({ type: 'NEW', buyerId: '', merchandiserId: '', base: '', lot: '', styles: [newStyle()], files: [] }), DRAFT = 'nos-order-draft', same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const saved = (): Draft => { try { const d = JSON.parse(localStorage.getItem(DRAFT) || ''); return Array.isArray(d?.styles) && d.styles.length && Array.isArray(d.files) ? { ...EMPTY(), ...d } : EMPTY(); } catch { return EMPTY(); } };

/** What the file says and the form has no box for. It is saved with the order. */
function FromFile({ s }: { s: StyleForm }) {
  const sheet = s.more?.metadata?.sheet, pos: SheetPo[] = s.pos.map((p, i) => { const off = Boolean(p.more?.deliveries && p.more.fileQty !== N(p.qty)); return { key: p.key, poNumber: p.poNumber || `PO ${i + 1}`, qty: N(p.qty), sheet: p.more?.metadata?.sheet, off, deliveries: off ? [] : p.more?.deliveries }; });
  if (!hasSheet(sheet, pos)) return null;
  const n = (k: number, one: string, more: string) => (k ? `${k} ${k === 1 ? one : more}` : ''), said = [n(sheet?.fabrics?.length || 0, 'fabric', 'fabrics'), n(sheet?.trims?.length || 0, 'label or trim', 'labels and trims'), n(pos.reduce((a, p) => a + (p.deliveries?.length || 0), 0), 'destination line', 'destination lines')].filter(Boolean).join(', ');
  return <details className="oe-sheet"><summary>Also in the file{said && `: ${said}`}</summary><PoSheetView sheet={sheet} pos={pos} /></details>;
}

export default function OrderEntry() { return <Shell title="Order Entry"><Page /></Shell>; }
function Page() {
  const { data, ready, error, load } = useLists({ buyers: '/masters/buyers', people: '/merch/bulk/merchandisers', bases: '/orders/repeat-bases', next: '/orders/job-sequence' });
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  return <Form buyers={data.buyers || []} people={data.people || { users: [] }} bases={data.bases || []} next={data.next || {}} reload={load} />;
}

/** One order: buyer, styles, POs and colour × size, typed or read from the buyer's file. What is typed stays in this browser until it is saved. */
function Form({ buyers, people, bases, next, reload }: { buyers: { id: string; name: string; code: string }[]; people: { users: { id: string; name: string }[]; canAssign: boolean; canEdit: boolean }; bases: Base[]; next: { nextJobNo?: number; lastJobNo?: number }; reload: () => void }) {
  const [d, setD] = useState<Draft>(saved), [busy, setBusy] = useState(''), [error, setError] = useState(''), [notes, setNotes] = useState<string[]>([]), [done, setDone] = useState<{ jobNo: string; styles: number; qty: number } | null>(null), [seq, setSeq] = useState(false), file = useRef<HTMLInputElement>(null);
  useEffect(() => { try { if (d.styles.some(styleUsed)) localStorage.setItem(DRAFT, JSON.stringify(d)); else localStorage.removeItem(DRAFT); } catch { /* a full browser store must not stop the entry */ } }, [d]);
  const set = (x: Partial<Draft>) => { setD((o) => ({ ...o, ...x })); setError(''); setDone(null); }, style = (i: number, x: Partial<StyleForm>) => set({ styles: d.styles.map((s, j) => (j === i ? { ...s, ...x } : s)) });
  const buyer = buyers.find((b) => b.id === d.buyerId), base = bases.find((b) => b.base === d.base.trim()), used = d.styles.filter(styleUsed), today = todayDhaka();
  const names = useMemo(() => buyers.map((b) => [b.id, buyers.some((o) => o.id !== b.id && same(o.name, b.name)) ? `${b.name} (${b.code})` : b.name] as [string, string]), [buyers]);
  const missing = [...(d.buyerId ? [] : ['Select the buyer']), ...(d.type === 'REPEAT' ? [!d.base.trim() && 'Enter the job that is repeated', d.base.trim() && !d.lot.trim() && 'Enter the lot'].filter(Boolean) as string[] : []), ...problems(d.styles)];
  const past = used.flatMap((s) => s.pos.filter((p) => p.ccd && p.ccd < today).map((p) => p.poNumber || s.styleNo));
  const jobNo = d.type === 'REPEAT' ? [d.base, d.lot].filter(Boolean).join(' ') : String(next.nextJobNo || '');

  const chooseBase = (v: string) => { const b = bases.find((x) => x.base === v.trim()), own = b && buyers.find((x) => same(x.name, b.buyer)); set({ base: v, ...(b ? { lot: b.nextLot, ...(own ? { buyerId: own.id } : {}) } : {}) }); };
  async function read(list: File[]) {
    setBusy('file'); setError(''); setDone(null);
    let styles = d.styles, files = d.files, buyerId = d.buyerId; const say: string[] = [];
    for (const f of list) {
      try {
        const form = new FormData(); form.append('file', f); if (buyer) form.append('buyerCode', buyer.name);
        const p = await api('/orders/import/preview', { method: 'POST', body: form });
        if (!Array.isArray(p?.styles)) throw new Error('The ERP server is not connected');
        if (!p.styles.length) throw new Error('No order found in this file');
        const r = addStyles(styles, fromFile(p)); styles = r.styles;
        files = [...files, { fileName: f.name, fileSha256: p.sourceMetadata?.fileSha256, parserFamily: p.parserFamily, parserVersion: p.parserVersion, warnings: p.warnings, metadata: p.sourceMetadata }];
        say.push(...(p.warnings || []).map((w: string) => `${f.name}: ${w}`), ...r.twice.map((x) => `${f.name}: PO ${x} is already here`));
        if (!buyerId) buyerId = buyers.find((b) => same(b.name, String(p.buyerCode || '')))?.id || '';
      } catch (e: any) { say.push(`${f.name}: ${e.message || 'could not be read'}`); }
    }
    set({ styles, files, buyerId }); setNotes(say); setBusy('');
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (busy || missing.length) return; setBusy('save'); setError('');
    try {
      const f = d.files, source = !f.length ? undefined : f.length === 1 ? f[0] : { fileName: f.map((x) => x.fileName).join(', ').slice(0, 300), parserFamily: f[0].parserFamily, parserVersion: f[0].parserVersion, warnings: f.flatMap((x) => x.warnings || []) };
      const { order } = await post('/orders', { buyerId: d.buyerId, ...(d.merchandiserId ? { merchandiserId: d.merchandiserId } : {}), jobType: d.type, ...(d.type === 'REPEAT' ? { repeatBaseJobNo: d.base.trim(), repeatLotNo: d.lot.trim() } : {}), styles: toOrder(d.styles), ...(source ? { source } : {}) });
      if (!order?.jobNo) throw new Error('The ERP server is not connected');
      setDone({ jobNo: order.jobNo, styles: used.length, qty: formTotal(used) }); setD({ ...EMPTY(), buyerId: d.buyerId, merchandiserId: d.merchandiserId }); setNotes([]); reload(); window.scrollTo({ top: 0 });
    } catch (err: any) { setError(err.message || 'Could not save'); } finally { setBusy(''); }
  }
  if (!people.canEdit) return <Alert tone="info">Orders are entered by merchandising.</Alert>;
  const value = formValue(used);
  return (
    <form className="fl-page" onSubmit={save}>
      {done && <Alert tone="info" action={<Link className="nos-btn nos-btn-secondary nos-btn-sm" href={`/jobs/${encodeURIComponent(done.jobNo)}`}>Open job</Link>}>{done.jobNo} saved: {fmtNum(done.qty)} pcs in {done.styles} {done.styles === 1 ? 'style' : 'styles'}. CAD and IE have their work.</Alert>}
      <Card>
        <div className="oe-head">
          <Tabs value={d.type} onChange={(type) => set({ type })} items={[['NEW', 'New job'], ['REPEAT', 'Repeat']]} />
          {d.type === 'REPEAT' && <><Field label="Job repeated"><Text list="oe-bases" inputMode="numeric" value={d.base} onText={chooseBase} /></Field><datalist id="oe-bases">{bases.slice(0, 400).map((b) => <option key={b.base} value={b.base}>{b.buyer}</option>)}</datalist><Field label="Lot"><Text value={d.lot} maxLength={6} placeholder="2nd" onText={(lot) => set({ lot })} /></Field></>}
          <Field label="Buyer"><Pick value={d.buyerId} onText={(buyerId) => set({ buyerId })} empty="Select" options={names} /></Field>
          {people.canAssign && <Field label="Merchandiser"><Pick value={d.merchandiserId} onText={(merchandiserId) => set({ merchandiserId })} empty="Give later" options={people.users.map((u) => [u.id, u.name])} /></Field>}
          <div className="oe-job"><small>Job no.</small><b>{buyer && jobNo ? `${buyerShortCode(buyer.code || buyer.name)} ` : ''}{jobNo || '—'}</b>{d.type === 'NEW' && people.canAssign && <Button type="button" size="sm" variant="quiet" onClick={() => setSeq(true)}>Change</Button>}</div>
          <span className="spacer" />
          <input ref={file} type="file" hidden multiple accept=".pdf,.xlsx,.xls,.csv" aria-label="PO file" onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; if (l.length) read(l); }} />
          <Button type="button" disabled={Boolean(busy)} onClick={() => file.current?.click()}>{busy === 'file' ? 'Reading…' : 'Read PO file'}</Button>
        </div>
        {d.type === 'REPEAT' && base && buyer && !same(base.buyer, buyer.name) && <p className="mj-bad">Job {base.base} is of {base.buyer}</p>}
        {d.files.length > 0 && <p className="oe-files">{d.files.map((f) => f.fileName).join(' · ')}</p>}
      </Card>
      {notes.length > 0 && <Alert tone="warn" action={<Button type="button" size="sm" onClick={() => setNotes([])}>OK</Button>}>{notes.slice(0, 5).map((n) => <div key={n}>{n}</div>)}{notes.length > 5 && <div>{notes.length - 5} more</div>}</Alert>}
      {d.styles.map((s, i) => { const total = poTotal(s.pos), many = s.pos.length > 1, cur = s.more?.metadata?.currency; return <Card key={s.key}>
        <div className="oe-style">
          <Field label="Style no."><Text maxLength={80} value={s.styleNo} onText={(styleNo) => style(i, { styleNo })} /></Field><Field label="Item"><Text maxLength={300} value={s.item} onText={(item) => style(i, { item })} /></Field>
          <Field label={cur && cur !== 'USD' ? `FOB, $ per pc (file: ${s.more?.metadata?.pricePerItem ?? s.more?.metadata?.price ?? ''} ${cur})` : 'FOB, $ per pc'}><Num value={s.fob} onText={(fob) => style(i, { fob })} /></Field>
          {d.styles.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label={`Remove style ${s.styleNo || i + 1}`} onClick={() => set({ styles: d.styles.filter((_, j) => j !== i) })}>✕ Style</Button>}
        </div>
        <div className="oe-two">
          <section><h3 className="fb-h">POs</h3><PoTable pos={s.pos} blank={newPo} onChange={(pos) => style(i, { pos })} /></section>
          <section><h3 className="fb-h">Colour and size {many && <Tabs value={s.perPo ? 'po' : 'all'} onChange={(v) => style(i, setPerPo(s, v === 'po'))} items={[['all', 'Whole style'], ['po', 'Per PO']]} />}</h3>
            {many && s.perPo ? s.pos.map((p, k) => <details key={p.key} className="oe-po" open={s.pos.length < 4 || undefined}><summary><b>{p.poNumber || `PO ${k + 1}`}</b> {fmtNum(N(p.qty))} pcs</summary><SizeTable cells={p.cells} of={N(p.qty)} onChange={(cells) => style(i, { pos: s.pos.map((x, j) => (j === k ? { ...x, cells } : x)) })} /></details>) : <SizeTable cells={s.cells} of={total} onChange={(cells) => style(i, { cells })} />}
          </section>
        </div>
        <FromFile s={s} />
      </Card>; })}
      <div><Button type="button" onClick={() => set({ styles: [...d.styles, newStyle()] })}>+ Style</Button></div>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="pk-save"><span><b>{fmtNum(formTotal(used))} pcs</b>{value ? ` · $${fmtNum(Math.round(value))}` : ''}{used.length > 0 && missing.length > 0 ? <em className="mj-bad"> · {missing.slice(0, 2).join(' · ')}{missing.length > 2 ? ` · ${missing.length - 2} more` : ''}</em> : past.length > 0 ? <em className="mj-warn"> · CCD already passed: {past.slice(0, 3).join(', ')}</em> : null}</span>{used.length > 0 && <Button type="button" variant="quiet" onClick={() => { setD(EMPTY()); setNotes([]); setError(''); }}>Clear</Button>}<Button type="submit" variant="primary" disabled={Boolean(busy) || missing.length > 0}>{busy === 'save' ? 'Saving…' : 'Save order'}</Button></div>
      {seq && <Sequence last={next.lastJobNo || 0} onClose={() => setSeq(false)} onDone={() => { setSeq(false); reload(); }} />}
    </form>
  );
}
function Sequence({ last, onClose, onDone }: { last: number; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(String(last + 1));
  return <SidePanel title="Next job number" onClose={onClose} disabled={N(v) <= last} onSave={async () => { await post('/orders/job-sequence', { lastJobNo: N(v) - 1 }); onDone(); }}><Field label="Next new job"><Num required step={1} min={last + 1} value={v} onText={setV} /></Field></SidePanel>;
}
