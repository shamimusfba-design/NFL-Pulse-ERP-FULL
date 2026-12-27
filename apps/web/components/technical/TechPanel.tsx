'use client';
import { X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { measureLines, SheetMeasures } from '../../lib/po-sheet';
import { countOut, Found, isOut, Measure, pasteMeasures, Point } from '../../lib/technical';
import { Facts, Field, LoadError, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import '../merch/merch.css';
import { todayDhaka } from '../production/floor';
import { Files } from '../sample/Files';
import type { JobFile } from '../sample/sample';
import { Alert, Badge, Button, Info } from '../ui';
import './technical.css';

type Check = { result: '' | 'OK' | 'PROBLEM'; note?: string; on?: string };
export type TechJob = {
  styleId: string; updatedAt?: string | null; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; printEmb: string; shipDate: string | null; sizes: string[]; colours: string[]; departments: string[]; files: JobFile[]; imageUrl: string | null; backImageUrl?: string | null; bottomImageUrl?: string | null; bottomBackImageUrl?: string | null; steps: Record<string, string>;
  size: { route: Route; checks: Record<string, Check>; log: Found[]; measure: { point: string; tol: number; spec: Record<string, number>; got: Record<string, number> }[]; accepted?: string; note?: string }; /** the measurement chart of the buyer's PO sheet */ sheetMeasures?: SheetMeasures[]; sizeBy: string | null; sizeOn: string | null;
  call: { date: string; time?: string; note?: string } | null; meeting: { date: string | null; time: string; note: string; people: string[]; by: string | null } | null; points: Point[];
  can: { size: boolean; call: boolean; meet: boolean; points: boolean; file: boolean; roles: string[]; backSize: boolean; backMeet: boolean };
};
type Route = 'FULL' | 'BULK';
type Todo = { text: string; owner: string; due: string };
const PAPERS: [string, string][] = [['SIZE_SET', 'Size set report'], ['MEASUREMENT', 'Measurement sheet'], ['ARTWORK', 'Artwork'], ['OTHER', 'Other']], NO_TODO: Todo = { text: '', owner: '', due: '' }, NO_ROW: Measure = { point: '', tol: '', spec: {}, got: {} };
const strings = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)]));
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <section className="tc-sec"><h3>{title}</h3>{children}</section>;

/** Size set, PP meeting and the points of the meeting of one job. */
export function TechPanel({ styleId, onClose, onSaved }: { styleId: string; onClose: () => void; onSaved: (text: string) => void }) {
  const [j, setJ] = useState<TechJob | null>(null), [error, setError] = useState(''), [checks, setChecks] = useState<Record<string, Check>>({}), [measure, setMeasure] = useState<Measure[]>([]), [accepted, setAccepted] = useState(''), [note, setNote] = useState(''), [route, setRoute] = useState<Route>('FULL');
  const [call, setCall] = useState({ date: '', time: '' }), [meet, setMeet] = useState({ date: todayDhaka(), time: '', note: '', people: [] as string[] }), [todo, setTodo] = useState<Todo[]>([NO_TODO]), [back, setBack] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(async (keep = false) => {
    try {
      const x: TechJob = await api(`/technical/jobs/${styleId}`); if (!x?.size) throw new Error('The ERP server is not connected'); setJ(x); setError(''); if (keep) return;
      setChecks(x.size.checks); setRoute(x.size.route); setMeasure(x.size.measure.length || x.steps.SIZE_SET !== 'READY' ? x.size.measure.map((m) => ({ point: m.point, tol: m.tol ? String(m.tol) : '', spec: strings(m.spec), got: strings(m.got) })) : measureLines(x.sheetMeasures)); setAccepted(x.size.accepted || ''); setNote(x.size.note || ''); setCall({ date: x.call?.date || '', time: x.call?.time || '' }); setMeet((m) => ({ ...m, time: x.call?.time || '', people: x.departments.filter((d) => (x.printEmb === 'None' ? !['Print', 'Embroidery'].includes(d) : true)) })); setTodo([NO_TODO]);
    } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  if (!j) return <SidePanel title="Technical" onClose={onClose}><div className="fl-wide"><LoadError error={error} retry={() => load()} /></div></SidePanel>;

  const path = `/technical/jobs/${styleId}`, name = displayJobNo(j.jobNo, j.buyer), sizeOpen = j.steps.SIZE_SET === 'READY', edit = sizeOpen && j.can.size, holds = j.steps.PP_MEETING === 'READY' && j.can.meet, held = j.meeting, sizes = [...new Set([...(j.sizes.length ? j.sizes : ['S', 'M', 'L', 'XL']), ...measure.flatMap((m) => Object.keys(m.spec))])];
  const list = Object.entries(checks), out = countOut(measure, sizes), direct = route === 'BULK', switched = route !== j.size.route, complete = (direct || !switched) && list.every(([, c]) => c.result === 'OK') && (direct || !!note.trim()) && (!out || !!accepted.trim());
  const run = async (text: string, f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); onSaved(`${name}: ${text}`); await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const saveSize = async () => { await post(`${path}/size-set`, { route, ...(switched && !direct ? {} : { checks }), measure, accepted, note, finish: complete }, 'PUT'); onSaved(`${name}: ${direct ? 'report correction' : 'size set'} ${complete ? 'finished' : 'saved'}`); await load(); };
  const hold = async () => { await post(`${path}/meeting`, { ...meet, points: todo.filter((t) => t.text.trim()) }); onSaved(`${name}: PP meeting held`); await load(); };
  const setCheck = (k: string, x: Partial<Check>) => setChecks({ ...checks, [k]: { ...checks[k], ...x } }), setRow = (i: number, x: Partial<Measure>) => setMeasure(measure.map((m, n) => (n === i ? { ...m, ...x } : m))), setPoint = (i: number, x: Partial<Todo>) => setTodo(todo.map((t, n) => (n === i ? { ...t, ...x } : t)));
  const paste = (i: number) => (e: React.ClipboardEvent) => { const t = e.clipboardData.getData('text'); if (!t.includes('\t')) return; const rows = pasteMeasures(t, sizes); if (rows.length) { e.preventDefault(); setMeasure([...measure.slice(0, i), ...rows, ...measure.slice(i + 1)].filter((m) => m.point)); } };

  if (back !== null) return <SidePanel title={`${name} · take back the ${j.can.backMeet ? 'PP meeting' : 'size set'}`} tone="danger" saveLabel="Take back" disabled={!back.trim()} onClose={() => setBack(null)} onSave={async () => { await post(`${path}/back`, { step: j.can.backMeet ? 'PP_MEETING' : 'SIZE_SET', reason: back }); setBack(null); onSaved(`${name}: taken back`); await load(); }}><Field label="Reason" wide><Text autoFocus required maxLength={300} value={back} onText={setBack} /></Field></SidePanel>;
  const points = (label: string) => <div className="tc-points" aria-label={label}>{todo.map((t, i) => <div key={i} className="tc-point"><Text aria-label="Point" placeholder="Point" maxLength={200} value={t.text} onText={(text) => setPoint(i, { text })} /><Pick aria-label="Who" value={t.owner} onText={(owner) => setPoint(i, { owner })} empty="Who" options={j.departments} /><Text type="date" aria-label="By" min={todayDhaka()} value={t.due} onText={(due) => setPoint(i, { due })} />{todo.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label="Remove point" onClick={() => setTodo(todo.filter((_, n) => n !== i))}><X size={14} /></Button>}</div>)}<Button type="button" size="sm" onClick={() => setTodo([...todo, NO_TODO])}>+ Point</Button></div>;
  return (
    <SidePanel title={`${name} · ${j.styleNo}`} onClose={onClose} onSave={edit ? saveSize : holds ? hold : undefined} saveLabel={edit ? (complete ? (direct ? 'Report corrected' : 'Finish size set') : 'Save') : 'Meeting held'} disabled={!edit && todo.some((t) => t.text.trim() && !t.owner)}
      extra={<>{(j.can.backMeet || j.can.backSize) && <Button type="button" onClick={() => setBack('')}>Take back</Button>}<Button type="button" onClick={() => window.open(`/print/pp-meeting/${styleId}`, '_blank')}>Print</Button></>}>
      <div className="fl-wide mj-wide tc-form">
        <LoadError error={error} retry={() => load(true)} />
        <div className="tc-head">{j.imageUrl && <img src={j.imageUrl} alt={j.styleNo} />}{([[j.backImageUrl, 'back'], [j.bottomImageUrl, 'bottom'], [j.bottomBackImageUrl, 'bottom back']] as const).map(([src, name]) => src && <img key={name} src={src} alt={`${j.styleNo}, ${name}`} />)}<Facts rows={[['Item', j.item], ['Order', `${fmtNum(j.qty)} pcs`], ['Print / emb', j.printEmb], ['Ship date', fmtDate(j.shipDate)], ['Colours', j.colours.join(', ')]]} /></div>
        <Files files={j.files} owner={{ styleId }} kinds={PAPERS} readOnly={!j.can.file} onChange={() => load(true)} />
        <Section title={direct ? 'Report correction' : 'Size set'}>
          {j.sizeOn && <p className="tc-done"><Badge tone="done">Finished</Badge> {fmtDate(j.sizeOn)} {j.sizeBy}</p>}
          {!sizeOpen && !j.sizeOn && <p className="tc-done">Opens after pre-production</p>}
          {sizeOpen && <div className="tc-way"><div className="fl-seg" role="group" aria-label="Way to bulk">{([['FULL', 'Size set'], ['BULK', 'Direct to bulk']] as const).map(([k, l]) => <button type="button" key={k} disabled={!edit} aria-pressed={route === k} onClick={() => { setRoute(k); setChecks(k === j.size.route ? j.size.checks : k === 'BULK' ? { 'Report correction': { result: '' } } : {}); }}>{l}</button>)}</div></div>}
          {(sizeOpen || j.sizeOn) && <div className="tc-checks">{list.map(([k, c]) => <div key={k}><b>{k}</b><div className="fl-seg" role="group" aria-label={k}>{(['OK', 'PROBLEM'] as const).map((r) => <button type="button" key={r} disabled={!edit} aria-pressed={c.result === r} className={r === 'OK' ? 'is-ok' : 'is-bad'} onClick={() => setCheck(k, { result: c.result === r ? '' : r, ...(r === 'OK' && c.result === 'PROBLEM' ? { note: '' } : {}) })}>{r === 'OK' ? 'OK' : 'Problem'}</button>)}</div>{edit || c.note ? <Text aria-label={`${k} note`} placeholder={c.result === 'PROBLEM' ? 'What is wrong' : 'Note'} readOnly={!edit} maxLength={300} value={c.note || ''} onText={(v) => setCheck(k, { note: v })} /> : <span />}<small>{c.on ? fmtDate(c.on) : ''}</small></div>)}</div>}
          {j.size.log.some((l) => l.fixedOn) && <ul className="tc-log">{j.size.log.filter((l) => l.fixedOn).map((l, i) => <li key={i}><b>{l.check}</b> {l.problem} <small>solved {fmtDate(l.fixedOn)}</small></li>)}</ul>}
          {measure.length > 0 && <div className="tc-scroll"><table className="mj-table tc-measure" aria-label="Measurements"><thead><tr><th>Measurement, cm</th><th>± Tol.</th>{sizes.map((s) => <th key={s} colSpan={2}>{s}</th>)}{edit && <th />}</tr><tr className="tc-sub"><th /><th />{sizes.map((s) => <React.Fragment key={s}><th>Sheet</th><th>Garment</th></React.Fragment>)}{edit && <th />}</tr></thead>
            <tbody>{measure.map((m, i) => <tr key={i}><td><Text aria-label="Measurement point" readOnly={!edit} value={m.point} onPaste={paste(i)} onText={(point) => setRow(i, { point })} /></td><td><Num aria-label="Tolerance" readOnly={!edit} value={m.tol} onText={(tol) => setRow(i, { tol })} /></td>{sizes.map((s) => <React.Fragment key={s}><td><Num aria-label={`${m.point} ${s} sheet`} readOnly={!edit} value={m.spec[s] || ''} onText={(v) => setRow(i, { spec: { ...m.spec, [s]: v } })} /></td><td><Num aria-label={`${m.point} ${s} garment`} className={isOut(m, s) ? 'is-out' : ''} readOnly={!edit} value={m.got[s] || ''} onText={(v) => setRow(i, { got: { ...m.got, [s]: v } })} /></td></React.Fragment>)}{edit && <td><Button type="button" size="sm" variant="quiet" aria-label={`Remove ${m.point || 'measurement'}`} onClick={() => setMeasure(measure.filter((_, n) => n !== i))}><X size={14} /></Button></td>}</tr>)}</tbody></table></div>}
          {edit && !direct && <div><Button type="button" size="sm" onClick={() => setMeasure([...measure, NO_ROW])}>+ Measurement</Button>{measure.length > 0 && <Info side="right" text="A table can be pasted from Excel in the first cell" />}</div>}
          {out > 0 && <><Alert tone="danger">{`${fmtNum(out)} outside the tolerance`}</Alert><Field label="Accepted by, and why" wide><Text readOnly={!edit} maxLength={300} value={accepted} onText={setAccepted} /></Field></>}
          {(edit || j.size.note) && <Field label="Report" wide><textarea className="fl-input" rows={3} readOnly={!edit} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        </Section>
        <Section title="PP meeting">
          {!held && j.call && (!j.can.call || holds) && <p className="tc-done"><Badge tone="info">Called</Badge> {fmtDate(j.call.date)} {j.call.time}</p>}
          {!held && !holds && j.can.call && j.steps.FILE_HANDOVER === 'DONE' && <div className="tc-call"><Field label="Meeting day"><Text type="date" min={todayDhaka()} value={call.date} onText={(date) => setCall({ ...call, date })} /></Field><Field label="Time"><Text type="time" value={call.time} onText={(time) => setCall({ ...call, time })} /></Field><Button type="button" disabled={busy || !call.date || (call.date === j.call?.date && call.time === (j.call?.time || ''))} onClick={() => run('meeting called', () => post(`${path}/meeting-call`, call, 'PUT'))}>{j.call ? 'Change' : 'Call'}</Button></div>}
          {!held && j.steps.SIZE_SET === 'DONE' && j.steps.THREAD !== 'DONE' && <Alert tone="warn">Thread consumption is still open at IE</Alert>}
          {holds && <><div className="tc-call"><Field label="Held on"><Text type="date" max={todayDhaka()} value={meet.date} onText={(date) => setMeet({ ...meet, date })} /></Field><Field label="Time"><Text type="time" value={meet.time} onText={(time) => setMeet({ ...meet, time })} /></Field></div>
            <div className="fl-chips" role="group" aria-label="Who was there">{j.departments.map((d) => <button type="button" key={d} aria-pressed={meet.people.includes(d)} onClick={() => setMeet({ ...meet, people: meet.people.includes(d) ? meet.people.filter((x) => x !== d) : [...meet.people, d] })}>{d}</button>)}</div>
            <Field label="Decisions" wide><textarea className="fl-input" rows={2} maxLength={300} value={meet.note} onChange={(e) => setMeet({ ...meet, note: e.target.value })} /></Field>{points('Points of the meeting')}</>}
          {held && <Facts rows={[['Held on', `${fmtDate(held.date)} ${held.time}`.trim()], ['Saved by', held.by], ['Who was there', held.people.join(', ')], ['Decisions', held.note]]} />}
          {j.points.length > 0 && <ul className="tc-list">{j.points.map((p) => <li key={p.id} className={p.done ? 'is-done' : p.due && p.due < todayDhaka() ? 'is-late' : ''}><label><input type="checkbox" checked={p.done} disabled={busy || !(j.can.points || j.can.roles.includes(p.owner))} onChange={() => run(p.done ? 'point opened again' : 'point done', () => post(`/technical/points/${p.id}`, { done: !p.done }, 'PUT'))} /><span>{p.text}</span></label><b>{p.owner}</b><small>{p.done ? `done ${fmtDate(p.doneOn)}` : p.due ? fmtDate(p.due) : ''}</small></li>)}</ul>}
          {held && j.can.points && <>{points('More points')}{todo.some((t) => t.text.trim()) && <Button type="button" variant="primary" disabled={busy || todo.some((t) => t.text.trim() && !t.owner)} onClick={() => run('points added', () => post(`${path}/points`, { points: todo.filter((t) => t.text.trim()) }))}>Add points</Button>}</>}
        </Section>
      </div>
    </SidePanel>
  );
}
