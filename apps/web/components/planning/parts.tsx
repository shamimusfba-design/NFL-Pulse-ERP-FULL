'use client';
import { useScreenState } from '../../lib/screens';
import TaSelect from './TaSelect';
import { monthText, weekName, weekOf, weekText } from '../../lib/week';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { JobState, Meeting, PlanData, planSteps, PlanRow, STEP_NAME, stepTone, toShip } from '../../lib/planning';
import { choices, Filterable, filterQuality, isFiltered, NO_FILTER, QualityFilter, startFilter, inFactory } from '../../lib/quality';
import { Facts, SidePanel, StatusMap, Text } from '../fabric/kit';
import { Button, FactorySelect, FilterSelect, GridColumn, FilterRow, useFresh } from '../ui';
import '../cutting/cutting.css';
import '../quality/quality.css';
import './planning.css';

export const STATE: Record<JobState, StatusMap[string]> = { PASSED: ['Ship date passed', 'red'], MISS: ['Late for shipment', 'red'], LATE: ['Step late', 'amber'], APPROVE: ['T&A to approve', 'amber'], NONE: ['No T&A', 'amber'], OK: ['On time', 'green'], SHIPPED: ['Shipped', 'green'] };
export const jobText = (r: { jobNo: string; buyer: string }) => displayJobNo(r.jobNo);
/** A table row that opens something, by mouse and by keyboard. */
export const pressable = (go: () => void) => ({ 'data-pick': true, tabIndex: 0, onClick: go, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } } });
/** W52 beside a ship date. */
export const weekColumn = <T,>(on: (r: T) => string | null | undefined): GridColumn<T> => ({ key: 'week', header: 'Week', width: 75, value: (r) => weekName(on(r)), order: (r) => (on(r) ? weekOf(on(r)) : '') });
export const percentText = (v: number | null) => (v === null ? '—' : `${v}%`);

/** Every job with its plan. Read again every two minutes, so a TV stays up to date. */
export function usePlan() {
  const [data, setData] = useState<PlanData | null>(null), [error, setError] = useState('');
  const load = useCallback(async () => { try { const d = await api('/planning/board'); if (!Array.isArray(d?.jobs)) throw new Error('The ERP server is not connected'); setData(d); setError(''); } catch (e: any) { setError(e.message); } }, []);
  useEffect(() => { load(); }, [load]); useFresh(load);
  return { data, error, load };
}

/** The filters of the planning screens: search, factory, shipment week, merchandiser, buyer and floor. The choices follow each other. */
export function useJobFilter<T extends Filterable>(rows: T[], floors = true, factory = true, /** T&A step of the page; empty: the first open step of a job */ step = '', /** stands on top of the page, not in the first table */ above = false) {
  const [filter, setFilter] = useScreenState<QualityFilter>('parts.useJobFilter.filter', startFilter), shown = useMemo(() => filterQuality(rows, filter), [rows, filter]);
  const select = (f: 'month' | 'week' | 'mr' | 'buyer' | 'floor', label: string, any: string, name: (v: string) => string = (v) => v) => <FilterSelect aria-label={label} value={filter[f]} onChange={(e) => setFilter({ ...filter, [f]: e.target.value })}><option value="">{any}</option>{choices(rows, filter, f).map((v) => <option key={v} value={v}>{name(v)}</option>)}</FilterSelect>;
  const selects = <>{factory && <FactorySelect keep={false} value={filter.factory} onPick={(factory) => setFilter(inFactory(filter, factory))} />}{select('month', 'Shipment month', 'All shipment months', (m) => monthText(m))}{select('week', 'Shipment week', 'All shipment weeks', (w) => weekText(w))}<TaSelect step={step} pool={rows} filter={filter} setFilter={setFilter} />{select('mr', 'Merchandiser', 'All merchandisers')}{select('buyer', 'Buyer', 'All buyers')}{floors && select('floor', 'Floor', 'All floors')}</>;
  const on = isFiltered(filter), clear = () => setFilter(NO_FILTER);
  const bar = (more?: React.ReactNode, moreOn = false, moreClear?: () => void) => <FilterRow above={above}><Text aria-label="Search job, style or buyer" placeholder="Job, style or buyer" className={filter.q ? 'is-on' : ''} value={filter.q} onText={(q) => setFilter({ ...filter, q })} />{selects}{more}{(on || moreOn) && <Button size="sm" variant="quiet" onClick={() => { clear(); moreClear?.(); }}>Clear</Button>}</FilterRow>;
  return { filter, setFilter, shown, selects, bar, on };
}

/** The steps of a job as a row of coloured blocks. */
export const StepBar = ({ job, today }: { job: PlanRow; today: string }) => <span className="pl-steps">{planSteps(job).map((s) => <i key={s.key} className={job.shipped ? 'is-done' : stepTone(s, today) && `is-${stepTone(s, today)}`} title={`${STEP_NAME[s.key]} · ${fmtDate(s.end)}`} />)}</span>;

/** What belongs to the T&A of a job beside its dates: print and embroidery, fabric, trims and the shipment meetings. */
export function JobMore({ job: j, meetings, canMeet, onParts, onMeet }: { job: PlanRow; meetings: Meeting[]; canMeet: boolean; onParts: () => void; onMeet: (m?: Meeting) => void }) {
  return <div className="fl-wide pl-more"><Button type="button" size="sm" onClick={onParts}>Print and emb</Button>{canMeet && <Button type="button" size="sm" onClick={() => onMeet()}>+ Meeting</Button>}{meetings.map((m) => <Button key={m.id} type="button" size="sm" variant="quiet" onClick={() => onMeet(m)}>Meeting {fmtDate(m.meetingDate)}</Button>)}<span>Fabric {percentText(j.fabricPct)}</span><span>Trims {j.trims ? `${j.trims.inHouse} of ${j.trims.items}` : '–'}</span></div>;
}

/** One job: its dates against what happened, and how far the floor is. */
export function PlanJobPanel({ job: j, today, can, canMeet, more, onEdit, onMeet, onClose }: { more?: React.ReactNode; job: PlanRow; today: string; can: boolean; canMeet: boolean; onEdit: () => void; onMeet: () => void; onClose: () => void }) {
  return (
    <SidePanel title={jobText(j)} onClose={onClose} extra={<><Button type="button" variant={can ? 'primary' : 'secondary'} onClick={onEdit}>T&amp;A</Button>{canMeet && !more && <Button type="button" onClick={onMeet}>+ Meeting</Button>}<Button type="button" onClick={() => { window.location.href = `/jobs/${encodeURIComponent(j.jobNo)}`; }}>Job 360</Button></>}>
      <div className="fl-job fl-wide"><span><b>{j.styleNo}</b>{j.item ? ` · ${j.item}` : ''}<br />{[j.buyer, j.merchandiser].filter(Boolean).join(' · ')}</span></div>
      {more}
      <Facts rows={[['Ship date', fmtDate(j.ccd) || '—'], ['Expected', j.slip > 0 ? <b style={{ color: 'var(--nos-balance)' }}>{j.slip} days late</b> : j.shipped ? 'Shipped' : 'In time'], ['Sewing', [j.lineName && `Line ${j.lineName}`, j.start && `${fmtDate(j.start)} to ${fmtDate(j.finish)}`].filter(Boolean).join(', ') || 'No line'], ['Sewing will finish', fmtDate(j.forecast)], ['Fabric received', j.fabricRequired ? `${fmtNum(j.fabricDelivered)} of ${fmtNum(j.fabricRequired)} kg` : '—'], ['Trims in house', j.trims ? `${j.trims.inHouse} of ${j.trims.items} items` : '—']]} />
      <div className="fl-wide" style={{ overflowX: 'auto' }}><table className="pl-ta"><thead><tr><th>Step</th><th>Plan</th><th>Actual</th><th>Late</th></tr></thead><tbody>
        {planSteps(j).map((s) => { const t = j.shipped ? 'done' : stepTone(s, today); return <tr key={s.key} className={t && `is-${t}`}><td>{STEP_NAME[s.key]}</td><td>{s.start && s.start !== s.end ? `${fmtDate(s.start)} to ` : ''}{fmtDate(s.end)}</td><td className={s.done ? 'g' : ''}>{s.on ? fmtDate(s.on) : s.done || j.shipped ? 'Done' : '—'}</td><td className={s.days > 0 ? (s.done ? 'a' : 'r') : ''}>{s.days > 0 ? `${s.days} d` : ''}{s.reason ? ` · ${s.reason}` : ''}</td></tr>; })}
        {!planSteps(j).length && <tr><td colSpan={4}>No dates yet</td></tr>}
      </tbody></table></div>
      <table className="ct-size fl-wide"><thead><tr><th>Pcs</th><th>Done</th><th>Left</th></tr></thead><tbody>{([['Cut', j.cut], ['Input', j.input], ['Sewn', j.sewn], ['Packed', j.packed], ['Shipped', j.ship]] as [string, number][]).map(([l, v]) => <tr key={l}><td>{l}</td><td>{fmtNum(v)}</td><td className={v < j.orderQty ? 'r' : 'g'}>{fmtNum(l === 'Shipped' ? toShip(j) : Math.max(0, j.orderQty - v))}</td></tr>)}</tbody></table>
    </SidePanel>
  );
}
