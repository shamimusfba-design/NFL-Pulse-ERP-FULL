'use client';
import { PagePath } from '../PagePath';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Kpis, LoadError, Pick, Tools } from '../fabric/kit';
import type { Overview } from '../production/floor';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Button, SkeletonTable } from '../ui';
import { LineDay, PlanJob, reached, shownHours, toneOf } from './sewing';
import './sewing.css';

type LineInfo = { id: string; name: string; floor: string };
/** Today's lines: output against target by hour, with the job on the line and the next one. "tv" fills a wall screen and refreshes itself. */
export default function SewingBoard({ tv = false }: { tv?: boolean }) {
  const [day, setDay] = useState(todayDhaka()), [data, setData] = useState<Overview | null>(null), [plan, setPlan] = useState<PlanJob[]>([]), [lines, setLines] = useState<LineInfo[]>([]), [error, setError] = useState(''), [at, setAt] = useState('');
  const asked = useSearchParams()?.get('floor') || '', [floor, setFloor] = useState(asked);
  const load = useCallback(async (full: boolean) => {
    const on = tv ? todayDhaka() : day;
    try {
      const [o, p, l] = await Promise.all([api(`/production/overview?date=${on}`), full ? api('/management/sewing-plan') : null, full ? api('/masters/lines') : null]);
      if (!o?.trend) throw new Error('The ERP server is not connected');
      setData(o); if (Array.isArray(p)) setPlan(p); if (Array.isArray(l)) setLines(l.filter((x: any) => x.floor?.section?.code !== 'SEW-TNA').map((x: any) => ({ id: x.id, name: x.name, floor: `${x.floor.section.factory.code} · ${x.floor.name || x.floor.code}` })));
      setError(''); setAt(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dhaka' }));
    } catch (e: any) { setError(e.message); }
  }, [day, tv]);
  useEffect(() => { load(true); let n = 0; const t = setInterval(() => load(++n % 10 === 0), tv ? 60_000 : 180_000); return () => clearInterval(t); }, [load, tv]);
  useEffect(() => { if (!tv) return; let lock: any; (navigator as any).wakeLock?.request('screen').then((x: any) => { lock = x; }).catch(() => {}); return () => lock?.release?.(); }, [tv]);

  const info = useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines]), floors = useMemo(() => [...new Set(lines.map((l) => l.floor))].sort(), [lines]);
  const jobs = useMemo(() => { const m = new Map<string, PlanJob[]>(); for (const j of plan) if (j.lineId && j.sewingStatus !== 'DONE') m.set(j.lineId, [...(m.get(j.lineId) || []), j]); for (const l of m.values()) l.sort((a, b) => (a.start || '').localeCompare(b.start || '')); return m; }, [plan]);
  const shown = (data?.lines as LineDay[] || []).filter((l) => !floor || info.get(l.lineId)?.floor === floor), hours = shownHours(shown);
  const out = shown.reduce((a, l) => a + l.output, 0), target = shown.reduce((a, l) => a + (l.target || 0), 0), low = shown.filter((l) => toneOf(reached(l)) === 'r').length;
  const perHour = hours.map((h) => shown.reduce((a, l) => a + (l.hours[h] || 0), 0)), best = Math.max(1, ...perHour);
  const kpis = <Kpis items={[
    { label: 'Output', value: out, unit: 'pcs', tone: 'green' }, { label: 'Target', value: target, unit: 'pcs', tone: 'blue' }, { label: 'Achievement', value: target ? `${Math.round((out / target) * 100)}%` : '—', tone: 'amber' }, { label: 'Lines with output', value: `${shown.filter((l) => l.output).length} / ${shown.length}`, tone: 'blue' },
    ...(tv ? [] : [{ label: 'Below 80%', value: low, unit: 'lines', tone: 'red' as const }]), { label: 'DHU', value: data?.dhu == null ? '—' : `${data.dhu.toFixed(1)}%`, tone: 'red' }, ...(tv ? [{ label: 'OQL', value: data?.oql == null ? '—' : `${data.oql.toFixed(1)}%`, tone: 'red' as const }] : []),
  ]} />;
  const tiles = (
    <div className="sb-tiles">{shown.map((l) => {
      const pct = reached(l), tone = toneOf(pct), list = (jobs.get(l.lineId) || []).filter((j) => (j.start || '') <= (data?.date || '')), now = list.find((j) => j.INPUT > j.SEW) || list.find((j) => (j.finish || '') >= (data?.date || '')) || list[0], next = (jobs.get(l.lineId) || []).find((j) => (j.start || '') > (data?.date || '')), top = Math.max(1, ...hours.map((h) => l.hours[h] || 0), (l.target || 0) / 8);
      return (
        <section key={l.lineId || l.line} className={`sb-tile ${tone}`} aria-label={`Line ${l.line}`}>
          <header><b>{l.line}</b><small>{info.get(l.lineId)?.floor}</small><strong>{pct === null ? '—' : `${pct}%`}</strong></header>
          <div className="sb-num"><b>{fmtNum(l.output)}</b><span>/ {l.target ? fmtNum(l.target) : '—'} pcs</span></div>
          <div className="sb-hours" data-fx-ignore>{hours.map((h) => <i key={h} title={`Hour ${h}: ${fmtNum(l.hours[h] || 0)} pcs`}><em style={{ height: `${Math.round(((l.hours[h] || 0) / top) * 100)}%` }} />{h}</i>)}</div>
          {now && <p>{tv ? displayJobNo(now.jobNo, now.buyer) : <Link href={`/jobs/${encodeURIComponent(now.jobNo)}`}>{displayJobNo(now.jobNo, now.buyer)}</Link>} · {now.buyer}<span>{fmtNum(now.SEW)} / {fmtNum(now.orderQty)}</span></p>}
          {next && !tv && <p className="next">Next {displayJobNo(next.jobNo, next.buyer)}<span>{fmtDate(next.start)}</span></p>}
        </section>
      );
    })}{data && !shown.length && <p>No line has a plan or output on {fmtDate(data.date)}</p>}</div>
  );
  if (tv) return (
    <main className="sb-tv">
      <header><div><PagePath section={{ name: 'Sewing & Finishing' }} /><h1>Sewing Lines Today</h1></div><Pick aria-label="Floor" value={floor} onText={setFloor} empty="All floors" options={floors} /><Button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {}))}>Full screen</Button><span>{fmtDate(data?.date)} · {at}</span></header>
      <LoadError error={error} retry={() => load(true)} />{kpis}{tiles}
    </main>
  );
  return (
    <Shell title="Sewing Lines">
      <div className="fl-page">
        <Tools><Pick aria-label="Floor" value={floor} onText={setFloor} empty="All floors" options={floors} style={{ width: 170 }} /><input className="fl-input" type="date" aria-label="Day" value={day} max={todayDhaka()} onChange={(e) => e.target.value && setDay(e.target.value)} /><span className="spacer" /><Link className="nos-btn nos-btn-secondary" href={`/floor-display${floor ? `?floor=${encodeURIComponent(floor)}` : ''}`} target="_blank">TV screen</Link></Tools>
        <LoadError error={error} retry={() => load(true)} />
        {!data && !error ? <SkeletonTable rows={8} /> : <>{kpis}
          {out > 0 && <div className="sb-total" data-fx-ignore>{perHour.map((v, i) => <i key={i}><b>{v ? fmtNum(v) : ''}</b><em style={{ height: `${Math.round((v / best) * 70)}px` }} />{hours[i]}</i>)}</div>}
          {tiles}</>}
      </div>
    </Shell>
  );
}
