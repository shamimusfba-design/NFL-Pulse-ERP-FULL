'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum, fmtDay } from '../../lib/format';
import { Dept, HrDay, Paper, paperState } from '../../lib/hr';
import { showPct } from '../../lib/quality';
import { Facts, Field, Pick, post, SidePanel, StatusMap, statusText, Text } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Chart, RED } from '../reports/charts';
import { Button } from '../ui';

export const hours = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} h`);
export const PAPER: StatusMap = { VALID: ['Valid', 'green'], SOON: ['Renew soon', 'amber'], APPLIED: ['Applied', 'blue'], EXPIRED: ['Expired', 'red'], NONE: ['No expiry', null] };
export const KIND: [string, string][] = [['LICENCE', 'Licence'], ['CERTIFICATE', 'Certificate'], ['AUDIT', 'Audit']];
type Base = { can: boolean; onClose: () => void; onDone: (t: string) => void };

export function DeptPanel({ dept, days, onClose }: { dept: Dept; days: HrDay[]; onClose: () => void }) {
  const own = days.filter((x) => x.factory === dept.factory && x.department === dept.name).slice(-45);
  return (
    <SidePanel title={dept.name} onClose={onClose}>
      <Facts rows={[['Factory', dept.factory], ['On roll', fmtNum(dept.roll)], ['Present', dept.days ? `${fmtNum(dept.present)} (${showPct(dept.pct)})` : 'Not entered'], ['Absent', dept.days ? `${fmtNum(dept.absent)} (${showPct(dept.absentPct)})` : null], ['Leave', dept.days ? fmtNum(dept.leave) : null], ['Late', dept.days ? fmtNum(dept.late) : null], ['Overtime', dept.days ? `${fmtNum(dept.ot)} h, ${hours(dept.otEach)} each` : null], ['Joined / left', dept.days ? `${fmtNum(dept.joined)} / ${fmtNum(dept.quit)}` : null], ['Remarks', dept.remarks || null]]} />
      {own.length > 1 && <div className="fl-wide"><Chart title="Absent, last 45 days" height={170} line data={own.map((x) => ({ name: fmtDay(x.date), absent: x.onRoll - x.present - x.leave }))} series={[['absent', 'Absent', RED]]} /></div>}
      <div className="fl-wide hr-scroll"><table className="mj-table" data-no-export><thead><tr><th>Day</th><th className="n">Roll</th><th className="n">Present</th><th className="n">Leave</th><th className="n">Overtime</th><th>By</th></tr></thead><tbody>{[...own].reverse().map((x) => <tr key={x.date}><td>{fmtDate(x.date)}</td><td className="n">{fmtNum(x.onRoll)}</td><td className="n">{fmtNum(x.present)}</td><td className="n">{fmtNum(x.leave)}</td><td className="n">{fmtNum(x.otHours)}</td><td>{x.by}</td></tr>)}</tbody></table></div>
    </SidePanel>
  );
}

type Old = { id: string; referenceNo: string | null; issuedOn: string | null; expiresOn: string | null };
export function PaperPanel({ paper, factories, departments, can, onClose, onDone, onChanged }: Base & { paper: Paper | null; factories: string[]; departments: string[]; /** a point was added or closed: load again, keep the panel */ onChanged: (t: string) => void }) {
  const p = paper, [f, setF] = useState({ kind: p?.kind || 'LICENCE', factoryCode: p?.factoryCode || 'NFL', name: p?.name || '', authority: p?.authority || '', referenceNo: p?.referenceNo || '', issuedOn: p?.issuedOn || '', expiresOn: p?.expiresOn || '', appliedOn: p?.appliedOn || '', responsible: p?.responsible || '', note: p?.note || '' });
  const [renew, setRenew] = useState(false), [old, setOld] = useState<Old[]>([]), [error, setError] = useState(''), [add, setAdd] = useState<{ point: string; department: string; responsible: string; dueOn: string } | null>(null), [doing, setDoing] = useState<{ id: string; note: string } | null>(null);
  const id = p?.id; useEffect(() => { if (id) api(`/hr/compliance/${id}/history`).then((x) => Array.isArray(x) && setOld(x)).catch(() => {}); }, [id]);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v }), send = (more = {}) => post(p ? `/hr/compliance/${p.id}` : '/hr/compliance', { ...f, ...more }, p ? 'PUT' : 'POST'), run = (x: Promise<unknown>, then: () => void) => x.then(() => { setError(''); then(); }).catch((e) => setError(e.message));
  const field = (k: keyof typeof f, label: string, max: number, wide = false, more = {}) => <Field label={label} wide={wide}><Text maxLength={max} value={f[k]} disabled={!can} onText={set(k)} {...more} /></Field>, date = (k: 'issuedOn' | 'expiresOn' | 'appliedOn', label: string, required = false) => <Field label={label}><Text type="date" value={f[k]} required={required} disabled={!can} max={k === 'appliedOn' ? todayDhaka() : undefined} onText={set(k)} /></Field>;
  const actions = can && p && !renew && <><Button type="button" onClick={() => { setRenew(true); setF({ ...f, referenceNo: '', issuedOn: '', expiresOn: '', appliedOn: '' }); }}>Renewed</Button><Button type="button" variant="quiet" onClick={() => run(send({ active: false }), () => onDone('Moved to history'))}>Close record</Button></>;
  return (
    <SidePanel title={p ? p.name : 'New licence or audit'} onClose={onClose} saveLabel={renew ? 'Save new paper' : 'Save'} onSave={can ? async () => { await send(renew ? { renew: true } : {}); onDone(renew ? 'Renewed' : 'Saved'); } : undefined} extra={actions || undefined}>
      {error && <p className="fl-wide mj-bad" role="alert">{error}</p>}
      {p && <Facts rows={[['Status', statusText(PAPER, paperState(p))], ['Days left', p.daysLeft === null ? null : fmtNum(p.daysLeft)], ...(renew ? [['Old number', p.referenceNo], ['Old expiry', fmtDate(p.expiresOn)]] as [string, React.ReactNode][] : [])]} />}
      {!renew && <>{field('name', 'Name', 160, true, { required: true, minLength: 2 })}<Field label="Kind"><Pick value={f.kind} disabled={!can} onText={set('kind')} options={KIND} /></Field><Field label="Factory"><Pick value={f.factoryCode} disabled={!can} onText={set('factoryCode')} options={factories} /></Field>{field('authority', 'Issued by', 160, true)}</>}
      {field('referenceNo', renew ? 'New number' : 'Number', 80)}{date('issuedOn', 'Issued', renew)}{date('expiresOn', 'Expires', renew)}
      {!renew && <>{p && date('appliedOn', 'Renewal applied on')}{field('responsible', 'Responsible', 80)}{field('note', 'Note', 300, true)}</>}
      {old.length > 0 && <div className="fl-wide"><h4 className="hr-h">Before</h4><table className="mj-table" data-no-export><thead><tr><th>Number</th><th>Issued</th><th>Expired</th></tr></thead><tbody>{old.map((o) => <tr key={o.id}><td>{o.referenceNo}</td><td>{fmtDate(o.issuedOn)}</td><td>{fmtDate(o.expiresOn)}</td></tr>)}</tbody></table></div>}
      {p && !renew && <div className="fl-wide"><h4 className="hr-h">Audit points{can && !add && <Button type="button" size="sm" onClick={() => setAdd({ point: '', department: '', responsible: '', dueOn: '' })}>+ Point</Button>}</h4>
        {add && <div className="hr-point is-new"><Text aria-label="Point" placeholder="What the audit found" maxLength={300} value={add.point} onText={(point) => setAdd({ ...add, point })} /><Text aria-label="Department of the point" placeholder="Department" list="hr-departments" maxLength={80} value={add.department} onText={(department) => setAdd({ ...add, department })} /><Text aria-label="Person of the point" placeholder="Responsible" maxLength={80} value={add.responsible} onText={(responsible) => setAdd({ ...add, responsible })} /><Text type="date" aria-label="Due" value={add.dueOn} onText={(dueOn) => setAdd({ ...add, dueOn })} /><datalist id="hr-departments">{departments.map((d) => <option key={d} value={d} />)}</datalist><Button type="button" size="sm" variant="primary" disabled={add.point.trim().length < 3 || !add.department.trim() || !add.dueOn} onClick={() => run(post(`/hr/compliance/${p.id}/findings`, add), () => { setAdd(null); onChanged('Point added'); })}>Add</Button><Button type="button" size="sm" variant="quiet" onClick={() => setAdd(null)}>Cancel</Button></div>}
        {[...p.findings].sort((a, b) => Number(!!a.doneOn) - Number(!!b.doneOn)).map((x) => { const late = !x.doneOn && x.dueOn < todayDhaka(); return <div key={x.id} className={`hr-point ${x.doneOn ? 'is-done' : late ? 'is-late' : ''}`}><strong>{x.point}</strong><span>{[x.department, x.responsible, x.doneOn ? `Done ${fmtDate(x.doneOn)}: ${x.doneNote}` : `Due ${fmtDate(x.dueOn)}`].filter(Boolean).join(' · ')}</span>
          {can && (doing?.id === x.id ? <><Text aria-label="What was done" placeholder="What was done" maxLength={300} value={doing.note} onText={(note) => setDoing({ id: x.id, note })} /><Button type="button" size="sm" variant="primary" disabled={!doing.note.trim()} onClick={() => run(post(`/hr/findings/${x.id}`, { done: true, note: doing.note }, 'PUT'), () => { setDoing(null); onChanged('Point closed'); })}>Save</Button></> : x.doneOn ? <Button type="button" size="sm" variant="quiet" onClick={() => run(post(`/hr/findings/${x.id}`, { done: false }, 'PUT'), () => onChanged('Point opened again'))}>Open again</Button> : <Button type="button" size="sm" onClick={() => setDoing({ id: x.id, note: '' })}>Done</Button>)}</div>; })}
        {!p.findings.length && !add && <p className="hr-none">None</p>}
      </div>}
    </SidePanel>
  );
}

type Read = { days: number; date: string; problems: string[]; rows: { department: string; onRoll: number; present: number; leave: number; late: number; otHours: number }[] };
export function ImportPanel({ factories, onClose, onDone }: Omit<Base, 'can'> & { factories: string[] }) {
  const [file, setFile] = useState<File | null>(null), [factory, setFactory] = useState('NFL'), [date, setDate] = useState(todayDhaka()), [read, setRead] = useState<Read | null>(null), [bad, setBad] = useState('');
  const send = (x: File, save: boolean, on: string): Promise<Read> => { const b = new FormData(); b.append('file', x); b.append('factory', factory); b.append('date', on); if (save) b.append('save', 'yes'); return api('/hr/attendance-import', { method: 'POST', body: b }); };
  const look = async (x: File | null, on = date) => { setFile(x); setRead(null); setBad(''); if (x) try { setRead(await send(x, false, on)); } catch (e: any) { setBad(e.message); } };
  const total = useMemo(() => (k: 'onRoll' | 'present' | 'leave' | 'late' | 'otHours') => (read?.rows || []).reduce((a, r) => a + r[k], 0), [read]);
  return (
    <SidePanel title="Daily attendance" onClose={onClose} disabled={!read || !file || read.problems.length > 0} saveLabel={read ? (read.days > 1 ? `Save ${read.days} days` : `Save ${read.rows.length} departments`) : 'Save'} onSave={async () => { const r = await send(file!, true, date); onDone(r.days > 1 ? `${r.days} days saved` : 'Attendance saved'); }}>
      <Field label="Factory"><Pick value={factory} onText={setFactory} options={factories} /></Field><Field label="Date, if the sheet has none"><Text type="date" value={date} max={todayDhaka()} onText={(v) => { if (v) { setDate(v); look(file, v); } }} /></Field>
      <Field label="Excel file" wide><input className="fl-input" type="file" accept=".xls,.xlsx,.xlsm" onChange={(e) => look(e.target.files?.[0] || null)} /></Field>
      {(bad || !!read?.problems.length) && <div className="fl-wide mj-bad" role="alert">{bad || read!.problems.map((x) => <div key={x}>{x}</div>)}</div>}
      {read && <><Facts rows={[['Attendance of', fmtDate(read.date)], ['Days in the file', read.days > 1 ? fmtNum(read.days) : null], ['Present', `${fmtNum(total('present'))} of ${fmtNum(total('onRoll'))}`]]} /><div className="fl-wide hr-scroll"><table className="mj-table" data-no-export><thead><tr><th>Department</th><th className="n">Roll</th><th className="n">Present</th><th className="n">Leave</th><th className="n">Late</th><th className="n">Overtime</th></tr></thead><tbody>{read.rows.map((r) => <tr key={r.department}><td>{r.department}</td><td className="n">{fmtNum(r.onRoll)}</td><td className="n">{fmtNum(r.present)}</td><td className="n">{fmtNum(r.leave)}</td><td className="n">{fmtNum(r.late)}</td><td className="n">{fmtNum(r.otHours)}</td></tr>)}</tbody></table></div></>}
    </SidePanel>
  );
}
