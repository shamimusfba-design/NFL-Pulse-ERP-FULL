'use client';
import React, { useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { group } from '../../lib/ie';
import { Breakdown, isOpen, MachineData, minutes, placeOf, spent, TypeRow, waited } from '../../lib/machines';
import { Facts, Field, kg, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { Button } from '../ui';

const PROBLEMS = ['Thread breaks', 'Needle breaks', 'Skipped stitch', 'Oil leak', 'Motor or power', 'Noise or jam', 'Tension or feed'];
/** Time fields hold Dhaka time, whatever the clock of the PC says. */
const local = (t: number | string = Date.now()) => new Date(+new Date(t) + 6 * 3600_000).toISOString().slice(0, 16), iso = (v: string) => `${v}:00+06:00`;
export const stamp = (t: string | null) => { if (!t) return ''; const v = local(t); return `${fmtDate(v.slice(0, 10))} ${v.slice(11)}`; };
/** The factory with the most lines comes first. */
const factoriesOf = (d: MachineData) => [...group([...d.lines, ...d.types], (x) => x.factory)].sort((a, b) => b[1].length - a[1].length).map(([k]) => k);
type P = { data: MachineData; onClose: () => void; onDone: (text: string) => void };
const Time = ({ label, value, onText }: { label: string; value: string; onText: (v: string) => void }) => <Field label={label}><Text type="datetime-local" required value={value} max={local()} onText={onText} /></Field>;
const List = ({ id, items }: { id: string; items: string[] }) => <datalist id={id}>{items.map((x) => <option key={x} value={x} />)}</datalist>;

export function ReportPanel({ data, onClose, onDone }: P) {
  const [f, setF] = useState({ line: '', floor: '', machineId: '', machineNo: '', problem: '', at: local() }), set = (p: Partial<typeof f>) => setF({ ...f, ...p }), l = data.lines.find((x) => x.key === f.line), types = data.types.filter((t) => !l || t.factory === l.factory), many = new Set(data.types.map((t) => t.factory)).size > 1;
  return (
    <SidePanel title="Machine broken" onClose={onClose} saveLabel="Report" onSave={async () => { await post('/maintenance/breakdowns', { machineId: f.machineId, machineNo: f.machineNo, ...(f.line ? { line: f.line } : { floor: f.floor }), problem: f.problem, reportedAt: iso(f.at) }); onDone(`${data.types.find((t) => t.id === f.machineId)?.name} reported`); }}>
      <Field label="Line"><Pick value={f.line} empty="Not on a line" onText={(line) => { const n = data.lines.find((x) => x.key === line), t = data.types.find((x) => x.id === f.machineId); set({ line, ...(n && t && t.factory !== n.factory ? { machineId: '' } : {}) }); }} options={data.lines.map((x) => [x.key, `${x.line} · ${x.floor}${x.factory === 'NFL' ? '' : ` · ${x.factory}`}`])} /></Field>
      {f.line ? <Field label="Floor"><Text disabled value={l?.floor || ''} onText={() => {}} /></Field> : <Field label="Place"><Text required maxLength={60} value={f.floor} onText={(floor) => set({ floor })} placeholder="Cutting" /></Field>}
      <Field label="Machine"><Pick required value={f.machineId} empty="Select" onText={(machineId) => set({ machineId })} options={types.map((t) => [t.id, many && !l ? `${t.name} · ${t.factory}` : t.name])} /></Field><Field label="Machine no."><Text maxLength={40} value={f.machineNo} onText={(machineNo) => set({ machineNo })} /></Field>
      <Field label="Problem"><Text required minLength={2} maxLength={160} list="mc-problems" value={f.problem} onText={(problem) => set({ problem })} /></Field><Time label="Since" value={f.at} onText={(at) => set({ at })} /><List id="mc-problems" items={PROBLEMS} />
    </SidePanel>
  );
}

/** One breakdown: the next step only. */
export function RepairPanel({ data, row, now, onClose, onDone }: P & { row: Breakdown; now: number }) {
  const edit = data.can.edit, open = isOpen(row), started = !!row.startedAt, [undo, setUndo] = useState(false), [why, setWhy] = useState(''), [f, setF] = useState({ mechanic: '', at: local(), work: '', parts: '', stop: '', people: '' }), set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const own = open && !started && row.reportedById === data.me, canUndo = !row.cancelledAt && (edit || own), path = `/maintenance/breakdowns/${row.id}`, undoText = open ? 'Cancel report' : 'Open again', name = `${row.type}${row.machineNo ? ` ${row.machineNo}` : ''}`;
  const save = async () => {
    if (undo) { await post(`${path}/${open ? 'cancel' : 'reopen'}`, { reason: why }); return onDone(open ? `${name}: report cancelled` : `${name}: repair open again`); }
    if (!started) { await post(`${path}/start`, { mechanic: f.mechanic, startedAt: iso(f.at) }); return onDone(`${name}: repair started`); }
    await post(`${path}/fix`, { fixedAt: iso(f.at), work: f.work, parts: f.parts, ...(N(f.stop) ? { stopMinutes: Math.round(N(f.stop)), people: Math.round(N(f.people)) } : {}) }); onDone(`${name} is working`);
  };
  return (
    <SidePanel title={name} onClose={onClose} onSave={undo || (open && edit) ? save : undefined} tone={undo ? 'danger' : 'primary'} saveLabel={undo ? undoText : started ? 'Repaired' : 'Start repair'} extra={canUndo && <Button type="button" onClick={() => setUndo(!undo)}>{undo ? 'Back' : undoText}</Button>}>
      <Facts rows={[['Place', `${placeOf(row)}${row.line ? ` · ${row.floor}` : ''}`], ['Problem', row.problem], ['Reported', [stamp(row.reportedAt), row.reportedBy].filter(Boolean).join(', ')], [started ? 'Waited' : 'Waiting', row.cancelledAt ? null : spent(waited(row, now))], ['Mechanic', row.mechanic], ['Repair started', stamp(row.startedAt)], ['Repaired', stamp(row.fixedAt)], ['Repair time', row.fixedAt && spent(minutes(row.startedAt!, row.fixedAt))], ['Work done', row.work], ['Parts', row.parts], ['Line stopped', row.stopMinutes && `${spent(row.stopMinutes)}, ${fmtNum(row.people)} people`], ['Cancelled', row.cancelReason]]} />
      {undo ? <Field label="Reason" wide><Text required minLength={2} maxLength={200} value={why} onText={setWhy} /></Field> : open && edit && (!started
        ? <><Field label="Mechanic"><Text required minLength={2} maxLength={80} list="mc-mechanics" value={f.mechanic} onText={(mechanic) => set({ mechanic })} /></Field><Time label="Repair started" value={f.at} onText={(at) => set({ at })} /><List id="mc-mechanics" items={[...new Set(data.breakdowns.map((b) => b.mechanic).filter(Boolean) as string[])].sort()} /></>
        : <><Field label="Work done" wide><Text required minLength={2} maxLength={300} value={f.work} onText={(work) => set({ work })} /></Field><Field label="Parts used"><Text maxLength={200} value={f.parts} onText={(parts) => set({ parts })} /></Field><Time label="Repaired" value={f.at} onText={(at) => set({ at })} />{row.line && <><Field label="Line stopped (minutes)"><Num step={1} max={960} value={f.stop} onText={(stop) => set({ stop })} /></Field><Field label="People waiting"><Num step={1} max={500} required={N(f.stop) > 0} disabled={!N(f.stop)} value={f.people} onText={(people) => set({ people })} /></Field></>}</>)}
    </SidePanel>
  );
}

export function TypePanel({ data, row, onClose, onDone }: P & { row: TypeRow | null }) {
  const edit = data.can.edit, factories = factoriesOf(data), [f, setF] = useState({ factory: row?.factory || factories[0] || 'NFL', name: row?.name || '', total: row?.listed ? String(row.total) : '', rent: row?.rent ? String(row.rent) : '', broken: row?.broken ? String(row.broken) : '', remarks: row?.remarks || '' }), set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  const body = (active: boolean) => ({ ...(row?.id ? { id: row.id } : {}), factory: f.factory, name: f.name, total: Math.round(N(f.total)), rent: Math.round(N(f.rent)), broken: active ? Math.round(N(f.broken)) : 0, remarks: f.remarks, active }), send = async (active: boolean) => { await post('/maintenance/types', body(active), 'PUT'); onDone(active ? `${f.name} saved` : `${f.name} removed from the list`); }, [remove, setRemove] = useState(false);
  const jobs = row ? data.plans.flatMap((p) => p.machines.filter((m) => m.key === row.key && p.factory === row.factory).map((m) => ({ p, qty: m.qty }))).sort((a, b) => a.p.start.localeCompare(b.p.start)) : [];
  return (
    <SidePanel title={row?.name || 'New machine type'} onClose={onClose} onSave={edit ? () => send(!remove) : undefined} tone={remove ? 'danger' : 'primary'} saveLabel={remove ? 'Remove from list' : 'Save'} extra={edit && row?.id && <Button type="button" onClick={() => setRemove(!remove)}>{remove ? 'Back' : 'Remove'}</Button>}>
      {row && <Facts rows={[['Factory', row.factory], ['Ready', fmtNum(row.ready)], ['Needed today', fmtNum(row.need)], ['Short', row.short ? fmtNum(row.short) : null], ['Most needed', !row.peakOn ? null : `${fmtNum(row.peak)} on ${fmtDate(row.peakOn)}`], ['Under repair', row.open ? fmtNum(row.open) : null], ['Last report', row.reportOn && fmtDate(row.reportOn)], ['File', row.file]]} />}
      {edit && !remove && <>
        <Field label="Machine type"><Text required minLength={2} maxLength={60} value={f.name} onText={set('name')} /></Field><Field label="Factory"><Pick value={f.factory} disabled={!!row} onText={set('factory')} options={factories} /></Field>
        <Field label="Own machines"><Num required step={1} value={f.total} onText={set('total')} /></Field><Field label="Rented"><Num step={1} value={f.rent} onText={set('rent')} /></Field><Field label="Broken today"><Num step={1} value={f.broken} onText={set('broken')} /></Field><Field label="Remarks"><Text maxLength={200} value={f.remarks} onText={set('remarks')} /></Field>
      </>}
      {jobs.length > 0 && <div className="fl-wide mc-scroll"><table className="mj-table" data-no-export><thead><tr><th>Line</th><th>Job</th><th>Sewing</th><th className="n">Machines</th></tr></thead><tbody>{jobs.slice(0, 60).map(({ p, qty }) => <tr key={p.styleId}><td>{p.line}</td><td>{p.jobNo}</td><td>{fmtDate(p.start)} to {fmtDate(p.finish)}</td><td className="n">{fmtNum(qty)}</td></tr>)}</tbody></table></div>}
    </SidePanel>
  );
}

type Read = { saved: boolean; days: number; date: string; rows: { type: string; total: number | null; broken: number; rent: number }[] };
export function ImportPanel({ data, onClose, onDone }: P) {
  const factories = factoriesOf(data), [file, setFile] = useState<File | null>(null), [factory, setFactory] = useState(factories[0] || 'NFL'), [date, setDate] = useState(local().slice(0, 10)), [read, setRead] = useState<Read | null>(null), [bad, setBad] = useState('');
  const send = (x: File, save: boolean, on = date, to = factory): Promise<Read> => { const b = new FormData(); b.append('file', x); b.append('factory', to); b.append('date', on); if (save) b.append('save', 'yes'); return api('/maintenance/import', { method: 'POST', body: b }); };
  const look = async (x: File | null, on = date, to = factory) => { setFile(x); setRead(null); setBad(''); if (x) try { setRead(await send(x, false, on, to)); } catch (e: any) { setBad(e.message); } };
  return (
    <SidePanel title="Daily machine report" onClose={onClose} disabled={!read || !file} saveLabel={read ? `Save ${read.rows.length} types` : 'Save'} onSave={async () => { const r = await send(file!, true); onDone(`${r.rows.length} machine types saved`); }}>
      <Field label="Factory"><Pick value={factory} onText={(v) => { setFactory(v); look(file, date, v); }} options={factories} /></Field><Field label="Date, if the sheet has none"><Text type="date" value={date} max={local().slice(0, 10)} onText={(v) => { if (v) { setDate(v); look(file, v); } }} /></Field>
      <Field label="Excel file" wide><input className="fl-input" type="file" accept=".xls,.xlsx,.xlsm" onChange={(e) => look(e.target.files?.[0] || null)} /></Field>
      {bad && <div className="fl-wide mc-bad" role="alert">{bad}</div>}
      {read && <><Facts rows={[['Report of', fmtDate(read.date)], ['Days in the file', read.days > 1 ? kg(read.days) : null], ['Machine types', kg(read.rows.length)]]} /><div className="fl-wide mc-scroll"><table className="mj-table" data-no-export><thead><tr><th>Machine</th><th className="n">Factory</th><th className="n">Broken</th><th className="n">Rent</th></tr></thead><tbody>{read.rows.map((r) => <tr key={r.type}><td>{r.type}</td><td className="n">{r.total === null ? '' : fmtNum(r.total)}</td><td className="n">{fmtNum(r.broken)}</td><td className="n">{fmtNum(r.rent)}</td></tr>)}</tbody></table></div></>}
    </SidePanel>
  );
}
