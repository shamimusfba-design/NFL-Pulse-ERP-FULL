'use client';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { LoadError, post, SidePanel, Tools } from '../fabric/kit';
import type { StyleHit } from '../production/floor';
import { StylePicker } from '../production/StylePicker';
import Shell from '../Shell';
import { Alert, Button, Card, EmptyState, KpiCard, SkeletonTable, ToastProvider, useToast } from '../ui';
import '../fabric/fabric.css';
import '../management/management.css';
import '../quality/quality.css';

type Waiting = { jobText: string; jobNo: string; styleNo: string; entries: number; from: string; to: string; line: string };
export type LiveStatus = {
  connected: boolean; problem: string | null; lastOkAt: string | null; reads: number; states: Record<string, number>;
  sections: { kind: string; name: string; since: string | null; live: boolean; entries: number; last: string | null }[];
  waiting: Waiting[]; lines: { line: string; entries: number }[]; chosen: { jobText: string; jobNo: string; buyer: string }[];
};
const clock = (t: string) => new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', minute: '2-digit' }), onDay = (t: string) => new Date(Date.parse(t) + 6 * 3600_000).toISOString().slice(0, 10);

export default function NflLiveData() { return <Shell title="NFL Live Data"><ToastProvider><Desk /></ToastProvider></Shell>; }

/** What the ERP gets from NFL Live: when it was read, what waits for a job, and where each kind of entry is typed. */
function Desk() {
  const { show } = useToast(), [d, setD] = useState<LiveStatus | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [pick, setPick] = useState<Waiting | null>(null), [style, setStyle] = useState<StyleHit | null>(null);
  const load = useCallback(() => { api('/nfl-live').then((r) => { if (!Array.isArray(r?.sections)) throw new Error('The ERP server is not connected'); setD(r); setError(''); }).catch((e) => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (f: () => Promise<LiveStatus>, text: string) => { setBusy(true); try { setD(await f()); setError(''); show(text); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const held = (d.states.NO_JOB || 0) + (d.states.NO_LINE || 0);
  return (
    <div className="fl-page">
      <Tools><Button disabled={busy || !d.connected} onClick={() => act(() => post('/nfl-live/read'), 'NFL Live read')}>Read now</Button><span className="spacer" /><Link className="nos-btn nos-btn-quiet" href="/nfl-live">Open NFL Live</Link></Tools>
      <LoadError error={error} retry={load} />
      {d.problem ? <Alert tone="danger">{d.problem}</Alert> : !d.connected && <Alert tone="warn">This server is not connected to NFL Live</Alert>}
      <div className="rc-kpis">
        <KpiCard label="Last read" value={d.lastOkAt ? clock(d.lastOkAt) : '—'} unit={d.lastOkAt ? fmtDate(onDay(d.lastOkAt)) : undefined} tone="plan" />
        <KpiCard label="Entries in the reports" value={fmtNum((d.states.USED || 0) + (d.states.KEPT || 0))} tone="done" />
        <KpiCard label="Waiting for a job or line" value={fmtNum(held)} tone={held ? 'balance' : 'ink'} />
        <KpiCard label="Typed in the ERP instead" value={fmtNum(d.states.HAND || 0)} tone="mid" />
      </div>
      {d.waiting.length > 0 && <Card title="Jobs not found in the ERP"><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Job in NFL Live</th><th className="l">Style</th><th className="l">Line</th><th>Entries</th><th className="l">From</th><th className="l">To</th><th /></tr></thead><tbody>{d.waiting.map((w) => <tr key={w.jobText}><td className="l"><b>{w.jobNo || 'No job number'}</b></td><td className="l">{w.styleNo}</td><td className="l">{w.line}</td><td>{fmtNum(w.entries)}</td><td className="l">{fmtDate(w.from)}</td><td className="l">{fmtDate(w.to)}</td><td>{w.jobNo && <Button size="sm" onClick={() => { setStyle(null); setPick(w); }}>Choose job</Button>}</td></tr>)}</tbody></table></div></Card>}
      {d.lines.length > 0 && <Card title="Lines not found in the ERP"><div className="mg-list">{d.lines.map((l) => <div key={l.line}><span>{l.line}</span><span>{fmtNum(l.entries)} entries</span></div>)}</div></Card>}
      <Card title="Where it is entered"><div className="fl-scroll"><table className="mg-table"><thead><tr><th className="l">Entry</th><th className="l">Entered in</th><th className="l">Since</th><th>Entries</th><th className="l">Last day</th></tr></thead><tbody>{d.sections.map((s) => <tr key={s.kind}><td className="l"><b>{s.name}</b></td><td className="l">{s.since ? <div className="fl-seg" role="group" aria-label={s.name}>{([[true, 'NFL Live'], [false, 'ERP']] as const).map(([v, name]) => <button type="button" key={name} disabled={busy} aria-pressed={s.live === v} onClick={() => s.live !== v && act(() => post('/nfl-live/sections', { kind: s.kind, live: v }, 'PUT'), `${s.name}: ${name}`)}>{name}</button>)}</div> : 'ERP'}</td><td className="l">{fmtDate(s.since)}</td><td>{s.entries ? fmtNum(s.entries) : ''}</td><td className="l">{fmtDate(s.last)}</td></tr>)}</tbody></table></div></Card>
      {d.chosen.length > 0 && <Card title="Jobs chosen by hand"><div className="mg-list">{d.chosen.map((c) => <div key={c.jobText}><span>{c.jobText.replace('|', ' · ')}</span><span>{c.jobNo ? displayJobNo(c.jobNo, c.buyer) : 'Job deleted'}</span></div>)}</div></Card>}
      {!d.sections.some((s) => s.entries) && !d.waiting.length && !d.lines.length && d.connected && <EmptyState title="Nothing entered in NFL Live yet" />}
      {pick && <SidePanel title={`Job ${pick.jobNo}`} disabled={!style} onClose={() => setPick(null)} onSave={async () => { setD(await post('/nfl-live/jobs', { jobText: pick.jobText, styleId: style!.styleId }, 'PUT')); setPick(null); show('Job chosen'); }}><StylePicker value={style} onChange={setStyle} /></SidePanel>}
    </div>
  );
}
