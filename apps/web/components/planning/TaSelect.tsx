'use client';
/** The T&A list in the filters of every section: T&A over, the ten-day slots, no T&A date. */
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { filterQuality, Filterable, QualityFilter } from '../../lib/quality';
import { Quick } from '../../lib/quick';
import { slotTitle } from '../../lib/planning';
import { endsOf, HasTa, isTa, NO_DATE, OVER, slotBars, slotName, taChoices, TaEnds, TaJobs, TaPick } from '../../lib/ta';
import { todayDhaka } from '../production/floor';
import { jobsText } from '../../lib/bars';
import { fmtNum } from '../../lib/format';
import { Card, Columns, FilterSelect } from '../ui';

const KEEP = 300_000, NONE: TaEnds = {};
let kept: { at: number; ask: Promise<TaJobs> } | null = null;
/** The dates of all jobs, asked once for all pages and again after five minutes. */
function ask(): Promise<TaJobs> {
  if (kept && Date.now() - kept.at < KEEP) return kept.ask;
  const mine = { at: Date.now(), ask: api('/planning/ta-ends').then((d: TaJobs) => { if (!Array.isArray(d?.jobs)) throw new Error('No T&A dates'); return d; }) }; kept = mine;
  mine.ask.catch(() => { if (kept === mine) kept = null; });
  return mine.ask;
}
/** `own`: the rows bring their own date, so nothing is asked. */
function useEnds(step: string, own: boolean): TaEnds | null {
  const [d, setD] = useState<TaJobs | null>(null);
  useEffect(() => {
    if (own) return;
    let on = true; const load = () => ask().then((x) => { if (on) setD(x); }).catch(() => undefined);
    // the table of the page comes first
    const first = setTimeout(load, 600), again = setInterval(load, KEEP); return () => { on = false; clearTimeout(first); clearInterval(again); };
  }, [own]);
  return useMemo(() => (own ? NONE : d && endsOf(d, step)), [d, step, own]);
}

/** "T&A overdue" as a one-click button above a list, with the same dates; empty until the dates are there. */
export function useTaOver<T extends HasTa>(step: string): Quick<T>[] {
  const ends = useEnds(step, false), today = todayDhaka();
  return useMemo(() => (ends ? [{ key: 'ta', label: 'T&A overdue', tone: 'red', test: (r) => isTa(r, { pick: OVER, ends, today }) }] : []), [ends, today]);
}

export function TaList({ step, own = false, rows, value, onPick, className }: { /** step of the T&A; empty for the first open step of a job */ step: string; own?: boolean; /** what the other filters leave */ rows: HasTa[]; value: TaPick | null; onPick: (v: TaPick | null) => void; className?: string }) {
  const ends = useEnds(step, own), today = todayDhaka(), c = useMemo(() => (ends ? taChoices(rows, ends, today) : null), [rows, ends, today]);
  // new dates, or another step on the same page: the choice stays and is compared again
  useEffect(() => { if (ends && value && (value.ends !== ends || value.today !== today)) onPick({ ...value, ends, today }); }); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = value?.pick || '', known = !pick || pick === OVER || pick === NO_DATE || !!c && [...c.slots, ...c.past].some((x) => x.slot === pick);
  const slot = (x: { slot: string; jobs: number }) => <option key={x.slot} value={x.slot} title={slotTitle(x.slot)}>{`${slotName(x.slot)} (${x.jobs})`}</option>;
  return <FilterSelect aria-label="T&A" className={className} disabled={!c} value={pick} onChange={(e) => onPick(e.target.value && ends ? { pick: e.target.value, ends, today } : null)}>
    <option value="">All T&amp;A dates</option>
    <option value={OVER}>{`T&A overdue (${c?.over || 0})`}</option>
    <option value={NO_DATE}>{`No T&A date (${c?.none || 0})`}</option>
    {!known && <option value={pick}>{slotName(pick)}</option>}
    {c && c.slots.length > 0 && <optgroup label="T&A slot">{c.slots.map(slot)}</optgroup>}
    {c && c.past.length > 0 && <optgroup label="Past slots">{c.past.map(slot)}</optgroup>}
  </FilterSelect>;
}
/** The same for the pages with the shared filter. */
export default function TaSelect({ step, own, pool, filter, setFilter }: { step: string; own?: boolean; pool: Filterable[]; filter: QualityFilter; setFilter: (f: QualityFilter) => void }) {
  const rows = useMemo(() => filterQuality(pool, filter, 'ta'), [pool, filter]);
  return <TaList step={step} own={own} rows={rows} value={filter.ta} onPick={(ta) => setFilter({ ...filter, ta })} />;
}

/** The chart "what is left, by the end of its T&A": a click picks the same slot as the T&A filter. Give the rows without the T&A choice (`filterQuality(rows, filter, 'ta')`). */
export function TaBars<T extends HasTa>({ title, step, own = false, rows, left, unit = 'pcs', filter, setFilter }: { title: string; step: string; own?: boolean; rows: T[]; left: (r: T) => number; unit?: string; filter: QualityFilter; setFilter: (f: QualityFilter) => void }) {
  const ends = useEnds(step, own), today = todayDhaka(), slots = useMemo(() => (ends ? slotBars(rows, left, today, 7, ends) : null), [rows, left, today, ends]);
  return <Card title={`${title}, ${unit}`} className="is-wide"><Columns items={(slots || []).map((s) => ({ id: s.id, name: s.name, parts: [[s.kg, s.late ? 'red' : 'blue']], value: `${fmtNum(s.kg)} ${unit}`, sub: jobsText(s.jobs) }))} picked={filter.ta?.pick} empty={slots ? undefined : ''} onPick={(pick) => setFilter({ ...filter, ta: filter.ta?.pick === pick || !ends ? null : { pick, today, ends } })} /></Card>;
}
