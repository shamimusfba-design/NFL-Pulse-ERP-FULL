'use client';
import React from 'react';
import { monthName } from '../../lib/merch';
import { Button, FilterSelect } from '../ui';
import '../ui/quick-filters.css';

/** The filter line of the dashboards. The server narrows the jobs (apps/api/src/management/dash-filter.ts) and sends the choices this login has. */
export type DashFilter = { period: string; factory: string; buyer: string; brand: string; team: string; merchandiser: string };
export type DashChoices = { months: string[]; factories: string[]; buyers: string[]; brands: string[]; teams: string[]; merchandisers: string[] };
export const NO_FILTER: DashFilter = { period: '', factory: '', buyer: '', brand: '', team: '', merchandiser: '' };
export const filterOn = (f: DashFilter) => Object.values(f).some(Boolean);
/** The address part of a filter: "" or "period=2026-12&buyer=…". */
export const filterQuery = (f: DashFilter) => new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
export const nextMonth = (m: string) => { const y = Number(m.slice(0, 4)), n = Number(m.slice(5, 7)); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; };

/** `month`: the running month, YYYY-MM. A list with a single choice is left out: it could not narrow anything. */
export default function DashFilters({ value, onChange, choices, month }: { value: DashFilter; onChange: (f: DashFilter) => void; choices?: DashChoices; month?: string }) {
  const set = (k: keyof DashFilter) => (v: string) => onChange({ ...value, [k]: v }), c = choices;
  const quick: [string, string][] = month ? [[month, 'This month'], [nextMonth(month), 'Next month'], ['year', 'This year']] : [];
  const list = (k: 'buyer' | 'brand' | 'team' | 'merchandiser', name: string, any: string, of: string[] = []) => (of.length > 1 || value[k]) && <FilterSelect aria-label={name} value={value[k]} onChange={(e) => set(k)(e.target.value)}><option value="">{any}</option>{[...new Set([...of, ...(value[k] ? [value[k]] : [])])].map((o) => <option key={o} value={o}>{o}</option>)}</FilterSelect>;
  return (
    <div className="qc-filter dash-filter">
      <div className="nos-quick" role="group" aria-label="Shipment month, quick">{quick.map(([k, label]) => <button key={k} type="button" aria-pressed={value.period === k} title={value.period === k ? 'Click again for every month' : undefined} onClick={() => set('period')(value.period === k ? '' : k)}><span>{label}</span></button>)}</div>
      <FilterSelect aria-label="Shipment month" value={value.period} onChange={(e) => set('period')(e.target.value)}><option value="">All months</option><option value="year">This year</option>{[...new Set([...(c?.months || []), ...(/^\d{4}-\d{2}$/.test(value.period) ? [value.period] : [])])].sort().map((m) => <option key={m} value={m}>{monthName(m)}</option>)}</FilterSelect>
      {((c?.factories.length || 0) > 1 || value.factory) && <FilterSelect aria-label="Factory" value={value.factory} onChange={(e) => set('factory')(e.target.value)}><option value="">All factories</option>{[...new Set([...(c?.factories || []), ...(value.factory ? [value.factory] : [])])].map((f) => <option key={f} value={f}>{f === 'NONE' ? 'No factory yet' : f}</option>)}</FilterSelect>}
      {list('buyer', 'Buyer', 'All buyers', c?.buyers)}{list('brand', 'Brand', 'All brands', c?.brands)}{list('team', 'Team', 'All teams', c?.teams)}{list('merchandiser', 'Merchandiser', 'All merchandisers', c?.merchandisers)}
      {filterOn(value) && <Button size="sm" variant="quiet" onClick={() => onChange(NO_FILTER)}>Reset</Button>}
    </div>
  );
}
