'use client';
import { Copy, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { buyerName } from '../../lib/buyer';
import { fmtNum } from '../../lib/format';
import { shrink, storePictures } from '../../lib/pictures';
import { styleKeyOf } from '../../../api/src/merch/sample-list.rules';
import { FABRIC_UNITS, fabricKg, FINISHES } from '../../../api/src/samples/work-order.rules';
import { Field, N, Num, Pick, post, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { SampleRoom, useSubBrands } from '../quota/QuotaCheck';
import Shell from '../Shell';
import { Alert, Button, Choice, SkeletonTable } from '../ui';
import { sendFile } from './Files';
import { TypePick } from './TypePick';
import './sample.css';
import './order.css';

type Colour = { color: string; code: string; printName: string; size: string; qty: string };
type Fabric = { part: string; fabric: string; gsm: string; composition: string; finish: string; qty: string; unit: string };
type Style = { id: number; styleNo: string; styleName: string; bodyType: string; item: string; finish: string; place: string; trims: string; note: string; image: string; artwork: File | null; colours: Colour[]; fabric: Fabric[] };
const COLOUR: Colour = { color: '', code: '', printName: '', size: '', qty: '' }, FABRIC: Fabric = { part: '', fabric: '', gsm: '', composition: '', finish: '', qty: '', unit: 'kg' };
let next = 1; const blank = (): Style => ({ id: next++, styleNo: '', styleName: '', bodyType: '', item: '', finish: 'Solid', place: '', trims: '', note: '', image: '', artwork: null, colours: [{ ...COLOUR }], fabric: [{ ...FABRIC, part: 'Body' }] });
const PARTS = ['Body', 'Body + Sleeve', 'Sleeve', 'Neck', 'Cuff', 'Collar', 'Back tape', 'Pocket', 'Hood'], ITEMS = ['T-shirt', 'Long sleeve T-shirt', 'Polo', 'Tank top', 'Sweatshirt', 'Hoodie', 'Dress', 'Skirt', 'Shorts', 'Pants', 'Leggings', 'Body'];
const rowOf = (f: Fabric) => [f.part, f.fabric, '', f.qty, f.gsm, f.composition, f.finish, f.unit], pcsOf = (s: Style) => s.colours.reduce((n, c) => n + N(c.qty), 0);

/** The factory's paper "Sample Fabric & Sample Garment Order Sheet": one head, many styles, then to Planning. ?sheet= corrects one that came back. */
export default function SampleOrderForm() { return <Shell title="Create Work Order"><Form /></Shell>; }
function Form() {
  const router = useRouter(), sheet = useSearchParams().get('sheet') || '', today = todayDhaka(), brands = useSubBrands(), [buyers, setBuyers] = useState<string[]>([]), [ready, setReady] = useState(!sheet), [error, setError] = useState(''), [busy, setBusy] = useState(''), [full, setFull] = useState(false), [back, setBack] = useState('');
  const [h, setH] = useState({ buyer: '', brand: '', types: 'SMS', coll: '', season: '', received: today, buyerOrderNo: '', due: '' }), [styles, setStyles] = useState<Style[]>(() => [blank()]);
  useEffect(() => { api('/masters/buyers').then((l) => Array.isArray(l) && setBuyers([...new Set(l.map((b: { name: string }) => buyerName(b.name)))].sort())).catch((e) => setError(e.message)); }, []);
  useEffect(() => { if (sheet) api(`/merch/sample-tracking/work-order?no=${encodeURIComponent(sheet)}`).then(({ sheets: [s] }) => {
    const x = s.details || {}; setH({ buyer: s.buyer, brand: s.brand || '', types: s.kind, coll: s.coll || '', season: x.season || '', received: x.orderReceived || '', buyerOrderNo: x.buyerOrderNo || '', due: s.due || '' }); setBack(s.returnReason || '');
    setStyles([{ ...blank(), styleNo: s.styleNo, styleName: s.styleName || '', bodyType: x.bodyType || '', item: x.item || '', finish: x.finish || '', place: x.place || '', trims: x.trims || '', note: s.instructions || '', image: s.image || '', colours: s.colours.map((c: Record<string, string | number | null>) => Object.fromEntries(Object.keys(COLOUR).map((k) => [k, String(c[k] ?? '')]))), fabric: (s.fabric?.length ? s.fabric : [[]]).map((r: string[]) => ({ part: r[0] || '', fabric: r[1] || '', gsm: r[4] || '', composition: r[5] || '', finish: r[6] || '', qty: r[3] || r[2] || '', unit: r[7] || 'kg' })) }]); setReady(true);
  }).catch((e) => setError(e.message)); }, [sheet]);
  const head = (k: keyof typeof h) => (v: string) => setH((x) => ({ ...x, [k]: v, ...(k === 'buyer' ? { brand: '' } : {}) })), own = brands.filter((l) => !h.buyer || l.buyers.includes(h.buyer)), line = brands.find((l) => l.name === h.brand), put = (id: number, x: Partial<Style>) => setStyles((l) => l.map((s) => (s.id === id ? { ...s, ...x } : s)));
  const kinds = h.types.split(' + ').filter(Boolean), kind = kinds.includes('SMS') ? 'SMS' : kinds.some((k) => /proto|offer|development/i.test(k)) ? 'Proto' : 'Others', all = useMemo(() => ({ pcs: styles.reduce((n, s) => n + pcsOf(s), 0), kg: styles.reduce((n, s) => n + fabricKg(s.fabric.map(rowOf)), 0) }), [styles]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); if (!kinds.length) { setError('Choose the sample type'); return; } setBusy('Saving…');
    try {
      const out = []; for (const s of styles) { const image = s.image.startsWith('data:') ? (await storePictures({ front: s.image })).front : s.image; out.push({ styleNo: s.styleNo.trim(), styleName: s.styleName || undefined, image: image || undefined, fabric: s.fabric.filter((f) => f.fabric || f.qty).map(rowOf), colors: s.colours.filter((c) => c.color.trim() || c.qty).map((c) => ({ color: c.color.trim(), qty: N(c.qty), code: c.code || undefined, printName: c.printName || undefined, size: c.size || undefined })), instructions: s.note || undefined, details: Object.fromEntries((['item', 'bodyType', 'finish', 'place', 'trims'] as const).filter((k) => s[k]).map((k) => [k, s[k]])) }); }
      const bad = out.find((s) => !s.colors.length || s.colors.some((c) => !c.color || c.qty < 1)); if (bad) throw new Error(`${bad.styleNo}: every colour needs a name and pcs`);
      const base = { buyerName: h.buyer, subBrand: h.brand || undefined, sampleTypes: kinds, coll: h.coll || undefined, requiredDate: h.due }, details = { orderReceived: h.received, season: h.season, buyerOrderNo: h.buyerOrderNo };
      if (sheet) { const { image, ...s } = out[0]; await post(`/merch/sample/sheets/${sheet}`, { ...base, ...s, details: { ...details, ...s.details } }, 'PUT'); if (image && styles[0].image.startsWith('data:')) await post('/merch/sample-tracking/style', { styleKey: styleKeyOf(h.buyer, s.styleNo), image }, 'PATCH'); }
      else await post('/merch/sample/work-orders', { ...base, details, styles: out, overQuota: full || undefined });
      // The order stands. A paper that does not go through is put on the style later, so it must not send the order twice.
      let missed = ''; for (const s of styles) if (s.artwork) try { await sendFile('ARTWORK', { styleKey: styleKeyOf(h.buyer, s.styleNo) }, s.artwork); } catch { missed = s.styleNo; }
      router.push(`/modules/sample-orders${missed ? `?artwork=${encodeURIComponent(missed)}` : ''}`);
    } catch (x: any) { setError(x.message); setBusy(''); if (/quota .* is full/i.test(x.message)) setFull(true); }
  };
  if (!ready) return error ? <Alert tone="danger">{error}</Alert> : <SkeletonTable rows={8} />;
  return (
    <form className="fl-page so-form" onSubmit={save}>
      {back && <Alert tone="warn">Returned by Planning: {back}</Alert>}
      <section className="nos-card so-grid">
        <Field label="Buyer"><Pick required disabled={!!sheet} value={h.buyer} empty="Select" options={sheet && !buyers.includes(h.buyer) ? [h.buyer] : buyers} onText={head('buyer')} /></Field>
        <Field label="Sub-brand"><Pick value={h.brand} empty="Not set" options={h.brand && !own.some((l) => l.name === h.brand) ? [h.brand, ...own.map((l) => l.name)] : own.map((l) => l.name)} onText={head('brand')} /></Field>
        <TypePick value={h.types} onText={head('types')} /><Field label="Collection"><Text maxLength={40} value={h.coll} onText={head('coll')} /></Field><Field label="Season"><Text maxLength={40} value={h.season} onText={head('season')} /></Field>
        <Field label="Order received"><Text type="date" max={today} value={h.received} onText={head('received')} /></Field><Field label="Buyer sample order no."><Text maxLength={60} value={h.buyerOrderNo} onText={head('buyerOrderNo')} /></Field><Field label="Expected delivery date"><Text type="date" required min={today} value={h.due} onText={head('due')} /></Field>
        {line && <SampleRoom line={line} kind={kind} />}
      </section>
      {styles.map((s, i) => <StyleCard key={s.id} s={s} n={i + 1} fixed={!!sheet} put={(x) => put(s.id, x)} onCopy={() => setStyles([...styles.slice(0, i + 1), { ...structuredClone({ ...s, artwork: null }), id: next++, styleNo: '', styleName: '', image: '' }, ...styles.slice(i + 1)])} onRemove={styles.length > 1 ? () => setStyles(styles.filter((x) => x.id !== s.id)) : undefined} />)}
      {!sheet && <div><Button type="button" onClick={() => setStyles([...styles, blank()])}><Plus size={16} />Style</Button></div>}
      <div className="so-foot">
        {error && <Alert tone="danger">{error.replace(/ Send again with overQuota.*/, '')}</Alert>}
        <span>{fmtNum(styles.length)} {styles.length === 1 ? 'style' : 'styles'} · {fmtNum(all.pcs)} pcs · {fmtNum(all.kg, 1)} kg</span><Button type="button" onClick={() => router.back()}>Cancel</Button><Button type="submit" variant="primary" disabled={!!busy}>{busy || (full ? 'Submit over quota, Planning decides' : 'Submit to Planning')}</Button>
      </div>
      <datalist id="so-parts">{PARTS.map((x) => <option key={x} value={x} />)}</datalist><datalist id="so-items">{ITEMS.map((x) => <option key={x} value={x} />)}</datalist>
    </form>
  );
}

function StyleCard({ s, n, fixed, put, onCopy, onRemove }: { s: Style; n: number; fixed: boolean; put: (x: Partial<Style>) => void; onCopy: () => void; onRemove?: () => void }) {
  const [error, setError] = useState(''), text = (k: 'styleNo' | 'styleName' | 'bodyType' | 'item' | 'place' | 'trims' | 'note', label: string, max: number, more: object = {}) => <Field label={label}><Text maxLength={max} value={s[k]} onText={(v) => put({ [k]: v })} {...more} /></Field>;
  const picture = async (file?: File | null) => { if (!file) return; try { put({ image: await shrink(file) }); setError(''); } catch (e: any) { setError(e.message); } };
  const colour = (i: number, x: Partial<Colour>) => put({ colours: s.colours.map((c, j) => (j === i ? { ...c, ...x } : c)) }), cloth = (i: number, x: Partial<Fabric>) => put({ fabric: s.fabric.map((c, j) => (j === i ? { ...c, ...x } : c)) });
  const out = (what: string, l: unknown[], go: () => void) => <td className="so-x">{l.length > 1 && <button type="button" aria-label={`Remove ${what}`} onClick={go}><X size={15} /></button>}</td>;
  return <section className="nos-card so-style" aria-label={`Style ${n}`}>
    <div className="nos-card-hd"><b>{n}. {s.styleNo || 'Style'}</b><span>{fmtNum(pcsOf(s))} pcs · {fmtNum(fabricKg(s.fabric.map(rowOf)), 1)} kg</span>{!fixed && <span className="so-tools"><Button type="button" size="sm" onClick={onCopy}><Copy size={14} />Copy</Button>{onRemove && <Button type="button" size="sm" aria-label={`Remove style ${n}`} onClick={onRemove}><Trash2 size={14} /></Button>}</span>}</div>
    <div className="so-top"><div className="sl-pic is-big" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); picture(e.dataTransfer.files[0]); }}><label title="Picture of the style"><input type="file" accept="image/*" aria-label="Picture of the style" onChange={(e) => { picture(e.target.files?.[0]); e.target.value = ''; }} />{s.image ? <img src={s.image} alt="" /> : <span><ImagePlus size={22} aria-hidden />Add picture</span>}</label></div>
      <div className="so-grid">
        {text('styleNo', 'Style no.', 60, { required: true, readOnly: fixed })}{text('styleName', 'Style name', 120)}{text('item', 'Item', 80, { list: 'so-items', required: true })}{text('bodyType', 'Body type (earlier style)', 80)}
        <Field label="Print / emb / solid"><Pick value={s.finish} options={FINISHES} empty={s.finish ? undefined : 'Select'} onText={(finish) => put({ finish })} /></Field>{s.finish !== 'Solid' && text('place', 'Print / emb place', 120)}
        <label className="fl-f">Artwork<span className="nos-btn nos-btn-secondary so-file">{s.artwork?.name || '+ File'}<input type="file" onChange={(e) => put({ artwork: e.target.files?.[0] || null })} /></span></label>
      </div></div>
    {error && <Alert tone="danger">{error}</Alert>}
    <div className="so-scroll"><table className="so-table" data-no-export><thead><tr><th>Colour</th><th>Code (TCX)</th>{s.finish !== 'Solid' && <th>Print name</th>}<th>Size</th><th>Pcs</th><td /></tr></thead><tbody>{s.colours.map((c, i) => <tr key={i}><td className="is-wide"><Choice list="COLOUR" cell aria-label="Colour" value={c.color} onText={(color) => colour(i, { color })} /></td><td><Text aria-label="Colour code" maxLength={40} value={c.code} onText={(code) => colour(i, { code })} /></td>{s.finish !== 'Solid' && <td><Text aria-label="Print name" maxLength={80} value={c.printName} onText={(printName) => colour(i, { printName })} /></td>}<td><Text aria-label="Size" maxLength={40} value={c.size} onText={(size) => colour(i, { size })} /></td><td><Num aria-label="Pcs" step={1} value={c.qty} onText={(qty) => colour(i, { qty })} /></td>{out('colour', s.colours, () => put({ colours: s.colours.filter((_, j) => j !== i) }))}</tr>)}</tbody></table></div>
    <Button type="button" size="sm" onClick={() => put({ colours: [...s.colours, { ...COLOUR, size: s.colours.at(-1)?.size || '' }] })}><Plus size={14} />Colour</Button>
    <div className="so-scroll"><table className="so-table" data-no-export><thead><tr><th>Part</th><th>Fabric</th><th>GSM</th><th>Composition</th><th>Finish / special process</th><th>Qty</th><th>Unit</th><td /></tr></thead><tbody>{s.fabric.map((f, i) => <tr key={i}><td><Text aria-label="Part" list="so-parts" maxLength={40} value={f.part} onText={(part) => cloth(i, { part, ...(/tape|lace/i.test(part) && f.unit === 'kg' && !f.qty ? { unit: 'yds' } : {}) })} /></td>{([['fabric', 'Fabric', 120], ['gsm', 'GSM', 40], ['composition', 'Composition', 120], ['finish', 'Finish', 120]] as const).map(([k, name, max]) => <td key={k} className={k === 'gsm' ? undefined : 'is-wide'}><Text aria-label={name} maxLength={max} value={f[k]} onText={(v) => cloth(i, { [k]: v })} /></td>)}<td><Num aria-label="Fabric qty" value={f.qty} onText={(qty) => cloth(i, { qty })} /></td><td><Pick aria-label="Unit" value={f.unit} options={FABRIC_UNITS} onText={(unit) => cloth(i, { unit })} /></td>{out('fabric', s.fabric, () => put({ fabric: s.fabric.filter((_, j) => j !== i) }))}</tr>)}</tbody></table></div>
    <Button type="button" size="sm" onClick={() => put({ fabric: [...s.fabric, { ...FABRIC }] })}><Plus size={14} />Fabric</Button>
    <div className="so-grid is-two">{text('trims', 'Trims list', 600)}{text('note', 'Special note', 1000)}</div>
  </section>;
}
