'use client';
import React, { useMemo, useState } from 'react';
import { fmtDate, fmtNum } from '../../lib/format';
import { Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Text, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { FACTORIES } from '../../lib/quality';
import Shell from '../Shell';
import { Button, DataGrid, FactorySelect, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useCross, useToast, FilterRow, useFresh } from '../ui';
import '../quality/quality.css';
import './ie.css';

type LineRow = { name: string; floor: { code: string; name: string; section: { code: string; factory: { code: string } } } };
export const isIe = (me: any) => (me?.user?.roles || []).some((r: string) => ['ADMIN', 'IE'].includes(r));
export const sorted = (v: (string | null | undefined)[]) => [...new Set(v.filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const useMasters = (lines: LineRow[] = []) => { const real = lines.filter((l) => l.floor.section.code !== 'SEW-TNA'); return { floorsOf: (factory: string) => sorted(real.filter((l) => l.floor.section.factory.code === factory).map((l) => l.floor.code)), linesOf: (factory: string, floor: string) => sorted(real.filter((l) => l.floor.section.factory.code === factory && (!floor || l.floor.code === floor)).map((l) => l.name)) }; };
/** One select per filter. A choice that would show nothing is not offered. */
export function useFilters<T>(rows: T[], keys: [string, string, (r: T) => string | null | undefined][], text: (r: T) => string) {
  const [f, setF] = useState<Record<string, string>>({}), [q, setQ] = useState(''), words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const pass = (r: T, skip?: string) => keys.every(([k, , get]) => k === skip || !f[k] || get(r) === f[k]) && words.every((w) => text(r).toLowerCase().includes(w)), on = q || Object.values(f).some(Boolean);
  const bar = <FilterRow><Text aria-label="Search" placeholder="Search" className={q ? 'is-on' : ''} value={q} onText={setQ} />{keys.map(([k, label, get]) => k === 'factory' ? <FactorySelect key={k} value={f[k] || ''} onPick={(v) => setF({ ...f, [k]: v, floor: '', line: '' })} /> : <FilterSelect key={k} aria-label={label} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">{label}: all</option>{sorted([...rows.filter((r) => pass(r, k)).map(get), f[k]]).map((v) => <option key={v}>{v}</option>)}</FilterSelect>)}{on && <Button size="sm" variant="quiet" onClick={() => { setF({}); setQ(''); }}>Clear</Button>}</FilterRow>;
  return { shown: rows.filter((r) => pass(r)), bar };
}
export const Page = ({ title, children }: { title: string; children: React.ReactNode }) => <Shell title={title}><ToastProvider>{children}</ToastProvider></Shell>;
type PanelProps<T> = { row: Partial<T>; canWrite: boolean; onClose: () => void; onDone: (t: string) => void };
const remove = async (kind: string, id: string) => { await post(`/ie-ops/${kind}/${id}/remove`); };

// ---------- skill matrix ----------
type Skill = { id: string; factoryCode: string; employeeId: string | null; employeeName: string; floorCode: string | null; lineCode: string | null; operation: string; machineType: string | null; skillLevel: number; proficiencyPct: number | null; remarks: string | null };
const LEVEL = ['', '1 · Learning', '2 · Helped', '3 · Alone', '4 · Fast', '5 · Trainer'];
export function SkillWorkspace() { return <Page title="Skill Matrix"><Skills /></Page>; }
function Skills() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ rows: '/ie-ops/skill-matrix', me: '/auth/me', lines: '/masters/lines' }), rows: Skill[] = data.rows || [], [open, setOpen] = useState<Partial<Skill> | null>(null), ie = isIe(data.me), master = useMasters(data.lines);
  useFresh(load);
  const { shown, bar } = useFilters(rows, [['factory', 'Factory', (r) => r.factoryCode], ['floor', 'Floor', (r) => r.floorCode], ['line', 'Line', (r) => r.lineCode], ['operation', 'Operation', (r) => r.operation], ['machine', 'Machine', (r) => r.machineType]], (r) => `${r.employeeName} ${r.employeeId || ''} ${r.operation} ${r.lineCode || ''}`);
  const skillsOf = (l: Skill[]) => { const m = new Map<string, number>(); for (const r of l) m.set(r.employeeId || r.employeeName, (m.get(r.employeeId || r.employeeName) || 0) + 1); return m; }, every = useMemo(() => skillsOf(shown), [shown]);
  const x = useCross<Skill>([{ key: 'multi', label: 'Multi-skilled operators', tone: 'green', test: (r) => every.get(r.employeeId || r.employeeName)! > 1 }, { key: 'top', label: 'Level 4 and 5', tone: 'green', test: (r) => r.skillLevel >= 4 }]), seen = x.rows(shown, 'cards'), people = skillsOf(seen);
  const columns: GridColumn<Skill>[] = [
    { key: 'employeeName', header: 'Name', width: 170, value: (r) => r.employeeName }, { key: 'employeeId', header: 'Card no.', width: 95, value: (r) => r.employeeId || '' }, { key: 'factoryCode', header: 'Factory', width: 85, value: (r) => r.factoryCode }, { key: 'floorCode', header: 'Floor', width: 105, value: (r) => r.floorCode || '' }, { key: 'lineCode', header: 'Line', width: 75, value: (r) => r.lineCode || '' }, { key: 'operation', header: 'Operation', width: 180, value: (r) => r.operation }, { key: 'machineType', header: 'Machine', width: 130, value: (r) => r.machineType || '' },
    { key: 'skillLevel', header: 'Level', width: 125, value: (r) => LEVEL[r.skillLevel], render: (r) => <b style={{ color: `var(--nos-${r.skillLevel >= 4 ? 'done' : r.skillLevel === 3 ? 'required' : 'mid'})` }}>{LEVEL[r.skillLevel]}</b> }, { key: 'proficiencyPct', header: 'Speed %', width: 90, numeric: true, value: (r) => r.proficiencyPct ?? '' }, { key: 'remarks', header: 'Remarks', width: 200, value: (r) => r.remarks || '' },
  ];
  return <div className="fl-page"><Tools>{ie && <Button variant="primary" onClick={() => setOpen({})}>+ Skill</Button>}</Tools>{bar}<LoadError error={error} retry={load} />
    {!ready ? !error && <SkeletonTable rows={8} /> : <><Kpis {...x.cards} items={[{ label: 'People', value: people.size, tone: 'blue' }, { label: 'Multi-skilled operators', value: [...people.keys()].filter((k) => every.get(k)! > 1).length, tone: 'green', pick: 'multi' }, { label: 'Operations', value: new Set(seen.map((r) => r.operation.toLowerCase())).size, tone: 'blue' }, { label: 'Level 4 and 5', value: seen.filter((r) => r.skillLevel >= 4).length, tone: 'green', pick: 'top' }]} />
      <DataGrid storageKey="ie-skill-matrix-2" exportName="skill-matrix" {...x.table(shown)} columns={columns} rowKey={(r) => r.id} emptyText="No skill entered yet" onRowClick={ie ? setOpen : undefined} /></>}
    {open && <SkillPanel key={open.id || 'new'} row={open} canWrite={ie} names={rows} master={master} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); load(); }} />}</div>;
}
function SkillPanel({ row, names, master, onClose, onDone }: PanelProps<Skill> & { names: Skill[]; master: ReturnType<typeof useMasters> }) {
  const [f, setF] = useState({ factoryCode: row.factoryCode || FACTORIES[0], employeeName: row.employeeName || '', employeeId: row.employeeId || '', floorCode: row.floorCode || '', lineCode: row.lineCode || '', operation: row.operation || '', machineType: row.machineType || '', skillLevel: String(row.skillLevel || 3), proficiencyPct: row.proficiencyPct ? String(row.proficiencyPct) : '', remarks: row.remarks || '' }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return <SidePanel title={row.id ? 'Skill' : 'New skill'} onClose={onClose} extra={row.id && <Button type="button" onClick={async () => { await remove('skill-matrix', row.id!); onDone('Skill removed'); }}>Remove</Button>} onSave={async () => { await post('/ie-ops/skill-matrix', { id: row.id, ...f, skillLevel: Number(f.skillLevel), proficiencyPct: f.proficiencyPct ? N(f.proficiencyPct) : undefined }); onDone('Skill saved'); }}>
    <Field label="Name"><Text required maxLength={80} list="ie-names" value={f.employeeName} onText={(v) => { const known = names.find((n) => n.employeeName === v); setF((x) => ({ ...x, employeeName: v, ...(known ? { employeeId: known.employeeId || x.employeeId, factoryCode: known.factoryCode, floorCode: known.floorCode || '', lineCode: known.lineCode || '' } : {}) })); }} /></Field><Field label="Card no."><Text maxLength={40} value={f.employeeId} onText={set('employeeId')} /></Field>
    <Field label="Factory"><Pick value={f.factoryCode} onText={(v) => setF((x) => ({ ...x, factoryCode: v, floorCode: '', lineCode: '' }))} options={FACTORIES} /></Field><Field label="Floor"><Pick value={f.floorCode} empty="Any" onText={(v) => setF((x) => ({ ...x, floorCode: v, lineCode: '' }))} options={sorted([...master.floorsOf(f.factoryCode), f.floorCode])} /></Field><Field label="Line"><Pick value={f.lineCode} empty="Any" onText={set('lineCode')} options={sorted([...master.linesOf(f.factoryCode, f.floorCode), f.lineCode])} /></Field>
    <Field label="Operation"><Text required maxLength={80} list="ie-operations" value={f.operation} onText={set('operation')} /></Field><Field label="Machine"><Text maxLength={60} list="ie-machines" value={f.machineType} onText={set('machineType')} /></Field>
    <Field label="Level"><Pick value={f.skillLevel} onText={set('skillLevel')} options={LEVEL.slice(1).map((l, i) => [String(i + 1), l])} /></Field><Field label="Speed %"><Num max={200} value={f.proficiencyPct} onText={set('proficiencyPct')} /></Field>
    <Field label="Remarks" wide><Text maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
    <datalist id="ie-names">{sorted(names.map((n) => n.employeeName)).map((v) => <option key={v} value={v} />)}</datalist><datalist id="ie-operations">{sorted(names.map((n) => n.operation)).map((v) => <option key={v} value={v} />)}</datalist><datalist id="ie-machines">{sorted(names.map((n) => n.machineType)).map((v) => <option key={v} value={v} />)}</datalist>
  </SidePanel>;
}

// ---------- responsible people ----------
type Duty = { id: string; factoryCode: string; floorCode: string; areaCode: string | null; lineCode: string | null; department: string; role: string; personName: string; effectiveFrom: string };
export function DutyWorkspace() { return <Page title="Responsible People"><Duties /></Page>; }
function Duties() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ rows: '/ie-ops/responsibility', me: '/auth/me', lines: '/masters/lines' }), rows: Duty[] = data.rows || [], [open, setOpen] = useState<Partial<Duty> | null>(null), ie = isIe(data.me), master = useMasters(data.lines);
  useFresh(load);
  const { shown, bar } = useFilters(rows, [['factory', 'Factory', (r) => r.factoryCode], ['floor', 'Floor', (r) => r.floorCode], ['department', 'Department', (r) => r.department], ['role', 'Role', (r) => r.role]], (r) => `${r.personName} ${r.areaCode || ''} ${r.lineCode || ''} ${r.role}`);
  const columns: GridColumn<Duty>[] = [{ key: 'factoryCode', header: 'Factory', width: 85, value: (r) => r.factoryCode }, { key: 'floorCode', header: 'Floor', width: 115, value: (r) => r.floorCode }, { key: 'areaCode', header: 'Area', width: 170, value: (r) => r.areaCode || '' }, { key: 'lineCode', header: 'Line', width: 75, value: (r) => r.lineCode || '' }, { key: 'department', header: 'Department', width: 120, value: (r) => r.department }, { key: 'role', header: 'Role', width: 160, value: (r) => r.role }, { key: 'personName', header: 'Person', width: 220, value: (r) => r.personName, render: (r) => <b>{r.personName}</b> }, { key: 'effectiveFrom', header: 'Since', width: 95, value: (r) => fmtDate(r.effectiveFrom) }];
  return <div className="fl-page"><Tools>{ie && <Button variant="primary" onClick={() => setOpen({})}>+ Person</Button>}</Tools>{bar}<LoadError error={error} retry={load} />
    {!ready ? !error && <SkeletonTable rows={8} /> : <DataGrid storageKey="ie-responsible-2" exportName="responsible-people" rows={shown} columns={columns} rowKey={(r) => r.id} emptyText="Nobody entered yet" onRowClick={ie ? setOpen : undefined} />}
    {open && <DutyPanel key={open.id || 'new'} row={open} canWrite={ie} rows={rows} master={master} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); load(); }} />}</div>;
}
function DutyPanel({ row, rows, master, onClose, onDone }: PanelProps<Duty> & { rows: Duty[]; master: ReturnType<typeof useMasters> }) {
  const [f, setF] = useState({ factoryCode: row.factoryCode || FACTORIES[0], floorCode: row.floorCode || '', areaCode: row.areaCode || '', lineCode: row.lineCode || '', department: row.department || '', role: row.role || '', personName: row.personName || '', effectiveFrom: todayDhaka() }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), moved = Boolean(row.id) && f.personName.trim() !== row.personName;
  return <SidePanel title={row.id ? 'Responsible person' : 'New responsible person'} onClose={onClose} extra={row.id && <Button type="button" onClick={async () => { await remove('responsibility', row.id!); onDone('Row ended'); }}>End</Button>} onSave={async () => { await post('/ie-ops/responsibility', { id: row.id, ...f, effectiveFrom: row.id && !moved ? row.effectiveFrom!.slice(0, 10) : f.effectiveFrom }); onDone('Saved'); }}>
    <Field label="Factory"><Pick value={f.factoryCode} onText={(v) => setF((x) => ({ ...x, factoryCode: v, floorCode: '', lineCode: '' }))} options={FACTORIES} /></Field><Field label="Floor"><Pick required value={f.floorCode} empty="Select" onText={(v) => setF((x) => ({ ...x, floorCode: v, lineCode: '' }))} options={sorted([...master.floorsOf(f.factoryCode), f.floorCode])} /></Field><Field label="Area"><Text maxLength={60} placeholder="J/K/L" value={f.areaCode} onText={set('areaCode')} /></Field>
    <Field label="Line"><Pick value={f.lineCode} empty="All lines" onText={set('lineCode')} options={sorted([...master.linesOf(f.factoryCode, f.floorCode), f.lineCode])} /></Field><Field label="Department"><Text required maxLength={60} list="ie-departments" value={f.department} onText={set('department')} /></Field>
    <Field label="Role"><Text required maxLength={60} list="ie-roles" value={f.role} onText={set('role')} /></Field><Field label="Person"><Text required maxLength={80} value={f.personName} onText={set('personName')} /></Field>
    {(!row.id || moved) && <Field label="Since"><Text type="date" required value={f.effectiveFrom} onText={set('effectiveFrom')} /></Field>}
    <datalist id="ie-departments">{sorted(rows.map((r) => r.department)).map((v) => <option key={v} value={v} />)}</datalist><datalist id="ie-roles">{sorted(rows.map((r) => r.role)).map((v) => <option key={v} value={v} />)}</datalist>
  </SidePanel>;
}

// ---------- kaizen ----------
type Kaizen = { id: string; kaizenNo: string; title: string; category: string | null; employeeName: string | null; department: string | null; lineCode: string | null; beforeText: string | null; afterText: string | null; monthlySaving: number | null; status: string; implementationDate: string | null; submittedBy: string | null; remarks: string | null; createdAt: string };
const KAIZEN: StatusMap = { SUBMITTED: ['New', 'amber'], APPROVED: ['Approved', 'blue'], IMPLEMENTED: ['In use', 'green'], SUSTAINED: ['Sustained', 'green'], CLOSED: ['Closed', 'green'], REJECTED: ['Rejected', null] };
export function KaizenWorkspace() { return <Page title="Kaizen"><Kaizens /></Page>; }
function Kaizens() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ rows: '/ie-ops/kaizen', me: '/auth/me' }), rows: Kaizen[] = data.rows || [], [open, setOpen] = useState<Partial<Kaizen> | null>(null), ie = isIe(data.me);
  useFresh(load);
  const { shown, bar } = useFilters(rows, [['status', 'Status', (r) => statusText(KAIZEN, r.status)], ['department', 'Department', (r) => r.department], ['category', 'Category', (r) => r.category], ['month', 'Month', (r) => r.createdAt.slice(0, 7)]], (r) => `${r.kaizenNo} ${r.title} ${r.employeeName || ''} ${r.lineCode || ''}`);
  const inUse = (r: Kaizen) => ['IMPLEMENTED', 'SUSTAINED', 'CLOSED'].includes(r.status), x = useCross<Kaizen>([{ key: 'new', label: 'To decide', tone: 'amber', test: (r) => r.status === 'SUBMITTED' }, { key: 'used', label: 'In use', tone: 'green', test: inUse }]), seen = x.rows(shown, 'cards'), used = seen.filter(inUse);
  const columns: GridColumn<Kaizen>[] = [
    { key: 'status', header: 'Status', width: 100, value: (r) => statusText(KAIZEN, r.status), render: (r) => <Status map={KAIZEN} value={r.status} /> }, { key: 'kaizenNo', header: 'No.', width: 125, value: (r) => r.kaizenNo }, { key: 'title', header: 'Idea', width: 260, value: (r) => r.title }, { key: 'category', header: 'Category', width: 120, value: (r) => r.category || '' }, { key: 'employeeName', header: 'By', width: 150, value: (r) => r.employeeName || r.submittedBy || '' }, { key: 'department', header: 'Department', width: 120, value: (r) => r.department || '' }, { key: 'lineCode', header: 'Line', width: 75, value: (r) => r.lineCode || '' },
    { key: 'monthlySaving', header: 'Saving Tk/month', width: 140, numeric: true, value: (r) => r.monthlySaving ?? '' }, { key: 'createdAt', header: 'Sent', width: 90, value: (r) => fmtDate(r.createdAt) }, { key: 'implementationDate', header: 'In use since', width: 105, value: (r) => (r.implementationDate ? fmtDate(r.implementationDate) : '') },
  ];
  return <div className="fl-page"><Tools><Button variant="primary" onClick={() => setOpen({})}>+ Idea</Button></Tools>{bar}<LoadError error={error} retry={load} />
    {!ready ? !error && <SkeletonTable rows={8} /> : <><Kpis {...x.cards} items={[{ label: 'Ideas', value: seen.length, tone: 'blue' }, { label: 'To decide', value: seen.filter((r) => r.status === 'SUBMITTED').length, tone: 'amber', pick: 'new' }, { label: 'In use', value: used.length, tone: 'green', pick: 'used' }, { label: 'Saving of those in use', value: `Tk ${fmtNum(used.reduce((s, r) => s + (r.monthlySaving || 0), 0))}`, unit: 'a month', tone: 'green' }]} />
      <DataGrid storageKey="ie-kaizen-2" exportName="kaizen" {...x.table(shown)} columns={columns} rowKey={(r) => r.id} emptyText="No idea sent yet" onRowClick={setOpen} /></>}
    {open && <KaizenPanel key={open.id || 'new'} row={open} canWrite={ie} onClose={() => setOpen(null)} onDone={(t) => { show(t); setOpen(null); load(); }} />}</div>;
}
function KaizenPanel({ row, canWrite, onClose, onDone }: PanelProps<Kaizen>) {
  const [f, setF] = useState({ title: row.title || '', category: row.category || '', employeeName: row.employeeName || '', department: row.department || '', lineCode: row.lineCode || '', beforeText: row.beforeText || '', afterText: row.afterText || '', monthlySaving: row.monthlySaving ? String(row.monthlySaving) : '', remarks: row.remarks || '', status: row.status || 'SUBMITTED' }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), edit = canWrite || !row.id;
  return <SidePanel title={row.kaizenNo || 'New idea'} onClose={onClose} onSave={edit ? async () => { await post('/ie-ops/kaizen', { id: row.id, ...f, status: canWrite ? f.status : undefined, monthlySaving: f.monthlySaving ? N(f.monthlySaving) : undefined }); onDone(row.id ? 'Kaizen saved' : 'Idea sent'); } : undefined}>
    <fieldset disabled={!edit} style={{ display: 'contents' }}>
      {row.id && canWrite && <div className="fl-f fl-wide">Status<div className="fl-seg" style={{ flexWrap: 'wrap' }}>{['SUBMITTED', 'APPROVED', 'IMPLEMENTED', 'SUSTAINED', 'REJECTED'].map((s) => <button type="button" key={s} aria-pressed={f.status === s} onClick={() => set('status')(s)}>{KAIZEN[s][0]}</button>)}</div></div>}
      <Field label="Idea" wide><Text required maxLength={160} value={f.title} onText={set('title')} /></Field>
      <Field label="Before" wide><textarea className="fl-input" rows={2} maxLength={600} value={f.beforeText} onChange={(e) => set('beforeText')(e.target.value)} /></Field><Field label="After" wide><textarea className="fl-input" rows={2} maxLength={600} value={f.afterText} onChange={(e) => set('afterText')(e.target.value)} /></Field>
      <Field label="Person"><Text maxLength={80} value={f.employeeName} onText={set('employeeName')} /></Field><Field label="Department"><Text maxLength={60} value={f.department} onText={set('department')} /></Field>
      <Field label="Category"><Pick value={f.category} empty="Select" onText={set('category')} options={sorted(['Productivity', 'Quality', 'Cost', 'Safety', '5S', f.category])} /></Field><Field label="Line"><Text maxLength={40} value={f.lineCode} onText={set('lineCode')} /></Field>
      <Field label="Saving (Tk/month)"><Num value={f.monthlySaving} onText={set('monthlySaving')} /></Field><Field label="Remarks" wide><Text maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
    </fieldset>
  </SidePanel>;
}
