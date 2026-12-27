'use client';
/** The one-click filters above a list: the few things that need work first, each with its number of rows. A second click takes it off. */
import React from 'react';
import { label } from '../../lib/labels';
import { Quick, QuickCount } from '../../lib/quick';
import './quick-filters.css';

export type { Quick } from '../../lib/quick';

export function QuickFilters<T>({ items, counts, pick, onPick }: { items: Quick<T>[]; counts: Map<string, QuickCount>; pick: string; onPick: (key: string) => void }) {
  // a button with nothing behind it would only take the place of the list
  if (!items.some((q) => !q.card && (q.key === pick || counts.get(q.key)?.rows))) return null;
  return <div className="nos-quick" role="group" aria-label="Quick filters">{items.filter((q) => !q.card).map((q) => {
    const c = counts.get(q.key) || { rows: 0, jobs: 0 }, on = pick === q.key, n = (v: number) => v.toLocaleString('en-US');
    if (!on && !c.rows) return null;
    return <button key={q.key} type="button" data-tone={q.tone || undefined} aria-pressed={on} title={on ? 'Click again to show the whole list' : c.jobs && c.jobs !== c.rows ? `${n(c.rows)} rows, ${n(c.jobs)} jobs` : undefined} onClick={() => onPick(on ? '' : q.key)}><span>{label(q.label)}</span><b>{n(c.rows)}</b></button>;
  })}</div>;
}
