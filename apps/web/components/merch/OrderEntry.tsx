'use client';
import { FileUp } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { buyerIdOf, byJob, cleanJob, JobBase, Known, planJobs, setJob } from '../../lib/job-plan';
import { addStyles, cellTotal, formTotal, formValue, fromFile, newPo, newStyle, poTotal, problems, setPerPo, StyleForm, styleUsed, toOrder } from '../../lib/order-entry';
import { dueText, jobPictures, shrink, storePictures, unitOf } from '../../lib/pictures';
import { Field, LoadError, N, Num, Pick, post, SidePanel, Tabs, Text, useLists } from '../fabric/kit';
import { useMayChange } from '../../lib/list-store';
import BuyerPanel from '../settings/BuyerPanel';
import Shell from '../Shell';
import { todayDhaka } from '../production/floor';
import { Alert, Button, Card, SkeletonTable } from '../ui';
import { PoTable, SizeTable } from './OrderParts';
import OrderReview, { JobNote, PrintTicks } from './OrderReview';
import Pictures from './Pictures';
import { buyerName } from '../../lib/buyer';
import { orderMonths } from '../../lib/quota';
import { OrderRoom, useSubBrands } from '../quota/QuotaCheck';
import '../packing/packing.css';

type Source = { fileName: string; fileSha256?: string; parserFamily?: string; parserVersion?: string; warnings?: string[]; metadata?: any };
type Draft = { buyerId: string; styles: StyleForm[]; files: Source[] };
type Buyer = { id: string; name: string; code: string };
const EMPTY = (): Draft => ({ buyerId: '', styles: [newStyle()], files: [] }), DRAFT = 'nos-order-draft-2', OLD = 'nos-order-draft', same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** Typed by hand before 26 December 2026: one buyer for the whole form. An import of that time is left out, its buyer may be wrong. */
const older = (d: any) => (d && !d.files?.length ? { ...d, styles: d.styles?.map((s: StyleForm) => ({ ...s, buyerId: d.buyerId })) } : null);
const saved = (): Draft => { try { const d = JSON.parse(localStorage.getItem(DRAFT) || 'null') || older(JSON.parse(localStorage.getItem(OLD) || 'null')); localStorage.removeItem(OLD); return Array.isArray(d?.styles) && d.styles.length && Array.isArray(d.files) ? { ...EMPTY(), ...d } : EMPTY(); } catch { return EMPTY(); } };

const NEW_BUYER = '+';
export default function OrderEntry() { return <Shell title="Order Entry"><Page /></Shell>; }
function Page() {
  const { data, ready, error, load } = useLists({ buyers: '/masters/buyers', people: '/merch/bulk/merchandisers', bases: '/orders/repeat-bases', next: '/orders/job-sequence' });
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  return <Form buyers={data.buyers || []} people={data.people || { users: [] }} bases={data.bases || []} next={data.next || {}} reload={load} />;
}

/** The jobs that the styles had before, asked again when a style, its buyer or its POs change. */
function useKnown(styles: StyleForm[], bases: JobBase[]) {
  const [known, setKnown] = useState<Record<string, Known | null>>({}), [asked, setAsked] = useState('');
  const list = styles.filter((s) => s.buyerId && s.styleNo.trim()).map((s) => ({ key: s.key, buyerId: s.buyerId!, styleNo: s.styleNo.trim(), qty: poTotal(s.pos), ccd: s.pos.map((p) => p.ccd).filter(Boolean).sort()[0] || '', pos: s.pos.filter((p) => ['PO', 'ORDER'].includes(p.more?.referenceType || 'PO')).map((p) => p.poNumber.trim()).filter(Boolean) })), sign = JSON.stringify(list);
  useEffect(() => {
    if (sign === asked) return; let on = true;
    const t = setTimeout(async () => {
      const out: Record<string, Known | null> = {};
      try {
        for (const buyerId of new Set(list.map((s) => s.buyerId))) { const own = list.filter((s) => s.buyerId === buyerId), r = await post('/orders/known-styles', { buyerId, styles: own.map(({ key, buyerId: _, ...s }) => s) }); own.forEach((s, i) => { const k = r.styles?.[i]; out[s.key] = k ? { ...k, nextLot: bases.find((b) => b.base === k.base)?.nextLot || '2nd' } : null; }); }
      } catch { /* the server checks again when the order is saved */ }
      if (on) { setKnown(out); setAsked(sign); }
    }, 300);
    return () => { on = false; clearTimeout(t); };
  }, [sign, asked, bases]);
  return { known, busy: sign !== asked && list.length > 0 };
}

type Job = ReturnType<typeof byJob>[number];
const picsDue = (jobs: Job[]) => dueText(jobs.map((j) => ({ styleNo: j.jobNo, pictures: jobPictures(j.styles) })));
/** A job has one set of pictures: they are sent once and go to all its styles. */
async function withStored(styles: StyleForm[], jobs: Job[]) {
  const of = new Map((await Promise.all(jobs.map(async (j) => { const p = await storePictures(jobPictures(j.styles)); return j.styles.map((s) => [s.key, p] as const); }))).flat());
  return styles.map((s) => (of.has(s.key) ? { ...s, pictures: of.get(s.key) } : s));
}

/** One import or one typed order: styles with their job number, POs and colour × size. Styles with the same job number are one job. What is typed stays in this browser until it is saved. */
function Form({ buyers, people, bases, next, reload }: { buyers: Buyer[]; people: { users: { id: string; name: string }[]; me?: string; canAssign: boolean; canEdit: boolean }; bases: JobBase[]; next: { nextJobNo?: number; lastJobNo?: number }; reload: () => void }) {
  const [d, setD] = useState<Draft>(saved), [busy, setBusy] = useState(''), [error, setError] = useState(''), [notes, setNotes] = useState<string[]>([]), [done, setDone] = useState<{ jobs: string[]; qty: number; due: string } | null>(null), [seq, setSeq] = useState(false), [edit, setEdit] = useState(false), [hand, setHand] = useState(false), [over, setOver] = useState(false), [at, setAt] = useState<Record<string, string>>({}), file = useRef<HTMLInputElement>(null);
  // An import that was not saved does not come back by itself: it is offered, and a new file never joins it without a question.
  const [waiting, setWaiting] = useState(() => d.files.length > 0), [ask, setAsk] = useState<File[] | null>(null);
  useEffect(() => { try { if (d.styles.some(styleUsed)) localStorage.setItem(DRAFT, JSON.stringify(d)); else localStorage.removeItem(DRAFT); } catch { /* a full browser store must not stop the entry */ } }, [d]);
  const set = (x: Partial<Draft>) => { setD((o) => ({ ...o, ...x })); setError(''); setDone(null); }, style = (key: string, x: Partial<StyleForm>) => set({ styles: d.styles.map((s) => (s.key === key ? { ...s, ...x } : s)) });
  const used = d.styles.filter(styleUsed), today = todayDhaka(), { known, busy: looking } = useKnown(used, bases), plan = planJobs(used, known, bases, next.nextJobNo || 0), jobs = byJob(used, plan);
  const mayAdd = useMayChange('BUYER'), /** the styles that a new buyer is for; empty: those typed by hand */ [buyerFor, setBuyerFor] = useState<string[] | null>(null);
  const names = useMemo(() => [...buyers.map((b) => [b.id, buyers.some((o) => o.id !== b.id && same(o.name, b.name)) ? `${b.name} (${b.code})` : b.name] as [string, string]), ...(mayAdd ? [[NEW_BUYER, '+ New buyer'] as [string, string]] : [])], [buyers, mayAdd]);
  const giveBuyer = (buyerId: string, keys: string[]) => set({ ...(keys.length ? {} : { buyerId }), styles: d.styles.map((s) => ((keys.length ? keys.includes(s.key) : !s.files?.length) ? { ...s, buyerId } : s)) });
  // Every job takes the quota of one sub-brand. A style that was made before starts with the one of its last job.
  const brands = useSubBrands(), brandOf = (l: StyleForm[]) => { const name = buyerName(buyers.find((b) => b.id === l[0].buyerId)?.name), own = brands.filter((x) => name && x.buyers.includes(name)); return { own, line: own.find((x) => l.some((s) => s.quotaLineId === x.id)) || own.find((x) => l.some((s) => known[s.key]?.lineId === x.id)) || (own.length === 1 ? own[0] : undefined) }; };
  /** A typed job may get another merchandiser than the one of its sub-brand; a job from a file always follows the sub-brand. */
  const byHand = (l: StyleForm[]) => (people.canAssign && !l.some((s) => s.files?.length) ? l.find((s) => s.merchandiserId)?.merchandiserId || '' : '');
  const noBrand = jobs.filter((j) => { const { own, line } = brandOf(j.styles); return own.length && !line; }).map((j) => `${j.styles[0].styleNo || 'Style'}: sub-brand`);
  const wrong = problems(d.styles), missing = [...new Set(used.map((s) => plan.get(s.key)!.problem && `${s.styleNo || 'Style'}: ${plan.get(s.key)!.problem}`).filter(Boolean)), ...noBrand, ...wrong];
  const past = used.flatMap((s) => s.pos.filter((p) => p.ccd && p.ccd < today).map((p) => p.poNumber || s.styleNo));
  const clear = () => { setD(EMPTY()); setNotes([]); setError(''); setEdit(false); setHand(false); setWaiting(false); setAsk(null); };

  const choose = (l: File[]) => { if (!l.length || busy) return; if (used.length) setAsk(l); else read(l, false); };
  async function read(list: File[], add: boolean) {
    setAsk(null); setWaiting(false); setBusy('file'); setError(''); setDone(null);
    let styles = add ? d.styles : [newStyle()], files = add ? d.files : []; const say: string[] = [];
    for (const f of list) {
      try {
        const form = new FormData(); form.append('file', f);
        const p = await api('/orders/import/preview', { method: 'POST', body: form });
        if (!Array.isArray(p?.styles)) throw new Error('The ERP server is not connected');
        if (!p.styles.length) throw new Error('No order found in this file');
        // The buyer is the one that the PO names, never the one of the last order.
        const buyerId = buyerIdOf(buyers, String(p.buyerCode || ''));
        const fresh = await Promise.all(fromFile(p).map(async (s) => ({ ...s, buyerId, files: [f.name], ...(s.pictures?.front ? { pictures: { ...s.pictures, ...(await shrink(s.pictures.front).then((front) => ({ front, fromFile: true })).catch(() => ({ front: undefined, fromFile: false }))) } } : {}) })));
        const r = addStyles(styles, fresh); styles = r.styles;
        files = [...files, { fileName: f.name, fileSha256: p.sourceMetadata?.fileSha256, parserFamily: p.parserFamily, parserVersion: p.parserVersion, warnings: p.warnings, metadata: p.sourceMetadata }];
        say.push(...(p.warnings || []).map((w: string) => `${f.name}: ${w}`), ...r.twice.map((x) => `${f.name}: PO ${x} is already here`));
      } catch (e: any) { say.push(`${f.name}: ${e.message || 'could not be read'}`); }
    }
    set({ styles, files }); setNotes(say); setBusy(''); setEdit(false); setHand(false);
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (busy || looking || missing.length) return; setBusy('save'); setError('');
    const source = (l: StyleForm[]) => { const f = d.files.filter((x) => l.some((s) => s.files?.includes(x.fileName))); return !f.length ? undefined : f.length === 1 ? f[0] : { fileName: f.map((x) => x.fileName).join(', ').slice(0, 300), parserFamily: f[0].parserFamily, parserVersion: f[0].parserVersion, warnings: f.flatMap((x) => x.warnings || []) }; };
    try {
      // The pictures go first. When the order is refused they are not sent a second time.
      const styles = await withStored(d.styles, jobs); setD((o) => ({ ...o, styles }));
      const { orders } = await post('/orders/jobs', { jobs: byJob(styles, plan).map((j) => { const from = source(j.styles); return { buyerId: j.styles[0].buyerId, jobNo: j.jobNo, ...(brandOf(j.styles).line ? { quotaLineId: brandOf(j.styles).line!.id } : {}), ...(byHand(j.styles) ? { merchandiserId: byHand(j.styles) } : {}), styles: toOrder(j.styles), ...(from ? { source: from } : {}) }; }) });
      if (!orders?.length) throw new Error('The ERP server is not connected');
      setDone({ jobs: orders.map((o: { jobNo: string }) => o.jobNo), qty: formTotal(used), due: picsDue(jobs) }); clear(); reload(); window.scrollTo({ top: 0 });
    } catch (err: any) { setError(err.message || 'Could not save'); reload(); } finally { setBusy(''); }
  }
  if (!people.canEdit) return <Alert tone="info">Orders are entered by merchandising.</Alert>;
  const value = formValue(used), fromPo = d.files.length > 0 && used.length > 0, start = waiting || (!hand && !used.length && !d.files.length), review = fromPo && !edit && !start, due = picsDue(jobs), typed = d.styles.some((s) => !s.files?.length);
  const pick = <input ref={file} type="file" hidden multiple accept=".pdf,.xlsx,.xls,.csv" aria-label="PO file" onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; choose(l); }} />;
  const box = (s: StyleForm) => <JobBox value={plan.get(s.key)?.jobNo || ''} auto={plan.get(s.key)?.auto ?? true} bad={Boolean(plan.get(s.key)?.problem)} label={`Job no. of ${s.styleNo || 'the style'}`} onSet={(v) => set({ styles: setJob(d.styles, plan, s.key, v ? cleanJob(v, bases) : '') })} />;
  const brandBox = (l: StyleForm[]) => {
    const { own, line } = brandOf(l), auto = line?.people?.[0], hand = people.canAssign && !l.some((s) => s.files?.length), name = l[0].styleNo || 'the style', give = (x: Partial<StyleForm>) => set({ styles: d.styles.map((s) => (l.some((o) => o.key === s.key) ? { ...s, ...x } : s)) });
    return (own.length > 0 || hand) && <div className="oe-brand">
      {own.length > 0 && <Field label="Sub-brand"><Pick aria-label={`Sub-brand of ${name}`} value={line?.id || ''} onText={(id) => give({ quotaLineId: id, merchandiserId: undefined })} empty="Select" options={own.map((x) => [x.id, x.name])} /></Field>}
      {hand ? <Field label="Merchandiser"><Pick aria-label={`Merchandiser of ${name}`} value={byHand(l) || auto?.id || ''} onText={(id) => give({ merchandiserId: id })} empty="Assign later" options={people.users.map((u) => [u.id, u.name])} /></Field> : line && auto && <p className="oe-who"><small>Merchandiser</small><b>{(line.people!.find((p) => p.id === people.me) || auto).name}</b></p>}
      {line && <OrderRoom line={line} months={orderMonths(l.flatMap((s) => s.pos))} />}
    </div>;
  };
  const question = ask && <Alert tone="warn" action={<span className="oe-ask"><Button type="button" size="sm" variant="primary" onClick={() => read(ask, false)}>Start new</Button><Button type="button" size="sm" onClick={() => read(ask, true)}>Add to this order</Button><Button type="button" size="sm" variant="quiet" onClick={() => setAsk(null)}>Cancel</Button></span>}>{used.length} {used.length === 1 ? 'style is' : 'styles are'} not saved yet: {used.slice(0, 3).map((s) => s.styleNo || 'Style').join(', ')}{used.length > 3 ? '…' : ''}. &quot;Start new&quot; leaves {used.length === 1 ? 'it' : 'them'} out.</Alert>;
  return (<>
    <form className="fl-page" onSubmit={save}>
      {done && <Alert tone="info" action={done.jobs.length === 1 ? <Link className="nos-btn nos-btn-secondary nos-btn-sm" href={`/jobs/${encodeURIComponent(done.jobs[0])}`}>Open job</Link> : undefined}>Saved, {fmtNum(done.qty)} pcs: {done.jobs.map((j, i) => <React.Fragment key={j}>{i > 0 && ', '}<Link href={`/jobs/${encodeURIComponent(j)}`}><b>{j}</b></Link></React.Fragment>)}. CAD and IE have their work.{done.due && <b className="mj-warn"> {done.due}, add it in the job.</b>}</Alert>}
      {question}
      {start && notes.length > 0 && <Alert tone="warn">{notes.slice(0, 5).map((n) => <div key={n}>{n}</div>)}</Alert>}
      {waiting && !ask && <Alert tone="info" action={<span className="oe-ask"><Button type="button" size="sm" onClick={() => setWaiting(false)}>Open it</Button><Button type="button" size="sm" variant="quiet" onClick={clear}>Delete</Button></span>}>An import was not saved: {d.files.map((f) => f.fileName).join(', ')}, {fmtNum(formTotal(used))} pcs.</Alert>}
      {start ? <section className={`oe-start${over ? ' is-over' : ''}`} aria-label="New order" onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); choose([...e.dataTransfer.files]); }}>
        {pick}<FileUp size={40} aria-hidden /><h2>Read the buyer&apos;s PO</h2><p>PDF or Excel, one file or several</p>
        <Button type="button" variant="primary" disabled={Boolean(busy)} onClick={() => file.current?.click()}>{busy === 'file' ? 'Reading…' : 'Choose PO file'}</Button>{!waiting && <Button type="button" disabled={Boolean(busy)} onClick={() => { setNotes([]); setHand(true); }}>Enter by hand</Button>}
      </section> : <>
      <Card>
        <div className="oe-head">
          {typed && <Field label="Buyer"><Pick value={d.buyerId} onText={(buyerId) => (buyerId === NEW_BUYER ? setBuyerFor([]) : giveBuyer(buyerId, []))} empty="Select" options={names} /></Field>}
          <div className="oe-job"><small>Next new job</small><b>{next.nextJobNo || '—'}</b>{people.canAssign && <Button type="button" size="sm" variant="quiet" onClick={() => setSeq(true)}>Change</Button>}</div>
          <span className="spacer" />
          {pick}
          <Button type="button" disabled={Boolean(busy)} onClick={() => file.current?.click()}>{busy === 'file' ? 'Reading…' : 'Read PO file'}</Button>
        </div>
      </Card>
      {notes.length > 0 && <Alert tone="warn" action={<Button type="button" size="sm" onClick={() => setNotes([])}>OK</Button>}>{notes.slice(0, 5).map((n) => <div key={n}>{n}</div>)}{notes.length > 5 && <div>{notes.length - 5} more</div>}</Alert>}
      {review ? <OrderReview jobs={jobs} plan={plan} known={known} jobBox={box} brandBox={brandBox} buyers={names} files={d.files.map((f) => f.fileName)} wrong={wrong} onEdit={() => setEdit(true)} onStyle={(key, x) => (x.buyerId === NEW_BUYER ? setBuyerFor((l) => [...(l || []), key]) : style(key, x))} /> : <>
      {fromPo && <div className="oe-tabs"><span className="spacer" /><Button type="button" size="sm" onClick={() => setEdit(false)}>Back to review</Button></div>}
      {d.styles.map((s, i) => { const total = poTotal(s.pos), many = s.pos.length > 1, cur = s.more?.metadata?.currency, k = Math.max(0, s.pos.findIndex((p) => p.key === at[s.key])), po = s.pos[k], p = plan.get(s.key), mates = jobs.find((j) => j.styles.includes(s))?.styles; return <Card key={s.key}>
        <div className="oe-style">
          <Field label="Style no."><Text maxLength={80} value={s.styleNo} onText={(styleNo) => style(s.key, { styleNo })} /></Field><Field label="Job no.">{box(s)}</Field><Field label="Item"><Text maxLength={300} value={s.item} onText={(item) => style(s.key, { item })} /></Field>
          <Field label={cur && cur !== 'USD' ? `FOB, $ per pc (file: ${s.more?.metadata?.pricePerItem ?? s.more?.metadata?.price ?? ''} ${cur})` : 'FOB, $ per pc'}><Num value={s.fob} onText={(fob) => style(s.key, { fob })} /></Field>
          {d.styles.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label={`Remove style ${s.styleNo || i + 1}`} onClick={() => set({ styles: d.styles.filter((x) => x.key !== s.key) })}>✕ Style</Button>}
        </div>
        {(!mates || mates[0].key === s.key) && brandBox(mates || [s])}
        <PrintTicks style={s} onStyle={style} />
        {p && <JobNote plan={p} known={known[s.key]} />}
        {(!mates || mates[0].key === s.key) && <Pictures value={jobPictures(mates || [s])} styles={mates} onChange={(pictures) => style(s.key, { pictures })} />}
        <div className="oe-two">
          <section><h3 className="fb-h">POs</h3><PoTable pos={s.pos} blank={newPo} onChange={(pos) => style(s.key, { pos })} /></section>
          <section><h3 className="fb-h">Colour and size {many && <Tabs value={s.perPo ? 'po' : 'all'} onChange={(v) => style(s.key, setPerPo(s, v === 'po'))} items={[['all', 'Whole style'], ['po', 'Per PO']]} />}</h3>
            {many && s.perPo ? <><div className="oe-pick"><Pick aria-label="PO" value={po.key} onText={(v) => setAt({ ...at, [s.key]: v })} options={s.pos.map((x, j) => [x.key, `${x.poNumber || `PO ${j + 1}`}, ${fmtNum(N(x.qty))} pcs${cellTotal(x.cells) === N(x.qty) ? ' ✓' : ''}`])} /></div><SizeTable key={po.key} cells={po.cells} of={N(po.qty)} onChange={(cells) => style(s.key, { pos: s.pos.map((x, j) => (j === k ? { ...x, cells } : x)) })} /></> : <SizeTable cells={s.cells} of={total} onChange={(cells) => style(s.key, { cells })} />}
          </section>
        </div>
      </Card>; })}
      <div><Button type="button" onClick={() => set({ styles: [...d.styles, { ...newStyle(), buyerId: d.buyerId }] })}>+ Style</Button></div></>}
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="pk-save"><span><b>{fmtNum(formTotal(used))} {jobs.length === 1 ? unitOf(jobs[0].styles) : 'pcs'}</b>{value ? ` · $${fmtNum(Math.round(value))}` : ''}{jobs.length > 1 ? ` · ${jobs.length} jobs` : ''}{used.length > 0 && missing.length > 0 ? <em className="mj-bad"> · {missing.slice(0, 2).join(' · ')}{missing.length > 2 ? ` · ${missing.length - 2} more` : ''}</em> : past.length > 0 ? <em className="mj-warn"> · Ship date already passed: {past.slice(0, 3).join(', ')}</em> : null}{used.length > 0 && !missing.length && due && <em className="mj-warn"> · {due}</em>}</span>{(used.length > 0 || hand) && <Button type="button" variant="quiet" onClick={clear}>{used.length ? 'Clear' : 'Back'}</Button>}<Button type="submit" variant="primary" disabled={Boolean(busy) || looking || !used.length || missing.length > 0}>{busy === 'save' ? 'Saving…' : jobs.length > 1 ? `Save ${jobs.length} jobs` : 'Save order'}</Button></div></>}
    </form>
    {buyerFor && <BuyerPanel row={null} onClose={() => setBuyerFor(null)} onSaved={(_text, buyerId) => { giveBuyer(buyerId, buyerFor); setBuyerFor(null); reload(); }} />}
    {seq && <Sequence last={next.lastJobNo || 0} onClose={() => setSeq(false)} onDone={() => { setSeq(false); reload(); }} />}
    </>
  );
}
/** The number is taken over when the box is left, so that a job does not split while someone is typing. */
function JobBox({ value, auto, bad, label, onSet }: { value: string; auto: boolean; bad: boolean; label: string; onSet: (v: string) => void }) {
  const [v, setV] = useState(value); useEffect(() => setV(value), [value]);
  const take = () => { if (v.trim() !== value) onSet(v.trim()); };
  return <Text className={`oe-jobno${auto ? ' is-auto' : ''}${bad ? ' is-bad' : ''}`} aria-label={label} title="Styles with the same job no. are one job" maxLength={24} value={v} onText={setV} onBlur={take} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim() !== value) { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); take(); } }} />;
}
function Sequence({ last, onClose, onDone }: { last: number; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(String(last + 1));
  return <SidePanel title="Next job number" onClose={onClose} disabled={N(v) <= last} onSave={async () => { await post('/orders/job-sequence', { lastJobNo: N(v) - 1 }); onDone(); }}><Field label="Next new job"><Num required step={1} min={last + 1} value={v} onText={setV} /></Field></SidePanel>;
}
