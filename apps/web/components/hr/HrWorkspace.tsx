'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Status, StatusMap, statusText, Tabs, Text, Tools, useLists } from '../fabric/kit';
import '../merch/merch.css';
import { todayDhaka } from '../production/floor';
import { Chart, GREEN, RED } from '../reports/charts';
import Shell from '../Shell';
import { Button, DataGrid, SkeletonTable, ToastProvider, useToast } from '../ui';

type Count = { factoryCode: string; department: string; onRoll: string; present: string; leave: string; remarks: string; saved: boolean; isNew?: boolean };
type Doc = { id: string; factoryCode: string; name: string; authority: string | null; referenceNo: string | null; issuedOn: string | null; expiresOn: string | null; responsible: string | null; note: string | null; daysLeft: number | null; state: string };
const START = ['Knitting', 'Dyeing', 'Cutting', 'Printing', 'Embroidery', 'Sewing', 'Finishing', 'Quality', 'Stores', 'Maintenance', 'Office'];
const EXPIRY: StatusMap = { VALID: ['Valid', 'green'], SOON: ['Renew soon', 'amber'], EXPIRED: ['Expired', 'red'], NONE: ['No expiry', null] };
const FACTORIES = ['NFL', 'NCL'];

export default function HrWorkspace() {
  const [tab, setTab] = useState<'day' | 'docs'>('day');
  return <Shell title="HR, Admin & Compliance"><ToastProvider><div className="fl-page"><Tools><Tabs value={tab} onChange={setTab} items={[['day', 'Attendance'], ['docs', 'Licences and audits']]} /></Tools>{tab === 'day' ? <Attendance /> : <Documents />}</div></ToastProvider></Shell>;
}

function Attendance() {
  const { show } = useToast();
  const [day, setDay] = useState(todayDhaka()), [data, setData] = useState<any>(null), [rows, setRows] = useState<Count[]>([]), [dirty, setDirty] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await api(`/hr/attendance?day=${day}`); if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected');
      const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
      setData(d); setDirty(false); setError('');
      const known: Count[] = d.rows.map((r: any) => ({ ...r, onRoll: s(r.onRoll), present: s(r.present), leave: s(r.leave), remarks: s(r.remarks) }));
      // Until the factory has its own list, the usual departments are offered.
      setRows([...known, ...(known.length >= 5 ? [] : START.filter((n) => !known.some((k) => k.department === n))).map((department) => ({ factoryCode: 'NFL', department, onRoll: '', present: '', leave: '', remarks: '', saved: false, isNew: true }))]);
    } catch (e: any) { setError(e.message); }
  }, [day]);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const can = data.can, set = (i: number, c: Partial<Count>) => { setRows(rows.map((r, j) => (j === i ? { ...r, ...c } : r))); setDirty(true); };
  const counted = rows.filter((r) => r.present !== ''), roll = counted.reduce((a, r) => a + N(r.onRoll), 0), present = counted.reduce((a, r) => a + N(r.present), 0), leave = counted.reduce((a, r) => a + N(r.leave), 0), absent = roll - present - leave;
  const wrong = (r: Count) => r.present !== '' && N(r.present) + N(r.leave) > N(r.onRoll);
  const save = async () => { setBusy(true); try { await post(`/hr/attendance/${day}`, { rows: counted.map((r) => ({ factoryCode: r.factoryCode, department: r.department, onRoll: N(r.onRoll), present: N(r.present), leave: N(r.leave), remarks: r.remarks })) }, 'PUT'); show('Attendance saved'); await load(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <>
    <LoadError error={error} retry={load} />
    <Kpis items={[{ label: 'On roll', value: roll, tone: 'blue' }, { label: 'Present', value: present, unit: roll ? `${((present / roll) * 100).toFixed(1)}%` : '', tone: 'green' }, { label: 'Leave', value: leave, tone: 'amber' }, { label: 'Absent', value: absent, unit: roll ? `${((absent / roll) * 100).toFixed(1)}%` : '', tone: 'red' }]} />
    {data.trend.length > 1 && <Chart title="Last 30 days (people)" height={190} line data={data.trend.map((t: any) => ({ name: fmtDate(t.date).slice(0, 5), present: t.present, absent: t.onRoll - t.present - t.leave }))} series={[['present', 'Present', GREEN], ['absent', 'Absent', RED]]} />}
    <Tools><input className="fl-input" type="date" aria-label="Day" value={day} max={todayDhaka()} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 150 }} /><span className="spacer" />{can && <><Button onClick={() => { setRows([...rows, { factoryCode: 'NFL', department: '', onRoll: '', present: '', leave: '', remarks: '', saved: false, isNew: true }]); setDirty(true); }}>+ Department</Button><Button variant="primary" disabled={!dirty || busy || !counted.length || rows.some(wrong) || counted.some((r) => !r.department.trim())} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}</Tools>
    <div className="nos-card fl-scroll" style={{ padding: 10 }}>
      <table className="mj-table" data-no-export><thead><tr><th>Department</th><th>Factory</th><th className="n">On roll</th><th className="n">Present</th><th className="n">Leave</th><th className="n">Absent</th><th className="n">Present %</th><th>Remarks</th></tr></thead>
        <tbody>{rows.map((r, i) => { const gone = N(r.onRoll) - N(r.present) - N(r.leave), typed = r.present !== ''; return (
          <tr key={i}><td>{r.isNew && can ? <Text aria-label="Department" maxLength={80} value={r.department} onText={(department) => set(i, { department })} /> : r.department}</td><td>{r.isNew && can ? <Pick aria-label="Factory" value={r.factoryCode} onText={(factoryCode) => set(i, { factoryCode })} options={FACTORIES} /> : r.factoryCode}</td>
            {can ? <><td><Num aria-label={`${r.department} on roll`} step={1} value={r.onRoll} onText={(onRoll) => set(i, { onRoll })} /></td><td><Num aria-label={`${r.department} present`} step={1} value={r.present} onText={(v) => set(i, { present: v })} /></td><td><Num aria-label={`${r.department} leave`} step={1} value={r.leave} onText={(v) => set(i, { leave: v })} /></td></> : <><td className="n">{fmtNum(N(r.onRoll))}</td><td className="n">{typed ? fmtNum(N(r.present)) : ''}</td><td className="n">{typed ? fmtNum(N(r.leave)) : ''}</td></>}
            <td className={`n ${wrong(r) ? 'mj-bad' : ''}`}>{typed ? fmtNum(gone) : ''}</td><td className="n">{typed && N(r.onRoll) ? `${((N(r.present) / N(r.onRoll)) * 100).toFixed(1)}%` : ''}</td><td>{can ? <Text aria-label={`${r.department} remarks`} maxLength={200} value={r.remarks} onText={(remarks) => set(i, { remarks })} /> : r.remarks}</td></tr>); })}</tbody></table>
    </div>
  </>;
}

function Documents() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ d: '/hr/compliance' }), [open, setOpen] = useState<Doc | 'new' | null>(null);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const rows: Doc[] = data.d.rows, can = data.d.can, count = (s: string) => rows.filter((r) => r.state === s).length;
  return <>
    <Kpis items={[{ label: 'Expired', value: count('EXPIRED'), tone: 'red' }, { label: 'Renew in 60 days', value: count('SOON'), tone: 'amber' }, { label: 'Valid', value: count('VALID') + count('NONE'), tone: 'green' }]} />
    {can && <Tools><span className="spacer" /><Button variant="primary" onClick={() => setOpen('new')}>+ Licence or audit</Button></Tools>}
    <DataGrid storageKey="hr-compliance" exportName="licences" rows={rows} rowKey={(r) => r.id} emptyText="No licences or audits" onRowClick={setOpen} columns={[
      { key: 'name', header: 'Name', width: 230, value: (r) => r.name }, { key: 'factoryCode', header: 'Factory', width: 90, value: (r) => r.factoryCode }, { key: 'state', header: 'Status', width: 120, value: (r) => statusText(EXPIRY, r.state), render: (r) => <Status map={EXPIRY} value={r.state} /> }, { key: 'expiresOn', header: 'Expires', width: 95, value: (r) => fmtDate(r.expiresOn) }, { key: 'daysLeft', header: 'Days left', width: 95, numeric: true, value: (r) => r.daysLeft },
      { key: 'authority', header: 'Issued by', width: 180, value: (r) => r.authority || '' }, { key: 'referenceNo', header: 'Number', width: 140, value: (r) => r.referenceNo || '' }, { key: 'issuedOn', header: 'Issued', width: 95, value: (r) => fmtDate(r.issuedOn) }, { key: 'responsible', header: 'Responsible', width: 140, value: (r) => r.responsible || '' }, { key: 'note', header: 'Note', width: 200, value: (r) => r.note || '' },
    ]} />
    {open && <DocPanel key={open === 'new' ? 'new' : open.id} doc={open === 'new' ? null : open} can={can} onClose={() => setOpen(null)} onSaved={(t) => { show(t); setOpen(null); load(); }} />}
  </>;
}

function DocPanel({ doc, can, onClose, onSaved }: { doc: Doc | null; can: boolean; onClose: () => void; onSaved: (t: string) => void }) {
  const [f, setF] = useState({ factoryCode: doc?.factoryCode || 'NFL', name: doc?.name || '', authority: doc?.authority || '', referenceNo: doc?.referenceNo || '', issuedOn: doc?.issuedOn || '', expiresOn: doc?.expiresOn || '', responsible: doc?.responsible || '', note: doc?.note || '' }), [error, setError] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v }), send = (active: boolean) => post(doc ? `/hr/compliance/${doc.id}` : '/hr/compliance', { ...f, active }, doc ? 'PUT' : 'POST');
  return (
    <SidePanel title={doc ? doc.name : 'New licence or audit'} onClose={onClose} onSave={can ? async () => { await send(true); onSaved('Saved'); } : undefined} extra={can && doc && <Button type="button" onClick={() => send(false).then(() => onSaved('Moved to history')).catch((e) => setError(e.message))}>Close record</Button>}>
      {error && <p className="fl-wide mj-bad">{error}</p>}
      <Field label="Name" wide><Text required minLength={2} maxLength={160} value={f.name} disabled={!can} onText={set('name')} /></Field>
      <Field label="Factory"><Pick value={f.factoryCode} disabled={!can} onText={set('factoryCode')} options={FACTORIES} /></Field><Field label="Number"><Text maxLength={80} value={f.referenceNo} disabled={!can} onText={set('referenceNo')} /></Field>
      <Field label="Issued by" wide><Text maxLength={160} value={f.authority} disabled={!can} onText={set('authority')} /></Field>
      <Field label="Issued"><Text type="date" value={f.issuedOn} disabled={!can} onText={set('issuedOn')} /></Field><Field label="Expires"><Text type="date" value={f.expiresOn} disabled={!can} onText={set('expiresOn')} /></Field>
      <Field label="Responsible" wide><Text maxLength={80} value={f.responsible} disabled={!can} onText={set('responsible')} /></Field><Field label="Note" wide><Text maxLength={300} value={f.note} disabled={!can} onText={set('note')} /></Field>
    </SidePanel>
  );
}
