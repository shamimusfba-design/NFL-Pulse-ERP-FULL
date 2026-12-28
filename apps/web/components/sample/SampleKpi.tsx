'use client';
import { FileSpreadsheet } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { fmtNum } from '../../lib/format';
import { foundKpi, KPI_MAX, KpiField, kpiWith, monthBefore, RoomData } from '../../lib/room';
import { monthText } from '../../lib/week';
import { N, Num, post } from '../fabric/kit';
import { Button } from '../ui';
import { ProductionImport } from './ProductionImport';
import { RoomPage, RoomProps } from './room';

/** The results of each month. What the ERP or the factory's reports know stands grey in the box; a typed figure wins. */
export default function SampleKpi() { return <RoomPage title="Sample KPI">{(p) => <Page {...p} />}</RoomPage>; }
const FIELDS = Object.keys(KPI_MAX) as KpiField[], PAST = 12;
type Draft = Record<string, Partial<Record<KpiField | 'target', string>>>;
const monthsOf = (d: RoomData) => { const now = d.today.slice(0, 7), last = Array.from({ length: PAST + 1 }, (_, i) => monthBefore(now, i)); return [...new Set([...last, ...[...Object.keys(d.kpi.typed), ...Object.keys(d.kpi.file)].filter((m) => m <= now)])].sort().reverse(); };
const pct = (v: number | null) => (v === null ? '' : `${fmtNum(v, v % 1 ? 1 : 0)}%`), num = (v: number | null) => (v === null ? '' : String(v));

function Page({ d, saved }: RoomProps) {
  const [v, setV] = useState<Draft>({}), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), now = d.today.slice(0, 7), can = d.can.room || d.can.plan, had = JSON.stringify([d.kpi, d.months]);
  useEffect(() => { setV({}); }, [had]); // the saved figures are here
  const rows = useMemo(() => monthsOf(d).map((month) => ({ month, found: foundKpi(d, month), aim: d.months[month]?.pcs || null, typed: d.kpi.typed[month] || {} })), [d]);
  const lines = rows.map((r) => {
    const own = v[r.month] || {}, text = (f: KpiField) => own[f] ?? num(r.typed[f] ?? null), typed = Object.fromEntries(FIELDS.flatMap((f) => (text(f) === '' ? [] : [[f, N(text(f))]]))), target = own.target ?? num(r.aim);
    return { ...r, text, target, next: typed, k: kpiWith(r.month, N(target) || null, { ...r.found, ...typed }), changed: Object.keys(own).length > 0 };
  });
  const changed = lines.filter((l) => l.changed), wrong = changed.find((l) => (l.k.onTime || 0) > (l.k.delivered ?? Infinity)), set = (month: string, f: KpiField | 'target', x: string) => setV({ ...v, [month]: { ...v[month], [f]: x } });
  const save = async () => { setBusy(true); try { await post('/merch/sample-room/kpi', { typed: Object.fromEntries(changed.filter((l) => l.month < now).map((l) => [l.month, l.next])), targets: Object.fromEntries(changed.flatMap((l) => (N(l.target) ? [[l.month, N(l.target)]] : []))) }, 'PUT'); setV({}); saved('KPI saved'); } catch (e: any) { saved(e.message); } finally { setBusy(false); } };
  const box = (l: (typeof lines)[number], f: KpiField, name: string) => <td className={l.month < now && l.k[f] === null ? 'is-open' : undefined}><Num step={f === 'rft' ? 0.1 : 1} max={KPI_MAX[f]} disabled={!can || l.month >= now} aria-label={`${monthText(l.month)}, ${name}`} placeholder={num(l.found[f])} data-export={num(l.found[f])} value={l.text(f)} onText={(x) => set(l.month, f, x)} /></td>;
  return <div data-enter-area>
    <div className="nos-cmdbar fl-bar" style={{ margin: '0 0 10px', padding: 0 }}><span className="spacer" />{wrong && <span className="mj-bad" role="alert">{monthText(wrong.month)}: more styles on time than delivered</span>}{can && <><Button onClick={() => setOpen(true)}><FileSpreadsheet size={15} />Import</Button><Button variant="primary" data-enter="save" disabled={busy || !changed.length || !!wrong} onClick={save}>Save</Button></>}</div>
    <section className="sr-target sr-kpi" aria-label="KPI by month"><table>
      <thead><tr><th scope="col">Month</th>{['Target, pcs', 'Achieved, pcs', 'Achieved, %', 'Working days', 'Average a day', 'Delivered, styles', 'On time, styles', 'On time, %', 'RFT, %', 'Remake, pcs', 'Remake, %', 'Overtime, man-hours'].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{lines.map((l) => <tr key={l.month}><th scope="row">{monthText(l.month)}</th>
        <td className={l.month < now && !l.k.target ? 'is-open' : undefined}><Num step={1} max={KPI_MAX.made} disabled={!can || (!d.can.plan && !!l.aim)} aria-label={`${monthText(l.month)}, target`} value={l.target} onText={(x) => set(l.month, 'target', x)} /></td>
        {box(l, 'made', 'achieved pcs')}<td><strong>{pct(l.k.madePct)}</strong></td>{box(l, 'days', 'working days')}<td>{l.k.avg !== null && fmtNum(l.k.avg)}</td>
        {box(l, 'delivered', 'delivered styles')}{box(l, 'onTime', 'styles on time')}<td><strong>{pct(l.k.onTimePct)}</strong></td>
        {box(l, 'rft', 'RFT')}{box(l, 'remake', 'remake pcs')}<td><strong>{pct(l.k.remakePct)}</strong></td>{box(l, 'overtime', 'overtime')}</tr>)}</tbody>
    </table></section>
    {open && <ProductionImport today={d.today} onClose={() => setOpen(false)} onSaved={(t) => { setOpen(false); saved(t); }} />}
  </div>;
}
