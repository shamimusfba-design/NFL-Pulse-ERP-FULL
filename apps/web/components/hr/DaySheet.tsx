'use client';
import { DateInput } from '../ui/DateInput';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { showPct } from '../../lib/quality';
import { LoadError, N, Num, Pick, post, Text, Tools } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import { Button, SkeletonTable } from '../ui';

const COLS = [['onRoll', 'On roll'], ['present', 'Present'], ['leave', 'Leave'], ['late', 'Late'], ['otHours', 'Overtime, h'], ['joined', 'Joined'], ['quit', 'Left']] as const;
type Key = (typeof COLS)[number][0];
type Row = Record<Key, string> & { factoryCode: string; department: string; remarks: string; isNew?: boolean; changed?: boolean };
const START = ['Knitting', 'Dyeing', 'Cutting', 'Printing', 'Embroidery', 'Sewing', 'Finishing', 'Quality', 'Stores', 'Maintenance', 'Office'];
const blank = (factoryCode: string, department = ''): Row => ({ factoryCode, department, onRoll: '', present: '', leave: '', late: '', otHours: '', joined: '', quit: '', remarks: '', isNew: true });
const problem = (r: Row) => r.present !== '' && (N(r.present) + N(r.leave) > N(r.onRoll) ? 'Present and leave are more than the roll' : N(r.late) > N(r.present) ? 'Late is more than present' : !r.department.trim() ? 'Write the department' : '');

/** The attendance of one day, all departments on one sheet. The roll comes from the last entry. */
export default function DaySheet({ factories, factory, department, q, onSaved }: { factories: string[]; factory: string; department: string; q: string; onSaved: (t: string) => void }) {
  const [day, setDay] = useState(todayDhaka()), [data, setData] = useState<{ can: boolean } | null>(null), [rows, setRows] = useState<Row[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const d = await api(`/hr/attendance?day=${day}`); if (!Array.isArray(d?.rows)) throw new Error('The ERP server is not connected');
      const known: Row[] = d.rows.map((r: any) => ({ ...blank(r.factoryCode, r.department), isNew: false, remarks: r.remarks || '', ...Object.fromEntries(COLS.map(([k]) => [k, k === 'onRoll' || r.saved ? String(r[k] || (k === 'onRoll' || k === 'present' ? 0 : '')) : ''])) }));
      // Until the factory has its own list, the usual departments are offered.
      setRows([...known, ...(known.length >= 5 ? [] : START.filter((n) => !known.some((k) => k.department === n))).map((n) => blank('NFL', n))]); setData(d); setError('');
    } catch (e: any) { setError(e.message); }
  }, [day]);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const can = data.can, set = (r: Row, c: Partial<Row>) => setRows(rows.map((x) => (x === r ? { ...x, ...c, changed: true } : x))), changed = rows.filter((r) => r.changed && r.present !== ''), dirty = rows.some((r) => r.changed), shown = rows.filter((r) => r.isNew || ((!factory || r.factoryCode === factory) && (!department || r.department === department) && r.department.toLowerCase().includes(q.toLowerCase()))), total = (k: Key) => shown.filter((r) => r.present !== '').reduce((a, r) => a + N(r[k]), 0);
  const save = async () => { setBusy(true); try { await post(`/hr/attendance/${day}`, { rows: changed.map((r) => ({ factoryCode: r.factoryCode, department: r.department, remarks: r.remarks, ...Object.fromEntries(COLS.map(([k]) => [k, N(r[k])])) })) }, 'PUT'); await load(); onSaved('Attendance saved'); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const pct = (a: number, b: number) => (b ? showPct((a / b) * 100) : ''), roll = total('onRoll'), here = total('present'), gone = roll - here - total('leave');
  return <>
    <LoadError error={error} retry={load} />
    <Tools><DateInput className="fl-input" aria-label="Day" value={day} max={todayDhaka()} disabled={dirty} title={dirty ? 'Save first' : undefined} onChange={(e) => e.target.value && setDay(e.target.value)} style={{ width: 150 }} /><span className="spacer" />{can && <>{dirty && <Button variant="quiet" onClick={load}>Undo</Button>}<Button onClick={() => setRows([...rows, blank(factory || 'NFL')])}>+ Department</Button><Button data-enter="save" variant="primary" disabled={busy || !changed.length || changed.some(problem)} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></>}</Tools>
    <div className="nos-card fl-scroll hr-sheet">
      <table className="mj-table" data-no-export><thead><tr><th>Department</th><th>Factory</th>{COLS.slice(0, 3).map(([k, h]) => <th key={k} className="n">{h}</th>)}<th className="n">Absent</th><th className="n">Present %</th>{COLS.slice(3).map(([k, h]) => <th key={k} className="n">{h}</th>)}<th>Remarks</th></tr></thead>
        <tbody>{shown.map((r) => { const typed = r.present !== '', bad = problem(r), cell = (k: Key, h: string) => <td key={k} className="n">{can ? <Num aria-label={`${r.department} ${h}`} step={k === 'otHours' ? 'any' : 1} value={r[k]} onText={(v) => set(r, { [k]: v })} /> : typed || k === 'onRoll' ? fmtNum(N(r[k])) : ''}</td>; return (
          <tr key={rows.indexOf(r)} className={bad ? 'is-wrong' : ''} title={bad || undefined}><td>{r.isNew && can ? <Text aria-label="Department" maxLength={80} value={r.department} onText={(v) => set(r, { department: v })} /> : r.department}{bad && <small className="mj-bad" role="alert">{bad}</small>}</td><td>{r.isNew && can ? <Pick aria-label="Factory" value={r.factoryCode} onText={(factoryCode) => set(r, { factoryCode })} options={factories} /> : r.factoryCode}</td>
            {COLS.slice(0, 3).map(([k, h]) => cell(k, h))}<td className="n">{typed ? fmtNum(N(r.onRoll) - N(r.present) - N(r.leave)) : ''}</td><td className="n">{typed ? pct(N(r.present), N(r.onRoll)) : ''}</td>{COLS.slice(3).map(([k, h]) => cell(k, h))}
            <td>{can ? <Text aria-label={`${r.department} remarks`} maxLength={200} value={r.remarks} onText={(remarks) => set(r, { remarks })} /> : r.remarks}</td></tr>); })}</tbody>
        <tfoot><tr><td colSpan={2}>Total entered</td>{COLS.slice(0, 3).map(([k]) => <td key={k} className="n">{fmtNum(total(k))}</td>)}<td className="n">{fmtNum(gone)}</td><td className="n">{pct(here, roll)}</td>{COLS.slice(3).map(([k]) => <td key={k} className="n">{fmtNum(total(k))}</td>)}<td /></tr></tfoot></table>
    </div>
  </>;
}
