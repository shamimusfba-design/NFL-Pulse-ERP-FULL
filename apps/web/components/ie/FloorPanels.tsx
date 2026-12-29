'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo, jobWithBuyer } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Change, IeData, JobInfo, Joined, peopleOf, planTarget, PeopleRow, Rule, Setting, standardFor, Stop } from '../../lib/ie';
import { Facts, Field, N, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { StyleHit, todayDhaka } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import { Alert, Button } from '../ui';

type Done = { onClose: () => void; onDone: (text: string, keepOpen?: boolean) => void };
const show = (v: number | null | undefined) => (v ? String(v) : ''), int = (v: string) => Math.max(0, Math.round(N(v)));
const lineChoices = (data: IeData): [string, string][] => data.lines.map((l) => [l.key, `${l.floor} · ${l.line}`]);
const hit = (styleId: string, j: JobInfo): StyleHit => ({ styleId, ...j, item: null, colors: [], sizes: [] }) as unknown as StyleHit;
type JobDraft = { styleId: string; info: JobName; smv: string; efficiency: string; hours: string; balance: string; target: string };
type JobName = { jobNo: string; buyer: string; styleNo: string; smvOk: boolean };

/** People of one line on one day, and the jobs it has to sew. The target is worked out while typing. */
export function DayPanel({ data, line: startLine, date, canPlan, onClose, onDone }: Done & { data: IeData; line: string; date: string; canPlan: boolean }) {
  const [line, setLine] = useState(startLine), people = data.people.find((p) => p.key === line && p.date === date), plans = data.plans.filter((p) => p.key === line && p.date === date), place = data.lines.find((l) => l.key === line);
  const start = (p?: PeopleRow) => ({ operators: show(p?.operators), helpers: show(p?.helpers), finishing: show(p?.finishing), overtimePeople: p?.overtimePeople === null || p === undefined ? '' : String(p.overtimePeople), workedHours: show(p?.workedHours) });
  const [f, setF] = useState(start(people)), [adding, setAdding] = useState(false);
  const [jobs, setJobs] = useState<JobDraft[]>(() => plans.flatMap((p) => { const j = p.styleId ? data.jobs[p.styleId] : null; if (!p.styleId || !j) return []; const auto = planTarget({ smv: p.smv, people: people?.counted || 0, efficiency: p.efficiency, hours: p.hours, balance: p.balance || 0 }, data.setting); return [{ styleId: p.styleId, info: j, smv: String(p.smv), efficiency: String(p.efficiency), hours: String(p.hours), balance: show(p.balance), target: auto.target === p.target ? '' : String(p.target) }]; }));
  const counted = peopleOf({ operators: int(f.operators), helpers: int(f.helpers), finishing: int(f.finishing) }, data.setting), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const plan = (j: JobDraft) => planTarget({ smv: N(j.smv), people: counted, efficiency: N(j.efficiency), hours: N(j.hours), balance: int(j.balance) }, data.setting);
  const change = (i: number, k: 'smv' | 'efficiency' | 'hours' | 'balance' | 'target') => (v: string) => setJobs((l) => l.map((j, n) => (n === i ? { ...j, [k]: v } : j)));
  const add = async (id: string, j: JobName, wip = 0) => {
    const known = data.jobs[id] || (await api(`/ie-floor/job/${id}`)), used = jobs.reduce((s, x) => s + N(x.hours), 0);
    setAdding(false); setJobs((l) => (l.some((x) => x.styleId === id) ? l : [...l, { styleId: id, info: { ...j, smvOk: known.smvOk }, smv: show(known.smv), efficiency: show(known.efficiency) || '60', hours: String(Math.max(1, data.setting.normalHours - used)), balance: wip > 0 ? String(wip) : '', target: '' }]));
    if (!int(f.operators) && known.manpower && !people) setF((x) => ({ ...x, operators: String(known.manpower) }));
  };
  const suggest = data.suggest.filter((s) => s.key === line && data.jobs[s.styleId] && !jobs.some((j) => j.styleId === s.styleId)).slice(0, 6);
  async function save() {
    await post('/ie-floor/day', { date, line, operators: int(f.operators), helpers: int(f.helpers), finishing: int(f.finishing), overtimePeople: f.overtimePeople === '' ? undefined : int(f.overtimePeople), workedHours: f.workedHours ? N(f.workedHours) : undefined,
      jobs: canPlan ? jobs.map((j) => ({ styleId: j.styleId, smv: N(j.smv), efficiency: N(j.efficiency), hours: N(j.hours), balance: int(j.balance) || undefined, target: int(j.target) || undefined })) : undefined }, 'PUT');
    onDone(`Line ${place?.line} saved`);
  }
  return (
    <SidePanel title={place ? `Line ${place.line} · ${fmtDate(date)}` : `Line · ${fmtDate(date)}`} onClose={onClose} onSave={save} disabled={!line || !int(f.operators)}>
      {!startLine && <Field label="Line" wide><Pick required value={line} empty="Select" onText={(v) => { setLine(v); setF(start(data.people.find((p) => p.key === v && p.date === date))); }} options={lineChoices(data)} /></Field>}
      <Field label="Operators"><Num required step={1} value={f.operators} onText={set('operators')} /></Field><Field label="Helpers"><Num step={1} value={f.helpers} onText={set('helpers')} /></Field>
      <Field label="Finishing"><Num step={1} value={f.finishing} onText={set('finishing')} /></Field><Field label={`People after hour ${data.setting.normalHours}`}><Num step={1} placeholder="Same" value={f.overtimePeople} onText={set('overtimePeople')} /></Field>
      <Field label="Hours worked"><Num step={0.5} max={16} placeholder="From the output" value={f.workedHours} onText={set('workedHours')} /></Field>
      <div className="fl-f">Counted<b style={{ padding: '8px 0', fontSize: 18 }}>{counted} people</b></div>
      {canPlan && <div className="fl-wide ie-jobs">
        {jobs.map((j, i) => { const p = plan(j); return <div key={j.styleId} className="ie-job">
          <div className="fl-job"><span><b>{jobWithBuyer(j.info.jobNo, j.info.buyer)}</b> · {j.info.styleNo}{!j.info.smvOk && <><br /><span style={{ color: 'var(--nos-mid)' }}>SMV not confirmed</span></>}</span><b>{fmtNum(int(j.target) || p.target)} pcs · {fmtNum(j.target && N(j.hours) ? Math.floor(int(j.target) / N(j.hours)) : p.perHour)}/hour</b><Button type="button" size="sm" variant="quiet" aria-label={`Remove job ${j.info.jobNo}`} onClick={() => setJobs((l) => l.filter((_, n) => n !== i))}>✕</Button></div>
          <Field label="SMV"><Num required min={0.01} value={j.smv} onText={change(i, 'smv')} /></Field><Field label="Efficiency %"><Num required min={1} max={150} value={j.efficiency} onText={change(i, 'efficiency')} /></Field>
          <Field label="Hours"><Num required min={0.5} max={16} step={0.5} value={j.hours} onText={change(i, 'hours')} /></Field><Field label="Balance"><Num step={1} value={j.balance} onText={change(i, 'balance')} /></Field>
          <Field label="Other target"><Num step={1} placeholder={String(p.target)} value={j.target} onText={change(i, 'target')} /></Field>{p.factor > 1 && <div className="fl-f" style={{ gridColumn: 'span 3', alignSelf: 'end' }}>Short lot: SMV × {p.factor}</div>}
        </div>; })}
        {line && (suggest.length > 0) && <div className="ie-pick">{suggest.map((s) => <Button key={s.styleId} type="button" size="sm" onClick={() => add(s.styleId, data.jobs[s.styleId], s.wip)}>+ {jobWithBuyer(data.jobs[s.styleId].jobNo, data.jobs[s.styleId].buyer)}{s.wip > 0 ? ` · ${fmtNum(s.wip)} on line` : ' · planned'}</Button>)}</div>}
        {adding ? <StylePicker value={null} onChange={(s) => s && add(s.styleId, { ...s, smvOk: false })} /> : <Button type="button" onClick={() => setAdding(true)}>+ Job</Button>}
      </div>}
    </SidePanel>
  );
}

export function CopyPanel({ to, lines, onClose, onDone }: Done & { to: string; lines: string[] }) {
  const before = (() => { const d = new Date(Date.parse(to) - 86400_000); if (!d.getUTCDay()) d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })(), [from, setFrom] = useState(before); // Sunday is the weekly holiday
  return <SidePanel title={`Copy the plan to ${fmtDate(to)}`} saveLabel="Copy" onClose={onClose} onSave={async () => { const r = await post('/ie-floor/copy', { from, to, lines }); if (!r.copied) throw new Error('Nothing to copy: that day has no plan, or these lines have one already'); onDone(`${r.copied} lines copied`); }}><Field label="From" wide><Text type="date" required max={new Date(Date.parse(to) - 86400_000).toISOString().slice(0, 10)} value={from} onText={setFrom} /></Field></SidePanel>;
}

/** Minutes the line stood, times the people who waited. */
export function StopPanel({ data, start, onClose, onDone }: Done & { data: IeData; start?: { line?: string } }) {
  const [f, setF] = useState({ date: todayDhaka(), line: start?.line || '', type: '', minutes: '', people: '', hour: '', styleId: '', machine: '', responsible: '', remarks: '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), here = data.people.find((p) => p.key === f.line && p.date === f.date)?.counted, people = f.people === '' ? here || 0 : int(f.people);
  const jobs = [...new Set(data.days.filter((d) => d.key === f.line && d.date === f.date && d.styleId).map((d) => d.styleId!))];
  return (
    <SidePanel title="Stoppage" onClose={onClose} disabled={!f.line || !f.type} onSave={async () => { if (!people) throw new Error('Write how many people waited'); await post('/ie-floor/stops', { date: f.date, line: f.line, type: f.type, minutes: int(f.minutes), people, hour: f.hour ? int(f.hour) : undefined, styleId: f.styleId || undefined, machine: f.machine || undefined, responsible: f.responsible || undefined, remarks: f.remarks || undefined }); onDone('Stoppage saved'); }}>
      <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field><Field label="Line"><Pick required value={f.line} empty="Select" onText={set('line')} options={lineChoices(data)} /></Field>
      <div className="fl-f fl-wide">Reason<div className="fl-chips">{data.setting.stopTypes.map((t) => <button type="button" key={t} aria-pressed={f.type === t} onClick={() => set('type')(t)}>{t}</button>)}</div></div>
      <Field label="Minutes stopped"><Num required step={1} min={1} max={960} value={f.minutes} onText={set('minutes')} /></Field><Field label="People waiting"><Num step={1} min={1} required={!here} placeholder={show(here)} value={f.people} onText={set('people')} /></Field>
      <div className="fl-chips fl-wide">{[5, 10, 15, 20, 30, 45, 60].map((m) => <button type="button" key={m} aria-pressed={int(f.minutes) === m} onClick={() => set('minutes')(String(m))}>{m} min</button>)}</div>
      <Field label="Hour"><Pick value={f.hour} empty="Not known" onText={set('hour')} options={Array.from({ length: 16 }, (_, i) => String(i + 1))} /></Field>
      {jobs.length > 1 ? <Field label="Job"><Pick value={f.styleId} empty="All jobs" onText={set('styleId')} options={jobs.map((id) => [id, data.jobs[id]?.jobNo || id])} /></Field> : <Field label="Responsible"><Text maxLength={80} value={f.responsible} onText={set('responsible')} /></Field>}
      {/machine/i.test(f.type) && <Field label="Machine" wide><Text maxLength={80} value={f.machine} onText={set('machine')} /></Field>}
      {jobs.length > 1 && <Field label="Responsible" wide><Text maxLength={80} value={f.responsible} onText={set('responsible')} /></Field>}
      <Field label="Remarks" wide><Text maxLength={300} value={f.remarks} onText={set('remarks')} /></Field>
      <div className="fl-job fl-wide"><span>Lost minutes</span><b>{fmtNum(int(f.minutes) * people)}</b></div>
    </SidePanel>
  );
}

const minutes = (a: string, b: string) => { const m = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null), x = m(a), y = m(b); return x === null || y === null ? null : (y - x + 1440) % 1440; };
export function ChangePanel({ data, start, onClose, onDone }: Done & { data: IeData; start?: { date: string; line: string; styleId: string; before: string } }) {
  const first = start && data.jobs[start.styleId];
  const [style, setStyle] = useState<StyleHit | null>(first ? hit(start.styleId, first) : null), [info, setInfo] = useState<{ smv: number | null } | null>(first || null), [f, setF] = useState({ date: start?.date || todayDhaka(), line: start?.line || '', previousJob: start?.before || '', start: '', firstGood: '', reason: '', responsible: '' });
  useEffect(() => { if (!style) return setInfo(null); api(`/ie-floor/job/${style.styleId}`).then(setInfo).catch(() => setInfo(null)); }, [style]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v })), took = minutes(f.start, f.firstGood), standard = standardFor(info?.smv ?? null, data.rules), over = took !== null && standard !== null && took > standard;
  return (
    <SidePanel title="Changeover" onClose={onClose} disabled={!style || !f.line} onSave={async () => { await post('/ie-floor/changes', { ...f, styleId: style!.styleId, previousJob: f.previousJob || undefined, reason: f.reason || undefined, responsible: f.responsible || undefined }); onDone('Changeover saved'); }}>
      <Field label="Date"><Text type="date" required max={todayDhaka()} value={f.date} onText={set('date')} /></Field><Field label="Line"><Pick required value={f.line} empty="Select" onText={set('line')} options={lineChoices(data)} /></Field>
      <Field label="Previous job" wide><Text maxLength={60} value={f.previousJob} onText={set('previousJob')} /></Field>
      <StylePicker value={style} onChange={setStyle} />
      <Field label="Last piece of the job before"><Text type="time" required value={f.start} onText={set('start')} /></Field><Field label="First good piece"><Text type="time" required value={f.firstGood} onText={set('firstGood')} /></Field>
      <div className={`fl-job fl-wide qc-live is-${took === null || standard === null ? 'none' : over ? 'due' : 'done'}`}><span>{standard === null ? (info?.smv ? 'No standard for this SMV' : 'The job has no SMV') : `Standard ${standard} min · SMV ${info?.smv}`}</span><b>{took === null ? '—' : `${took} min`}</b></div>
      {over && <Field label="Why it took longer" wide><Text required maxLength={200} value={f.reason} onText={set('reason')} /></Field>}
      <Field label="Responsible" wide><Text maxLength={80} value={f.responsible} onText={set('responsible')} /></Field>
    </SidePanel>
  );
}

/** One saved stoppage or changeover. A wrong one is cancelled here with a reason. */
export function RowPanel({ row, kind, canVoid, onClose, onDone }: Done & { row: Joined<Stop> | Joined<Change>; kind: 'stops' | 'changes'; canVoid: boolean }) {
  const [on, setOn] = useState(false), [reason, setReason] = useState(''), s = kind === 'stops' ? (row as Joined<Stop>) : null, c = kind === 'changes' ? (row as Joined<Change>) : null;
  return (
    <SidePanel title={s ? 'Stoppage' : 'Changeover'} onClose={onClose} tone="danger" saveLabel="Cancel entry" disabled={!reason.trim()} onSave={on ? async () => { await post(`/ie-floor/${kind}/${row.id}/void`, { reason }); onDone('Entry cancelled'); } : undefined} extra={canVoid && !row.voidedAt && <Button type="button" onClick={() => setOn(!on)}>{on ? 'Back' : 'Cancel entry'}</Button>}>
      <Facts rows={[['Date', fmtDate(row.date)], ['Line', `${row.floor} · ${row.line}`], ['Job', row.jobNo && displayJobNo(row.jobNo)], ['Buyer', row.buyer],
        ...(s ? [['Reason', s.type], ['Hour', s.hour], ['Stopped', s.minutes && `${s.minutes} min`], ['People', s.people], ['Lost', `${fmtNum(s.lost)} min`], ['Machine', s.machine], ['Waited for repair', s.waiting && `${s.waiting} min`], ['Repair', s.repair && `${s.repair} min`], ['Remarks', s.remarks]] : []) as [string, React.ReactNode][],
        ...(c ? [['Previous job', c.previousJob], ['SMV', c.smv || ''], ['Start', c.start], ['First good piece', c.firstGood], ['Time', `${c.actual} min`], ['Standard', c.standard && `${c.standard} min`], ['Reason', c.reason]] : []) as [string, React.ReactNode][],
        ['Responsible', row.responsible], ['Cancelled', row.voidReason], ['Entered by', row.by]]} />
      {on && <Field label="Reason for cancelling" wide><Text autoFocus required maxLength={300} value={reason} onText={setReason} /></Field>}
    </SidePanel>
  );
}

/** The factory's own workbooks. The server tells which one it is before anything is saved. */
export function ExcelPanel({ onClose, onDone }: Done) {
  const [file, setFile] = useState<File | null>(null), [check, setCheck] = useState<any>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const send = (f: File, dry: boolean) => { const body = new FormData(); body.append('file', f); return api(`/ie-excel${dry ? '?dryRun=1' : ''}`, { method: 'POST', body }); };
  const pick = async (f?: File) => { setCheck(null); setError(''); setFile(f || null); if (!f) return; setBusy(true); try { setCheck(await send(f, true)); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return (
    <SidePanel title="Import from Excel" onClose={onClose} disabled={busy || !check} saveLabel={check ? `Save ${fmtNum(check.rows)} rows` : 'Save'} onSave={async () => { const r = await send(file!, false); onDone(`${r.kind}: ${fmtNum(r.saved)} rows saved`); }}>
      <label className="fl-f fl-wide">Daily MIS, NPT, changeover or line people<input className="fl-input" type="file" accept=".xlsx,.xls,.xlsm" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      {check && <><Facts rows={[['Found', check.kind], ['Rows', fmtNum(check.rows)], ['Days', check.from === check.to ? fmtDate(check.from) : `${fmtDate(check.from)} to ${fmtDate(check.to)}`], ['Excluded', check.skipped ? `${fmtNum(check.skipped)} empty or total rows` : '']]} />{check.unknownLines.length > 0 && <div className="fl-wide"><Alert tone="warn">Not in the line list: {check.unknownLines.join(', ')}</Alert></div>}</>}
    </SidePanel>
  );
}

export function SettingsPanel({ setting, rules, canCount, onClose, onDone }: Done & { setting: Setting; rules: Rule[]; canCount: boolean }) {
  const [s, setS] = useState({ countHelpers: setting.countHelpers, countFinishing: setting.countFinishing }), [n, setN] = useState({ normalHours: String(setting.normalHours), shortBelow: String(setting.shortBelow), shortFactor: String(setting.shortFactor) });
  const [types, setTypes] = useState([...setting.stopTypes, '']), [table, setTable] = useState(rules.map((r) => ({ maxSmv: r.maxSmv === null ? '' : String(r.maxSmv), standardMin: String(r.standardMin) })));
  const box = (k: keyof typeof s, label: string) => <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" disabled={!canCount} checked={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} />{label}</label>;
  const row = (i: number, k: 'maxSmv' | 'standardMin') => (v: string) => setTable((l) => l.map((r, x) => (x === i ? { ...r, [k]: v } : r)));
  return (
    <SidePanel title="IE settings" onClose={onClose} onSave={async () => { await post('/ie-floor/settings', { ...(canCount ? s : {}), normalHours: int(n.normalHours), shortBelow: int(n.shortBelow), shortFactor: N(n.shortFactor), stopTypes: types.map((t) => t.trim()).filter(Boolean), changeover: table.map((r, i) => ({ minSmv: i ? N(table[i - 1].maxSmv) : 0, maxSmv: r.maxSmv ? N(r.maxSmv) : undefined, standardMin: int(r.standardMin) })) }, 'PUT'); onDone('Settings saved'); }}>
      <div className="fl-f fl-wide">People who count in efficiency and target<div style={{ display: 'grid', gap: 6, paddingTop: 4 }}><label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}><input type="checkbox" checked disabled />Operators</label>{box('countHelpers', 'Helpers')}{box('countFinishing', 'Finishing people on the line')}</div></div>
      <Field label="Normal hours a day"><Num required step={1} min={1} max={12} value={n.normalHours} onText={(v) => setN({ ...n, normalHours: v })} /></Field><Field label="Short lot below (pcs)"><Num required step={1} value={n.shortBelow} onText={(v) => setN({ ...n, shortBelow: v })} /></Field><Field label="Short lot: SMV ×"><Num required min={1} max={5} value={n.shortFactor} onText={(v) => setN({ ...n, shortFactor: v })} /></Field>
      <div className="fl-f fl-wide">Changeover standard<div className="ie-rows is-rules"><div className="is-head"><span>SMV from</span><span>SMV up to</span><span>Minutes</span></div>{table.map((r, i) => <div key={i}><Text aria-label={`From ${i + 1}`} readOnly value={i ? table[i - 1].maxSmv : '0'} onText={() => {}} /><Num aria-label={`Up to ${i + 1}`} value={r.maxSmv} onText={row(i, 'maxSmv')} /><Num aria-label={`Minutes ${i + 1}`} required min={1} step={1} value={r.standardMin} onText={row(i, 'standardMin')} /><Button type="button" size="sm" variant="quiet" aria-label={`Remove range ${i + 1}`} disabled={table.length === 1} onClick={() => setTable((l) => l.filter((_, x) => x !== i))}>✕</Button></div>)}<Button type="button" size="sm" onClick={() => setTable((l) => [...l, { maxSmv: '', standardMin: '' }])}>+ Range</Button></div></div>
      <div className="fl-f fl-wide">Stoppage reasons<div className="qc-list">{types.map((x, i) => <div key={i}><Text aria-label={`Reason ${i + 1}`} maxLength={60} value={x} onText={(v) => setTypes((l) => { const next = l.map((y, k) => (k === i ? v : y)); return next[next.length - 1] ? [...next, ''] : next; })} /><Button type="button" size="sm" variant="quiet" aria-label={`Remove ${x || 'empty line'}`} disabled={!x} onClick={() => setTypes((l) => l.filter((_, k) => k !== i))}>✕</Button></div>)}</div></div>
    </SidePanel>
  );
}
