'use client';
import React from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { fmtDate, fmtNum } from '../../lib/format';
import { COMPANY, Figures, Head, Line, newLine, pcsPerHour, Sheet, TYPES } from '../../lib/bulletin';
import type { BankOperation } from '../../lib/ie';

export type Edit = { head: (k: keyof Head, v: string) => void; rows: (part: 'table' | 'manual', rows: Line[]) => void; bundle: (v: string) => void; /** fills a row from its typed SMV code */ byCode: (part: 'table' | 'manual', code: string) => Partial<Line> | null; /** buyer, job and quantity can be typed */ free: boolean; readOnly?: (keyof Head)[] };
const two = (v: number | null | undefined) => (v ? v.toFixed(2) : ''), pct = (v: number | null) => (v === null ? '' : `${Math.round(v * 100)}%`), qty = (v: number) => (v ? String(Math.round(v * 100) / 100) : '');

/** The factory's operation bulletin, line by line as on its Excel form. With `edit` the same cells take typing. */
export default function BulletinSheet({ head, sheet, f, changeover, edit }: { head: Head; sheet: Sheet; f: Figures; changeover: number | null; edit?: Edit }) {
  const line = (k: keyof Head, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (edit && !edit.readOnly?.includes(k) ? <input aria-label={label} value={String(head[k] ?? '')} onChange={(e) => edit.head(k, e.target.value)} {...more} /> : <b>{String(head[k] ?? '')}</b>);
  const facts = (rows: [string, React.ReactNode][]) => <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><i>:</i>{v}</dd></div>)}</dl>;
  const free = !!edit?.free, name = edit ? '26%' : '33%', act = edit ? <th className="act" aria-label="Row" /> : null;
  return <>
    <header className="ie-form-head"><strong>{COMPANY(head.line)}</strong><h1>Operation Bulletin / IE Bulletin</h1><p>Change Over Time = {edit ? <input aria-label="Changeover minutes" type="number" min={0} max={1000} placeholder={String(changeover ?? '')} value={head.changeover} onChange={(e) => edit.head('changeover', e.target.value)} /> : changeover ?? ''} Min</p></header>
    <div className="ie-form-facts">
      {facts([['Buyer', free ? line('buyer', 'Buyer', { list: 'ie-form-buyers', maxLength: 80 }) : <b>{head.buyer}</b>], ['Job & Style No', free ? <span className="two">{line('jobNo', 'Job', { maxLength: 40 })}<i>&amp;</i>{line('styleNo', 'Style', { maxLength: 80 })}</span> : <b>{head.jobNo} &amp; {head.styleNo}</b>], ['Garment Description', line('garment', 'Garment description', { maxLength: 160 })], ['Fabric Description', line('fabric', 'Fabric description', { maxLength: 160 })], ['Order Quantity (Pcs)', free ? <input aria-label="Order quantity" type="number" min={0} value={head.orderQty ?? ''} onChange={(e) => edit!.head('orderQty', e.target.value)} /> : <b>{fmtNum(head.orderQty)}</b>]])}
      {facts([['Line no', line('line', 'Line', { maxLength: 40 })], ['Total SMV', <b key="s">{two(f.smv)}</b>], ['Total Manpower', <b key="p">{qty(f.people)}</b>], ['Target Efficiency', <span key="e" className="pct">{line('efficiency', 'Target efficiency', { type: 'number', min: 1, max: 150 })}%</span>], ['Hourly Target (Pcs)', <b key="h">{f.perHour || ''}</b>], ['Date', <b key="d">{fmtDate(head.date)}</b>]])}
    </div>
    <div className="ie-form-scroll"><table className="ie-form-table">
      <colgroup><col style={{ width: '5%' }} /><col style={{ width: name }} /><col style={{ width: '7.5%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '8%' }} /><col style={{ width: '7.5%' }} /><col style={{ width: '8%' }} /><col />{edit && <col style={{ width: 116 }} />}</colgroup>
      <thead><tr><th>SL No</th><th>Process Description</th><th>SMV</th><th>Type Of M/C</th><th>No. Of M/C</th><th>Target Pcs P/Hr.</th><th>No of Operator</th><th>SMV Ref. Code</th><th>Remarks</th>{act}</tr></thead>
      <tbody>
        <Rows part="table" rows={sheet.table} need={f.needed} edit={edit} />
        <tr><td>*</td><td className="l">Bundle Handing Time</td><td>{edit ? <input aria-label="Bundle time" type="number" step="any" min={0} placeholder={two(f.bundle)} value={sheet.bundle} onChange={(e) => edit.bundle(e.target.value)} /> : two(f.bundle)}</td><td /><td>{two(f.calculated)}</td><td /><td /><td /><td />{edit && <td className="act" />}</tr>
        <tr className="total"><td colSpan={2}>Total</td><td>{two(f.tableSmv)}</td><td /><td>{f.machineQty || ''}</td><td /><td>{qty(f.operators)}</td><td /><td />{edit && <td className="act" />}</tr>
      </tbody>
    </table></div>
    <div className="ie-form-mid">
      <table className="ie-form-table"><tbody>{f.summary.map((m) => <tr key={m.type}><td className="l">{m.type}</td><td /><td>{m.qty}</td></tr>)}<tr><td className="l">Folder</td><td>{f.folders.size}</td><td>{f.folders.qty}</td></tr></tbody></table>
      <table className="ie-form-table"><thead><tr><th colSpan={3}>Balancing Loss</th></tr></thead><tbody><tr><td>Operator</td><td>Helper</td><td>Total</td></tr><tr><td>{pct(f.loss.operator)}</td><td>{pct(f.loss.helper)}</td><td>{pct(f.loss.total)}</td></tr></tbody></table>
    </div>
    <div className="ie-form-scroll"><table className="ie-form-table">
      <colgroup><col style={{ width: '5%' }} /><col style={{ width: name }} /><col style={{ width: '7.5%' }} /><col style={{ width: '9%' }} /><col style={{ width: '9%' }} /><col style={{ width: '7.5%' }} /><col style={{ width: '9%' }} /><col />{edit && <col style={{ width: 116 }} />}</colgroup>
      <thead><tr><th>SL.</th><th>Process Description ( Manual )</th><th>SMV</th><th>Required H/W</th><th>Target (Pcs) P/Hr.</th><th>Total H/W</th><th>SMV Ref. Code</th><th>REMARKS</th>{act}</tr></thead>
      <tbody><Rows part="manual" rows={sheet.manual} need={f.hand} edit={edit} /><tr className="total"><td colSpan={2}>Total</td><td>{two(f.manualSmv)}</td><td>{two(f.required)}</td><td /><td>{qty(f.helpers)}</td><td /><td />{edit && <td className="act" />}</tr></tbody>
    </table></div>
    <div className="ie-form-chart"><table className="ie-form-table"><tbody>{([['UCL', f.ucl], ['P.TIME', f.pitch], ['LCL', f.lcl]] as const).map(([k, v]) => <tr key={k}><td className="l">{k}</td><td>{two(v)}</td></tr>)}</tbody></table><PitchChart f={f} /></div>
    <footer className="ie-form-signs"><span>Prepared By<br />{edit ? line('preparedBy', 'Prepared by', { maxLength: 80 }) : head.preparedBy || <>&nbsp;</>}<br />Section IE</span><span>Technical Dept</span><span>Checked By</span><span>Authorized By</span></footer>
  </>;
}

function Rows({ part, rows, need, edit }: { part: 'table' | 'manual'; rows: Line[]; need: Map<string, number | null>; edit?: Edit }) {
  const manual = part === 'manual', set = (i: number, more: Partial<Line>) => edit!.rows(part, rows.map((r, n) => (n === i ? { ...r, ...more } : r)));
  const move = (i: number, by: number) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; edit!.rows(part, next); };
  return <>{rows.map((r, i) => {
    const name = r.operation || `${manual ? 'manual ' : ''}process ${i + 1}`;
    const cell = (k: 'operation' | 'machineType' | 'smv' | 'manpower' | 'code' | 'note', more: React.InputHTMLAttributes<HTMLInputElement> = {}) => {
      if (!edit) return k === 'smv' ? two(Number(r.smv)) : r[k];
      const El = k === 'smv' ? NumCell : 'input';
      return <El aria-label={`${k === 'operation' ? 'Name' : k === 'smv' ? 'SMV' : k === 'machineType' ? 'Type of M/C' : k === 'manpower' ? (manual ? 'H/W' : 'Operators') : k === 'code' ? 'SMV code' : 'Remarks'} of ${name}`} value={r[k]} maxLength={k === 'code' ? 20 : k === 'machineType' ? 60 : 120} {...more} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => set(i, { [k]: e.target.value, ...(k === 'code' && !r.operation.trim() ? edit.byCode(part, e.target.value) || {} : {}) })} />;
    };
    const number = { type: 'number', step: 'any', min: 0, inputMode: 'decimal' } as const, machines = need.get(r.id);
    return <tr key={r.id} className={edit && r.operation.trim() && !Number(r.smv) ? 'is-bare' : ''}>
      <td>{i + 1}</td><td className="l">{cell('operation')}</td><td>{cell('smv', number)}</td>{!manual && <td>{cell('machineType', { list: 'ie-form-types' })}</td>}<td>{machines ? two(machines) : ''}</td><td>{pcsPerHour(r.smv) ?? ''}</td><td>{cell('manpower', number)}</td><td>{cell('code')}</td><td className="l">{cell('note')}</td>
      {edit && <td className="act"><button type="button" aria-label={`Move ${name} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={14} /></button><button type="button" aria-label={`Move ${name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button><button type="button" aria-label={`Add a process under ${name}`} onClick={() => edit.rows(part, [...rows.slice(0, i + 1), newLine(), ...rows.slice(i + 1)])}><Plus size={14} /></button><button type="button" aria-label={`Remove ${name}`} onClick={() => edit.rows(part, rows.filter((_, n) => n !== i))}><X size={14} /></button></td>}
    </tr>;
  })}{edit && <tr className="add"><td /><td className="l"><button type="button" onClick={() => edit.rows(part, [...rows, newLine()])}><Plus size={14} />{manual ? 'Manual process' : 'Process'}</button></td><td colSpan={manual ? 7 : 8} /></tr>}</>;
}

/** Shows two decimals like the form, and the whole figure while it is typed. */
function NumCell({ value, ...p }: React.InputHTMLAttributes<HTMLInputElement>) {
  const [on, setOn] = React.useState(false), v = String(value ?? ''); return <input {...p} value={on || !v ? v : Number(v).toFixed(2)} onFocus={() => setOn(true)} onBlur={() => setOn(false)} />;
}

/** SMV of every process against the control limits, as the chart at the foot of the form. */
function PitchChart({ f }: { f: Figures }) {
  const p = f.points, w = 700, h = 74, left = 26, step = (w - left - 8) / Math.max(1, p.length), top = Math.max(0.5, Math.ceil(Math.max(f.ucl, ...p.map((x) => x.smv)) * 2) / 2), y = (v: number) => 6 + (h - 6) * (1 - v / top), x = (i: number) => left + step * (i + 0.5);
  if (!p.length) return <div />;
  return <svg data-fx viewBox={`0 0 ${w} 172`} role="img" aria-label="SMV of every process with the upper and lower limit">
    {[0, top / 2, top].map((v) => <g key={v}><line x1={left} x2={w} y1={y(v)} y2={y(v)} className="grid" /><text x={left - 4} y={y(v) + 3} textAnchor="end">{v}</text></g>)}
    {([f.ucl, f.lcl] as const).map((v) => <line key={v} x1={left} x2={w} y1={y(v)} y2={y(v)} className="limit" />)}<line x1={left} x2={w} y1={y(f.pitch)} y2={y(f.pitch)} className="pitch" />
    <polyline points={p.map((q, i) => `${x(i)},${y(q.smv)}`).join(' ')} />{p.map((q, i) => <g key={i}><rect x={x(i) - 2.5} y={y(q.smv) - 2.5} width={5} height={5}><title>{`${q.name}: ${q.smv}`}</title></rect><text transform={`translate(${x(i) + 2.5},${h + 5}) rotate(-90)`} textAnchor="end">{q.name.length > 20 ? `${q.name.slice(0, 19)}…` : q.name}</text></g>)}
  </svg>;
}
export const FormLists = ({ buyers }: { buyers: string[] }) => <><datalist id="ie-form-types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist><datalist id="ie-form-buyers">{buyers.map((t) => <option key={t} value={t} />)}</datalist></>;
/** A row out of the SMV data bank, its SMV cut by the usual percentage. */
export const fromBank = (o: BankOperation, cut: number): Partial<Line> => ({ code: o.code.replace(/^[HF](?=\d)/, ''), operation: o.operation, machineType: o.part === 'HAND' ? '' : o.machineType || (o.part === 'FINISHING' ? 'H/W' : ''), smv: String(Math.round(o.smv * (100 - cut) * 10) / 1000), manpower: '1', note: o.estimated ? 'Estimated' : '' });
