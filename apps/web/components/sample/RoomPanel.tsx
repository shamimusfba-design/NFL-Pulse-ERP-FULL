'use client';
import React, { useState } from 'react';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import { Act, actsOf, RoomData, RoomRow } from '../../lib/room';
import { Facts, Field, LoadError, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Badge, Button, Choice } from '../ui';
import { ItemPicture } from './ItemPicture';
import { Approval, kindOf, send, TRIMS_MAP, TrimsBadge, Words } from './room';
import { StylePanel } from './StylePanel';

const STEPS: [Act, string][] = [['fabric', 'Fabric'], ['comments', 'Buyer comments'], ['pattern', 'Pattern'], ['cut', 'Cutting'], ['printOut', 'Print send'], ['printIn', 'Print ok'], ['embOut', 'Emb. send'], ['embIn', 'Emb. ok']], DUE = ['fabric', 'comments', 'pattern'];

/** One colour of a sample: its steps, what was sewn and delivered, the buyer's answer and the remarks. */
export function RoomPanel({ row, d, onPick, onClose, onSaved }: { row: RoomRow; d: RoomData; onPick: (id: string) => void; onClose: () => void; onSaved: (t: string) => void }) {
  const mates = d.rows.filter((r) => r.rowId === row.rowId), { can, today } = d, acts = actsOf(row), [all, setAll] = useState(false), [day, setDay] = useState(today), [error, setError] = useState(''), [busy, setBusy] = useState(false), [style, setStyle] = useState(false);
  const was = (what: string, on: string) => (what === 'SEW' ? d.made.find((m) => m.what === 'SEW' && m.key === row.key && m.day === on)?.qty : row.deliveries.find(([x]) => x === on)?.[1]) || 0;
  const [f, setF] = useState({ delayReason: row.delayReason || '', note: row.note || '', trims: row.trims || '' }), [said, setSaid] = useState<Record<string, string>>(Object.fromEntries(row.remarks)), [qty, setQty] = useState({ SEW: '', DELIVER: '' }), [answer, setAnswer] = useState({ result: '', comments: '', reason: '', remakeDue: '' });
  const keys = all ? mates.filter((r) => !r.ended).map((r) => r.key) : [row.key], go = async (work: () => Promise<string>) => { setBusy(true); setError(''); try { onSaved(await work()); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const step = (s: string, on: boolean) => go(() => send('steps', { keys, step: s, ...(on ? { day } : {}) }, on ? 'saved' : 'taken back')), may = (s: string) => can.room || (s.startsWith('print') && can.print) || (s.startsWith('emb') && can.emb);
  const steps = STEPS.filter(([s]) => (row.track as Record<string, string | undefined>)[s] || acts.includes(s)), sections = can.remark.filter((s) => (said[s] || '') !== (Object.fromEntries(row.remarks)[s] || '')), told = f.delayReason !== (row.delayReason || '') || f.note !== (row.note || ''), trims = f.trims !== (row.trims || '');
  const save = async () => {
    if (told) await send('note', { keys, delayReason: f.delayReason, note: f.note }, 'saved');
    for (const s of sections) await send('remark', { keys: [row.key], section: s, text: said[s] || '' }, 'saved');
    if (trims) await post('/merch/sample-tracking/materials', { ids: [row.rowId], trims: f.trims }, 'PATCH');
    if (answer.result) await send('approval', { key: row.key, ...answer, reason: answer.reason || undefined, remakeDue: answer.remakeDue || undefined, date: today }, 'saved');
    onSaved(`${row.styleNo} saved`); onClose();
  };
  if (style && row.sampleStyleId) return <StylePanel id={row.sampleStyleId} onClose={() => setStyle(false)} onChanged={onSaved} />;
  const made = (what: 'SEW' | 'DELIVER', name: string, left: number) => { const have = was(what, day), n = qty[what] === '' ? NaN : N(qty[what]); return <><Field label={`${name} on this day, pcs`}><Num step={1} max={left + have} placeholder={have ? fmtNum(have) : `${fmtNum(left)} left`} value={qty[what]} onText={(v) => setQty({ ...qty, [what]: v })} /></Field><Button type="button" disabled={busy || !day || !(n >= 0) || n === have} onClick={() => go(async () => { const t = await send('made', { what, day, rows: [{ key: row.key, qty: n }] }, 'saved'); setQty({ ...qty, [what]: '' }); return t; })}>Save {name.toLowerCase()}</Button></>; };
  return (
    <SidePanel title={`${row.styleNo} · ${kindOf(row)}`} onClose={onClose} onSave={can.room || can.trims || can.remark.length || (row.approval === 'Comments Due' && can.merch) ? save : undefined} disabled={!told && !sections.length && !trims && !answer.result} extra={row.sampleStyleId ? <Button type="button" onClick={() => setStyle(true)}>Open style</Button> : undefined}>
      <div className="sr-panel fl-wide">
        {error && <LoadError error={error} retry={() => setError('')} />}
        <div className="sr-head"><ItemPicture image={row.image} item={`${row.item} ${row.styleName || ''}`} styleNo={row.styleNo} /><div><Words words={row.now} late={row.late} /><span>Trims: <TrimsBadge value={row.trims} /></span><Approval value={row.approval} /></div></div>
        <Facts rows={[['Buyer', [row.buyer, row.brand].filter(Boolean).join(' · ')], ['Collection', row.coll], ['Item', row.item], ['Print / emb', [row.finish, row.place].filter(Boolean).join(', ')], ['Merchandiser', row.merchandiser], ['Work order', row.workOrderNo || row.sheetNo], ['Order sheet', fmtDate(row.received)], ['Expected delivery', fmtDate(row.expected)], ['Dyeing end', fmtDate(row.dyeEnd)], ['Sewing', [fmtDate(row.sewStart), fmtDate(row.sewEnd)].filter(Boolean).join(' to ')], ['Fabric required', [row.needKg === null ? '' : `${fmtNum(row.needKg, 1)} kg`, row.pieces].filter(Boolean).join(', ')], ['Dyeing delivery', row.dyedKg === null ? '' : `${fmtNum(row.dyedKg, 1)} kg`], ['Trims', row.trimsList], ['Remake', row.remakeReason], ["Buyer's comments", row.comments]]} />
        <table className="sr-rows"><thead><tr><th>Colour</th><th>Qty</th><th>Sewn</th><th>Delivered</th><th>Status</th></tr></thead><tbody>{mates.map((r) => <tr key={r.id} aria-current={r.id === row.id || undefined}><td>{r.id === row.id ? <b>{r.color}</b> : <button type="button" className="sd-num" onClick={() => onPick(r.id)}>{r.color}</button>}</td><td>{fmtNum(r.qty)}</td><td>{fmtNum(r.sewn)}</td><td>{r.deliveries.length ? r.deliveries.map(([x, n]) => `${fmtNum(n)}${x ? ` (${fmtDay(x)})` : ''}`).join(', ') : '0'}</td><td><Words words={r.now} late={r.late} /></td></tr>)}</tbody></table>
        {(can.room || can.print || can.emb) && (steps.length > 0 || acts.length > 0) && <>
          <div className="sr-make"><Field label="Day"><Text type="date" max={today} value={day} onText={setDay} /></Field>{can.room && mates.length > 1 && <label className="sm-all"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />All {fmtNum(mates.length)} colours</label>}</div>
          {steps.length > 0 && <div className="sr-steps">{steps.map(([s, name]) => { const on = (row.track as Record<string, string | undefined>)[s]; return <div key={s} className={on ? 'is-done' : undefined}><span>{name} <small>{on ? fmtDate(on) : 'due'}</small></span>{may(s) && !row.ended && (on ? !row.sewn && <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => step(s, false)}>{DUE.includes(s) ? 'Due again' : 'Take back'}</Button> : <Button type="button" size="sm" disabled={busy || !day} onClick={() => step(s, true)}>Ok</Button>)}</div>; })}</div>}
          {can.room && (acts.includes('sew') || (row.sewn > 0 && !row.ended)) && <div className="sr-make">{made('SEW', 'Sewing', row.qty - row.sewn)}</div>}
          {can.room && (acts.includes('deliver') || (row.sent > 0 && !row.result)) && <div className="sr-make">{made('DELIVER', 'Delivery', row.qty - row.sent)}</div>}
        </>}
      </div>
      {row.approval === 'Comments Due' && (can.room || can.merch) && <><h3 className="sm-sec">Buyer approval</h3><Field label="Buyer's answer"><Pick value={answer.result} empty="Pending" options={[['APPROVED', 'Approved'], ['REVISE', 'Revised, make again']]} onText={(result) => setAnswer({ ...answer, result })} /></Field>
        {answer.result === 'REVISE' && <><Field label="Remake reason"><Choice list="SAMPLE_REMAKE" maxLength={80} value={answer.reason} onText={(reason) => setAnswer({ ...answer, reason })} /></Field><Field label="Expected delivery of the remake"><Text type="date" min={today} required value={answer.remakeDue} onText={(remakeDue) => setAnswer({ ...answer, remakeDue })} /></Field></>}
        {answer.result && <Field label="Comments" wide><Text maxLength={300} required={answer.result === 'REVISE' && !answer.reason} value={answer.comments} onText={(comments) => setAnswer({ ...answer, comments })} /></Field>}</>}
      {(can.room || can.trims || can.remark.length > 0) && <h3 className="sm-sec">Remarks</h3>}
      {can.trims && <Field label="Trims status"><Pick value={f.trims} empty="No update" options={Object.keys(TRIMS_MAP).map((k): [string, string] => [k, TRIMS_MAP[k][0]])} onText={(v) => setF({ ...f, trims: v })} /></Field>}
      {can.room && <><Field label="Delay reason"><Choice list="SAMPLE_DELAY" maxLength={80} value={f.delayReason} onText={(v) => setF({ ...f, delayReason: v })} /></Field><Field label="Sample room" wide><Text maxLength={300} value={f.note} onText={(v) => setF({ ...f, note: v })} /></Field></>}
      {can.remark.map((s) => <Field key={s} label={s} wide><Text maxLength={300} value={said[s] || ''} onText={(v) => setSaid({ ...said, [s]: v })} /></Field>)}
      {row.remarks.filter(([s]) => !can.remark.includes(s)).map(([s, v]) => <p key={s} className="ot-facts fl-wide"><b>{s}</b>: {v}</p>)}
    </SidePanel>
  );
}
