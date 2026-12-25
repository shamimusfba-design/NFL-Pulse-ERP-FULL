'use client';
import React, { useEffect, useRef } from 'react';
import { FACTORIES } from '../../lib/quality';
import FilterSelect from './FilterSelect';

const KEY = 'nfl-factory', LINKS = ['q', 'job', 'floor', 'line'];
/**
 * The factory filter, NFL or NCL, of every page that belongs to cutting, sewing and finishing. The choice is kept on this device, so the next floor page opens with it.
 * Pages where jobs still wait for a factory (planning, bulletins, management) pass `keep={false}`: a choice made elsewhere must not hide those jobs.
 * A page opened from a link to one job, floor or line shows what the link asks for. `onPick` gets the page's own "no filter" value back when the choice is taken away.
 */
export default function FactorySelect({ value, onPick, none = '', keep = true }: { keep?: boolean; value: string; onPick: (factory: string) => void; none?: '' | 'ALL' }) {
  const last = useRef<string | null>(null), chosen = value === none ? '' : value;
  useEffect(() => {
    if (!keep) return;
    try {
      if (last.current === null) {
        const kept = window.localStorage.getItem(KEY) || '', at = new URLSearchParams(window.location.search);
        last.current = chosen;
        if (!chosen && FACTORIES.includes(kept) && !LINKS.some((k) => at.get(k))) { last.current = kept; onPick(kept); }
      } else if (last.current !== chosen) { last.current = chosen; window.localStorage.setItem(KEY, chosen); }
    } catch { /* without storage the choice stays on this page */ }
  }, [chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  return <FilterSelect aria-label="Factory" value={value} onChange={(e) => onPick(e.target.value)}><option value={none}>All factories</option>{FACTORIES.map((f) => <option key={f} value={f}>{f}</option>)}</FilterSelect>;
}
