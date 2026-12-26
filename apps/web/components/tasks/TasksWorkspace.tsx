'use client';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { statusQuick } from '../../lib/quick';
import { LIMIT } from '../../lib/limits';
import { isFiltered, QualityFilter, startFilter } from '../../lib/quality';
import { taskPage } from '../../lib/task-modules';
import { byUrgency, comingOf, cutTasks, deptTiles, isOpen, nowOf, over, qtyText, STATE_TONE, Task, TaskData, taskState, TaskState, tileTone, waited } from '../../lib/tasks';
import { Facts, Field, LoadError, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Button, DataGrid, FilterSelect, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';
import { Board, CardT, FilterBar, Found, Selects, SideLine, SideList, tone } from '../yarnknit/shared';

type Tab = 'mine' | 'coming' | 'all' | 'board' | 'done';
const STATE: StatusMap = { BLOCKED: ['Stopped', 'red'], LATE: ['Late', 'red'], SOON: ['Do now', 'amber'], OPEN: ['Open', 'green'], COMING: ['Coming', null], DONE: ['Done', 'blue'] };
const PRIORITY: Record<string, string> = { CRITICAL: 'Very urgent', HIGH: 'Urgent', NORMAL: 'Normal', LOW: 'Normal' };
const HINT = 'Job, style, task or person', OWN = 'No department';

export default function TasksWorkspace() { return <Shell title="My Pending Work"><ToastProvider><Workspace /></ToastProvider></Shell>; }
function Workspace() {
  const { show } = useToast(), today = todayDhaka(), [data, setData] = useState<TaskData | null>(null), [error, setError] = useState(''), [tab, setTab] = useState<Tab>('mine'), [filter, setFilter] = useState<QualityFilter>(startFilter), [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => { try { const d = await api('/tasks/board'); if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message || 'The ERP server is not connected'); } }, []);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  const nameOf = useMemo(() => { const m = new Map((data?.roles || []).map((r) => [r.code, r.name])); return (role: string | null) => (role ? m.get(role) || role : OWN); }, [data]);
  const pool = useMemo(() => { const r = data?.rows || []; return tab === 'mine' ? nowOf(r).filter((t) => t.own) : tab === 'coming' ? comingOf(r) : tab === 'done' ? r.filter((t) => !isOpen(t)) : tab === 'all' ? nowOf(r) : [...nowOf(r), ...r.filter((t) => !isOpen(t))]; }, [data, tab]);
  const shown = useMemo(() => cutTasks(pool, filter, today, nameOf).sort(byUrgency(today)), [pool, filter, today, nameOf]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const now = nowOf(data.rows), mine = now.filter((t) => t.own).length, current = data.rows.find((t) => t.id === open), done = (text: string) => { show(text); setOpen(null); load(); };
  const depts = [...new Set([...pool.map((t) => nameOf(t.role)), filter.floor])].filter(Boolean).sort();
  const selects = <><Selects pool={pool} filter={filter} setFilter={setFilter} extra={[]} />
    {(depts.length > 1 || filter.floor) && <FilterSelect aria-label="Department" value={filter.floor} onChange={(e) => setFilter({ ...filter, floor: e.target.value })}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</FilterSelect>}
    {!['done', 'coming'].includes(tab) && <FilterSelect aria-label="Status" value={filter.line} onChange={(e) => setFilter({ ...filter, line: e.target.value })}><option value="">Any status</option>{(['BLOCKED', 'LATE', 'SOON', 'OPEN'] as TaskState[]).map((s) => <option key={s} value={s}>{STATE[s][0]}</option>)}</FilterSelect>}</>;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Tools><Button variant="primary" onClick={() => setOpen('new')}>+ Task</Button><span className="spacer" /><Tabs value={tab} onChange={(t) => { setTab(t); if (t === 'done' || t === 'coming') setFilter({ ...filter, line: '' }); }} items={[['mine', 'My work', mine], ['coming', 'Coming', comingOf(data.rows).length], ['all', 'All departments', now.length], ['board', 'Board'], ['done', 'Done in 30 days']]} /></Tools>
      <FilterBar filter={filter} setFilter={setFilter} hint={HINT}>{selects}</FilterBar>
      {tab === 'board' ? <TaskBoard rows={shown} today={today} nameOf={nameOf} filter={filter} setFilter={setFilter} filters={selects} onTask={(t) => setOpen(t.id)} /> : <TaskGrid key={tab} tab={tab} rows={shown} today={today} nameOf={nameOf} onOpen={(t) => setOpen(t.id)} />}
      {open === 'new' && <NewTask data={data} onClose={() => setOpen(null)} onDone={done} />}
      {current && <TaskPanel key={current.id} task={current} me={data.me} today={today} dept={nameOf(current.role)} onClose={() => setOpen(null)} onDone={done} />}
    </div>
  );
}

const dueText = (t: Task, today: string) => { const o = over(t, today); return o === null ? `${fmtNum(waited(t, today))} d waiting` : o > 0 ? `${fmtNum(o)} d late` : o === 0 ? 'Today' : `in ${fmtNum(-o)} d`; };
function TaskGrid({ tab, rows, today, nameOf, onOpen }: { tab: Tab; rows: Task[]; today: string; nameOf: (r: string | null) => string; onOpen: (t: Task) => void }) {
  const columns = useMemo<GridColumn<Task>[]>(() => { const who: GridColumn<Task>[] = [{ key: 'dept', header: 'Department', width: 170, value: (t) => nameOf(t.role) }, { key: 'owner', header: 'Who', width: 140, value: (t) => t.owner || '' }]; return [
    { key: 'buyer', header: 'Buyer', width: 120, value: (t) => t.buyer }, { key: 'job', header: 'Job', width: 110, value: (t) => t.jobNo }, { key: 'title', header: 'Task', width: 310, value: (t) => t.title },
    ...(tab === 'done' ? [] : [...(tab === 'coming' ? [] : [{ key: 'qty', header: 'Waiting', width: 115, align: 'right' as const, value: (t: Task) => t.qty || null, render: (t: Task) => qtyText(t) }]), { key: 'from', header: tab === 'coming' ? 'Waits for' : 'From', width: 150, value: (t: Task) => t.from || '' }]),
    ...(tab === 'done' ? [...who, { key: 'completedAt', header: 'Done', width: 95, value: (t: Task) => fmtDate(t.completedAt) }, { key: 'how', header: 'Closed by', width: 170, value: (t: Task) => t.closedBy || 'Saved work' }, { key: 'note', header: 'Note', width: 220, value: (t: Task) => t.closeNote || '' }] : [
      { key: 'state', header: 'Status', width: 95, value: (t: Task) => statusText(STATE, taskState(t, today)), render: (t: Task) => <Status map={STATE} value={taskState(t, today)} /> },
      { key: 'due', header: 'Due', width: 95, value: (t: Task) => fmtDate(t.dueOn) }, { key: 'left', header: 'Days', width: 110, value: (t: Task) => dueText(t, today) }, ...who, { key: 'ship', header: 'Ship date', width: 95, value: (t: Task) => fmtDate(t.ccd) }, { key: 'why', header: 'Stopped because', width: 200, value: (t: Task) => t.blockedReason || '' },
    ]),
  ]; }, [tab, today, nameOf]);
  const quick = tab === 'done' || tab === 'coming' ? undefined : [...statusQuick<Task>(STATE, (t) => taskState(t, today), ['LATE', 'BLOCKED', 'SOON', 'OPEN']), { key: 'new', label: 'Not started', tone: null, test: (t: Task) => t.status === 'PENDING' }];
  return <DataGrid storageKey={`tasks-${tab}`} exportName="tasks" rows={rows} columns={columns} rowKey={(t) => t.id} onRowClick={onOpen} emptyText={tab === 'coming' ? 'Nothing is coming' : tab === 'mine' ? 'Nothing to do' : 'No tasks'} quick={quick} />;
}

function TaskBoard({ rows, today, nameOf, filter, setFilter, filters, onTask }: { rows: Task[]; today: string; nameOf: (r: string | null) => string; filter: QualityFilter; setFilter: (f: QualityFilter) => void; filters: React.ReactNode; onTask: (t: Task) => void }) {
  const open = rows.filter(isOpen), of = (s: TaskState) => open.filter((t) => taskState(t, today) === s), late = of('LATE'), stopped = of('BLOCKED'), soon = of('SOON'), done = rows.length - open.length, tiles = deptTiles(rows, today, nameOf);
  const cards: CardT[] = [['Open', fmtNum(open.length), 'tasks', ''], ['Late', fmtNum(late.length), 'tasks', late.length ? 'due' : 'done'], ['Stopped', fmtNum(stopped.length), 'with a reason', stopped.length ? 'due' : 'done'], ['Do now', fmtNum(soon.length), 'tasks', soon.length ? 'mid' : 'done'], ['Not started', fmtNum(open.filter((t) => t.status === 'PENDING').length), 'tasks', ''], ['Done', fmtNum(done), 'in 30 days', done ? 'done' : '']];
  const line = (t: Task) => <SideLine key={t.id} name={t.jobNo || t.styleNo || nameOf(t.role)} sub={`${t.title} · ${nameOf(t.role)}`} mid={qtyText(t)} right={dueText(t, today)} color={STATE_TONE[taskState(t, today)]} onClick={() => onTask(t)} />;
  return (
    <Board name="Work of all departments" section="Tasks" period={fmtDate(today)} hint={HINT} filter={filter} setFilter={setFilter} filters={filters} cards={cards} legend={[['due', 'Late or stopped'], ['mid', `Due in ${LIMIT.taskAmber} days, or waiting longer`], ['done', 'In time'], ['', 'Nothing open']]}
      side={isFiltered(filter) ? <Found list={open} one="task" many="tasks">{(t) => { const s = taskState(t, today); return <article key={t.id} className="tv-result"><button type="button" onClick={() => onTask(t)}><strong>{t.jobNo || t.styleNo || nameOf(t.role)}</strong><span>{t.buyer}</span><b className={tone(STATE_TONE[s])}>{dueText(t, today)}</b></button><p>{[t.title, qtyText(t), nameOf(t.role), t.owner, t.blockedReason].filter(Boolean).join(' · ')}</p></article>; }}</Found>
        : <>{stopped.length > 0 && <SideList title="Stopped" items={stopped.map(line)} />}<SideList title="Late" items={late.map(line)} /><SideList title="Do now" items={soon.map(line)} /></>}>
      <div><h3>Departments, open tasks</h3>{!tiles.length && <p className="tv-none">No tasks</p>}<div className="qc-lines">{tiles.slice(0, 36).map((x) => { const bad = x.late + x.blocked; return <button type="button" key={x.name} className={`qc-line ${tone(tileTone(x))}`} aria-pressed={filter.floor === x.name} onClick={() => setFilter({ ...filter, floor: filter.floor === x.name ? '' : x.name })}><span><strong className="ct-name">{x.name}</strong><em>{fmtNum(x.open)}</em></span><i className="ct-meter" title={`${fmtNum(x.done)} done, ${fmtNum(x.open)} open`}><i style={{ width: `${(x.done / (x.done + x.open)) * 100}%` }} /></i><dl><span>Done <b>{fmtNum(x.done)}</b>{!!x.took && ` · ${x.took} d`}</span><span className={bad ? 'is-bad' : ''}><b>{bad ? `${fmtNum(bad)} late` : ''}</b></span></dl></button>; })}</div></div>
    </Board>
  );
}

function TaskPanel({ task: t, me, today, dept, onClose, onDone }: { task: Task; me: string; today: string; dept: string; onClose: () => void; onDone: (text: string) => void }) {
  const [mode, setMode] = useState<'' | 'stop' | 'close'>(''), [reason, setReason] = useState(''), [error, setError] = useState(''), open = isOpen(t), page = taskPage(t);
  const change = async (body: object, text: string) => { await post(`/tasks/${t.id}`, body, 'PATCH'); onDone(text); }, now = (body: object, text: string) => { setError(''); change(body, text).catch((e) => setError(e.message)); };
  const can = open && t.mine;
  return (
    <SidePanel title={t.jobNo ? `Job ${t.jobNo}` : dept} onClose={onClose} saveLabel={mode === 'stop' ? 'Stop' : 'Done'} tone={mode === 'stop' ? 'danger' : 'primary'} disabled={(mode === 'stop' || (t.auto && mode === 'close')) && !reason.trim()}
      onSave={!can || (!mode && t.auto) ? undefined : () => (mode === 'stop' ? change({ status: 'BLOCKED', blockedReason: reason }, 'Task stopped') : change({ status: 'COMPLETED', note: reason || undefined }, 'Task done'))}>
      <div className="fl-job fl-wide"><span><b>{t.title}</b><br />{[dept, t.owner].filter(Boolean).join(' · ')}</span><Status map={STATE} value={taskState(t, today)} /></div>
      <Facts rows={[['Buyer', t.buyer], ['Style', t.styleNo], ['Merchandiser', t.merchandiser], [t.readyAt ? 'Waiting here' : 'Waits for', t.flow && (t.readyAt ? qtyText(t) : t.from)], ['From', t.readyAt && t.from && `${t.from}, ${fmtDate(t.readyAt)}`], ['Ship date', t.ccd && fmtDate(t.ccd)], ['Due', t.dueOn && fmtDate(t.dueOn)], ['Given', `${fmtDate(t.createdAt)}${t.by ? `, ${t.by}` : ''}`], ['Priority', PRIORITY[t.priority]], ['Stopped because', t.blockedReason], ['Done', t.completedAt && fmtDate(t.completedAt)], ['Closed by', open ? null : t.closedBy || 'Saved work'], ['Note', t.closeNote]]} />
      <div className="fl-bar fl-wide" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {page && <a className="nos-btn nos-btn-primary" href={page}>Open the work</a>}{t.jobNo && <Link className="nos-btn nos-btn-secondary" href={`/jobs/${encodeURIComponent(t.jobNo)}`}>Job 360</Link>}
        {can && !mode && <>
          {t.status !== 'IN_PROGRESS' && <Button type="button" onClick={() => now({ status: 'IN_PROGRESS', take: true }, 'Task started')}>{t.status === 'BLOCKED' ? 'Go on' : 'Start'}</Button>}
          {t.ownerId === me && t.shared && <Button type="button" onClick={() => now({ take: false }, 'Back to the department')}>Give back</Button>}
          {t.status !== 'BLOCKED' && <Button type="button" onClick={() => setMode('stop')}>Stop</Button>}
          {t.auto && <Button type="button" onClick={() => setMode('close')}>Close by hand</Button>}
        </>}
      </div>
      {can && t.auto && !mode && <div className="fl-wide"><Alert tone="info">Closes when the work is saved</Alert></div>}
      {mode && <Field label={mode === 'stop' ? 'What stops it' : 'Why it is closed by hand'} wide><Text autoFocus required maxLength={300} value={reason} onText={setReason} /></Field>}
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    </SidePanel>
  );
}

function NewTask({ data, onClose, onDone }: { data: TaskData; onClose: () => void; onDone: (text: string) => void }) {
  const [f, setF] = useState({ title: '', role: '', ownerUserId: '', jobNo: '', dueOn: '', priority: 'NORMAL' }), people = data.people.filter((p) => p.roles.includes(f.role));
  return (
    <SidePanel title="New task" onClose={onClose} disabled={!f.title.trim() || !f.role} onSave={async () => { await post('/tasks', Object.fromEntries(Object.entries(f).filter(([, v]) => v))); onDone('Task given'); }}>
      <Field label="Task" wide><Text autoFocus required maxLength={200} value={f.title} onText={(title) => setF({ ...f, title })} /></Field>
      <Field label="Department"><Pick required value={f.role} onText={(role) => setF({ ...f, role, ownerUserId: '' })} empty="Choose" options={data.roles.map((r): [string, string] => [r.code, r.name])} /></Field>
      <Field label="Person"><Pick value={f.ownerUserId} disabled={!f.role} onText={(ownerUserId) => setF({ ...f, ownerUserId })} empty="Anyone there" options={people.map((p): [string, string] => [p.id, p.name])} /></Field>
      <Field label="Job"><Text maxLength={60} value={f.jobNo} onText={(jobNo) => setF({ ...f, jobNo })} /></Field>
      <Field label="Due"><Text type="date" min={todayDhaka()} value={f.dueOn} onText={(dueOn) => setF({ ...f, dueOn })} /></Field>
      <Field label="Priority"><Pick value={f.priority} onText={(priority) => setF({ ...f, priority })} options={['NORMAL', 'HIGH', 'CRITICAL'].map((p): [string, string] => [p, PRIORITY[p]])} /></Field>
    </SidePanel>
  );
}
