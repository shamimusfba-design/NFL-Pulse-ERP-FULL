'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { LoadError, Pick, post, Tabs, Text, Tools } from '../fabric/kit';
import { Button, SkeletonTable, useToast } from '../ui';

type Row = { key: string; group: string; label: string; basis: 'kg' | 'qty' | 'one'; wait: boolean; jobs: number | null };
type Days = { normal: number[]; shortest: number[] };
type Buyer = { name: string; words: string; finalToEx: number; exToShip: number };
type Kind = { name: string; words: string; step: string; days: number; place: string };
type Bands = { kg: number[]; qty: number[] };
type Table = { bands: Bands; days: Record<string, Days>; buyers: Buyer[]; kinds: Kind[] };
type Data = { can: boolean; rows: Row[]; table: Table; first: Table; changed: { by: string | null; at: string } | null };
type Show = 'normal' | 'shortest';
const STEP: [string, string][] = [['knitting', 'Knitting'], ['dyeing', 'Dyeing'], ['aop', 'AOP, brush, peach'], ['printing', 'Print'], ['stone', 'Stone'], ['embroidery', 'Embroidery']], PLACE: [string, string][] = [['', 'Not set'], ['IN', 'In-house'], ['OUT', 'Outside']];
const number = (v: string) => (v === '' || v === '-' ? NaN : Number(v));

/** The days every section needs. The automatic T&A counts back from the ship date with them. */
export function LeadTimes() {
  const { show: toast } = useToast(), [d, setD] = useState<Data | null>(null), [t, setT] = useState<Table | null>(null), [show, setShow] = useState<Show>('normal'), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const take = (x: Data) => { setD(x); setT(structuredClone(x.table)); setError(''); }, load = useCallback(() => { api('/planning/ta/lead-times').then(take).catch((e) => setError(e.message)); }, []);
  useEffect(load, [load]);
  if (!d || !t) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const dirty = JSON.stringify(t) !== JSON.stringify(d.table), first = JSON.stringify(t) === JSON.stringify(d.first);
  const save = async () => { setBusy(true); try { take(await post('/planning/ta/lead-times', { table: t }, 'PUT')); toast('Lead times saved'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const cell = (r: Row, k: Show, i: number) => <td key={`${k}${i}`}><Text type="number" step={1} min={r.wait ? -30 : 1} max={90} disabled={!d.can} aria-label={`${r.label}, ${k} days${r.basis === 'one' ? '' : `, ${i + 1}`}`} value={Number.isNaN(t.days[r.key][k][i]) ? '' : t.days[r.key][k][i]}
    onText={(v) => setT({ ...t, days: { ...t.days, [r.key]: { ...t.days[r.key], [k]: t.days[r.key][k].map((x, n) => (n === i ? number(v) : x)) } } })} /></td>;
  const head = (r: Row) => <th scope="row">{r.label}<small>{[r.wait ? 'Days between' : '', r.jobs ? `${fmtNum(r.jobs)} jobs` : ''].filter(Boolean).join(' · ')}</small></th>;
  const table = (basis: 'kg' | 'qty', title: string) => <section className="pl-lead"><h3>{title}</h3><div className="pl-grid" data-no-export><table>
    <thead><tr><th>Step</th>{t.bands[basis].map((x, i) => <th key={i}><small>Up to</small><Text type="number" step={1} min={1} disabled={!d.can} aria-label={`${title}, limit ${i + 1}`} value={Number.isNaN(x) ? '' : x} onText={(v) => setT({ ...t, bands: { ...t.bands, [basis]: t.bands[basis].map((y, n) => (n === i ? number(v) : y)) } })} /></th>)}<th>Over {fmtNum(t.bands[basis][4] || 0)}</th></tr></thead><tbody>{d.rows.filter((r) => r.basis === basis).map((r) => <tr key={r.key}>{head(r)}{[0, 1, 2, 3, 4, 5].map((i) => cell(r, show, i))}</tr>)}</tbody></table></div></section>;
  const buyer = (i: number, v: Partial<Buyer>) => setT({ ...t, buyers: t.buyers.map((b, k) => (k === i ? { ...b, ...v } : b)) }), kind = (i: number, v: Partial<Kind>) => setT({ ...t, kinds: t.kinds.map((b, k) => (k === i ? { ...b, ...v } : b)) });
  const days = (label: string, v: number, onText: (n: number) => void) => <Text type="number" step={1} min={0} max={60} disabled={!d.can} aria-label={label} value={Number.isNaN(v) ? '' : v} onText={(x) => onText(number(x))} />;
  return <div className="pl-leads">
    <Tools>
      <Tabs<Show> value={show} onChange={setShow} items={[['normal', 'Normal days'], ['shortest', 'Shortest days']]} />
      <span className="spacer" />
      {d.changed && <small>Changed by {d.changed.by || 'Planning'}, {fmtDate(d.changed.at)}</small>}
      {d.can && !first && <Button disabled={busy} onClick={() => setT(structuredClone(d.first))}>Back to 2026 figures</Button>}
      {d.can && <Button variant="primary" disabled={busy || !dirty} onClick={save}>Save</Button>}
    </Tools>
    {table('kg', 'Fabric, days by kg')}
    {table('qty', 'Garment, days by pieces')}
    <div className="pl-lead2">
      <section className="pl-lead"><h3>Same for every quantity</h3><div className="pl-grid" data-no-export><table><thead><tr><th>Step</th><th>Normal</th><th>Shortest</th></tr></thead><tbody>{d.rows.filter((r) => r.basis === 'one').map((r) => <tr key={r.key}>{head(r)}{cell(r, 'normal', 0)}{cell(r, 'shortest', 0)}</tr>)}</tbody></table></div></section>
      <section className="pl-lead"><h3>Buyers</h3><div className="pl-grid" data-no-export><table><thead><tr><th>Buyer</th><th>Final to ex-factory</th><th>Ex-factory to ship</th><th /></tr></thead><tbody>
        {t.buyers.map((b, i) => <tr key={i}><td><Text disabled={!d.can} aria-label="Buyer" value={b.name} onText={(v) => buyer(i, { name: v, ...(b.words || !b.name ? { words: v } : {}) })} /></td><td>{days(`${b.name}, final to ex-factory`, b.finalToEx, (n) => buyer(i, { finalToEx: n }))}</td><td>{days(`${b.name}, ex-factory to ship`, b.exToShip, (n) => buyer(i, { exToShip: n }))}</td><td>{d.can && i < t.buyers.length - 1 && <Button size="sm" aria-label={`Remove ${b.name}`} onClick={() => setT({ ...t, buyers: t.buyers.filter((_, k) => k !== i) })}>✕</Button>}</td></tr>)}
      </tbody></table></div>{d.can && <Button size="sm" onClick={() => setT({ ...t, buyers: [{ name: '', words: '', finalToEx: 2, exToShip: 0 }, ...t.buyers] })}>+ Buyer</Button>}</section>
    </div>
    <section className="pl-lead"><h3>Fabric, print and embroidery types</h3><div className="pl-grid is-kinds" data-no-export><table><thead><tr><th>Type</th><th>Step</th><th>Words in the job</th><th>Extra days</th><th>Made</th><th /></tr></thead><tbody>
      {t.kinds.map((k, i) => <tr key={i}><td><Text disabled={!d.can} aria-label="Type" value={k.name} onText={(v) => kind(i, { name: v })} /></td><td><Pick disabled={!d.can} aria-label={`${k.name}, step`} value={k.step} onText={(v) => kind(i, { step: v })} options={STEP} /></td><td><Text disabled={!d.can} aria-label={`${k.name}, words`} value={k.words} onText={(v) => kind(i, { words: v })} /></td><td>{days(`${k.name}, extra days`, k.days, (n) => kind(i, { days: n }))}</td><td><Pick disabled={!d.can} aria-label={`${k.name}, made`} value={k.place} onText={(v) => kind(i, { place: v })} options={PLACE} /></td><td>{d.can && <Button size="sm" aria-label={`Remove ${k.name}`} onClick={() => setT({ ...t, kinds: t.kinds.filter((_, n) => n !== i) })}>✕</Button>}</td></tr>)}
    </tbody></table></div>{d.can && <Button size="sm" onClick={() => setT({ ...t, kinds: [...t.kinds, { name: '', words: '', step: 'printing', days: 0, place: '' }] })}>+ Type</Button>}</section>
  </div>;
}
