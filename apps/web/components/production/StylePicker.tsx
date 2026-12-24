'use client';
import React, { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import type { Process, StyleHit } from './floor';

/** Search by job, style or buyer. Shows the chosen job as one line with a Change button. */
export function StylePicker({ value, onChange, process }: { value: StyleHit | null; onChange: (s: StyleHit | null) => void; process?: Process }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<StyleHit[] | null>(null);
  const latest = useRef(0);
  useEffect(() => {
    if (value) return;
    const run = ++latest.current;
    const timer = setTimeout(async () => {
      const rows = await api(`/production/styles?q=${encodeURIComponent(q.trim())}${process ? `&process=${process}` : ''}`).catch(() => []);
      if (run === latest.current) setHits(Array.isArray(rows) ? rows : []);
    }, 200);
    return () => clearTimeout(timer);
  }, [q, value, process]);

  if (value) {
    return (
      <div className="fl-job fl-wide">
        <span><b>{displayJobNo(value.jobNo, value.buyer)}</b> · {value.styleNo}<br />{value.buyer} · {fmtNum(value.orderQty)} pcs</span>
        <button type="button" className="nos-btn nos-btn-quiet nos-btn-sm" onClick={() => { setHits(null); onChange(null); }}>Change</button>
      </div>
    );
  }
  return (
    <label className="fl-f fl-wide">Job / style / buyer
      <input type="search" className="fl-input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" />
      {hits && (
        <span className="fl-hits">
          {hits.map((h) => (
            <button type="button" key={h.styleId} onClick={() => onChange(h)}><span><b>{displayJobNo(h.jobNo, h.buyer)}</b> · {h.styleNo}</span><span>{h.buyer} · {fmtNum(h.orderQty)}</span></button>
          ))}
          {!hits.length && <span style={{ display: 'block', padding: 10 }}>No job found</span>}
        </span>
      )}
    </label>
  );
}
