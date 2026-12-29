'use client';
import { Cable, CircleDot, ClipboardCheck, Clock, Gauge, LucideIcon, PackageCheck, Paintbrush, Repeat, Scissors, SearchCheck, Shirt, Spool, Stamp, TimerOff, UserCheck, Wrench } from 'lucide-react';
import Link from 'next/link';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { jobWithBuyer } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { ENTRY_NAME, EntryId, FormId, Forms, myGroups } from '../../lib/floor-entry';
import type { IeData } from '../../lib/ie';
import { showPct } from '../../lib/quality';
import { Field, LoadError, post, SidePanel, Text } from '../fabric/kit';
import { ChangePanel, StopPanel } from '../ie/FloorPanels';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Badge, Button, Card, EmptyState, SkeletonTable, ToastProvider, useToast } from '../ui';
import '../ie/ie.css';
import '../quality/quality.css';
import { CheckEntry, Kept, KnitEntry, NeedleEntry } from './EntryPanels';
import './floor-entry.css';

type Mine = { id: string; table: 'line' | 'section' | 'knit' | 'needle'; kind: FormId | 'NEEDLE'; jobNo: string; buyer: string; color: string | null; place: string | null; hour: number | null; checked: number; defective: number; total: number; result: string | null };
const ICON: Record<EntryId, LucideIcon> = { KNIT: Spool, FABRIC: SearchCheck, CUT_PANEL: Scissors, PRINT: Paintbrush, EMB: Cable, PRINT_IN_LINE: Paintbrush, PRINT_AUDIT: Gauge, EMB_IN_LINE: Cable, EMB_AUDIT: Gauge, SEW_EARLY: Gauge, FIN_EARLY: Gauge, PACKING: PackageCheck, IN_LINE: CircleDot, END_LINE: ClipboardCheck, BUYER_IN_LINE: UserCheck, LINE_AUDIT: Gauge, CUT_FEEDBACK: Scissors, NEEDLE: Wrench, FINISHING: Shirt, PRE_FINAL: PackageCheck, FINAL: Stamp, STOP: TimerOff, CHANGE: Repeat, OUTPUT: Clock };
const KG = ['KNIT', 'FABRIC'], AUDITS = ['LINE_AUDIT', 'PRE_FINAL', 'FINAL', 'PRINT_AUDIT', 'EMB_AUDIT', 'SEW_EARLY', 'FIN_EARLY'], TONE: Record<string, 'done' | 'balance' | 'mid'> = { PASS: 'done', FAIL: 'balance', REJECT: 'balance', HOLD: 'mid' };
const share = (m: Mine) => (m.checked ? ((KG.includes(m.kind) || AUDITS.includes(m.kind) ? m.defective : m.total) / m.checked) * 100 : null);

export default function FloorEntry() { return <Shell title="Floor Entry"><ToastProvider><Desk /></ToastProvider></Shell>; }

function Desk() {
  const { show } = useToast(), [forms, setForms] = useState<Forms | null>(null), [mine, setMine] = useState<Mine[]>([]), [ie, setIe] = useState<IeData | null>(null), [error, setError] = useState(''), [ieError, setIeError] = useState(''), [open, setOpen] = useState<EntryId | null>(null), [cancel, setCancel] = useState<Mine | null>(null), [all, setAll] = useState(false);
  // Only the line is remembered on the phone: a QC person stands at the same line every day.
  const [kept, setKept] = useState<Kept>({ style: null, color: '', lineId: '' });
  const loadMine = useCallback(() => api('/quality-center/mine').then((r) => Array.isArray(r) && setMine(r)).catch(() => {}), []);
  const loadIe = useCallback(() => { const d = todayDhaka(); setIeError(''); return api(`/ie-floor?from=${d}&to=${d}`).then((r) => { if (!Array.isArray(r?.lines)) throw new Error('The ERP server is not connected'); setIe(r); }).catch((e) => setIeError(e.message)); }, []);
  const load = useCallback(() => {
    api('/quality-center/forms').then((r: Forms) => {
      if (!Array.isArray(r?.stages)) throw new Error('The ERP server is not connected');
      let last = ''; try { last = localStorage.getItem('nfl-floor-line') || ''; } catch { /* chosen again */ }
      setForms(r); setError(''); setKept((k) => (k.lineId || !r.lines.some((l) => l.id === last) ? k : { ...k, lineId: last })); if (r.can.stop || r.can.change) loadIe();
    }).catch((e) => setError(e.message)); loadMine();
  }, [loadIe, loadMine]);
  useEffect(() => { load(); }, [load]);
  const keep = (k: Kept) => { setKept(k); try { if (k.lineId) localStorage.setItem('nfl-floor-line', k.lineId); } catch { /* chosen again */ } };
  const close = () => setOpen(null), done = (text: string, stay?: boolean) => { show(text); if (!stay) close(); loadMine(); if (open === 'STOP' || open === 'CHANGE') loadIe(); };
  if (!forms) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={6} />;

  const groups = myGroups(forms), stops = (ie?.stops || []).filter((s) => !s.voidedAt && !s.detail && s.by === forms.me && s.date === ie!.today), changes = (ie?.changes || []).filter((c) => !c.voidedAt && c.by === forms.me && c.date === ie!.today);
  const count = (id: EntryId) => (id === 'STOP' ? stops.length : id === 'CHANGE' ? changes.length : mine.filter((m) => m.kind === id).length), at = { onClose: close, onDone: done, forms }, key = forms.lines.find((l) => l.id === kept.lineId)?.key || '';
  return (
    <div className="fl-page">
      {!groups.length && <EmptyState title="No entry form for your login" />}
      {groups.map((g) => <section className="fe-group" key={g.name}><h2>{g.name}</h2><div className="fe-tiles">{g.ids.map((id) => { const Icon = ICON[id], n = count(id), body = <><Icon size={22} /><span>{ENTRY_NAME[id]}</span>{n > 0 && <em>{n}</em>}</>; return id === 'OUTPUT' ? <Link key={id} href="/modules/sewing/entry">{body}</Link> : <button type="button" key={id} onClick={() => setOpen(id)}>{body}</button>; })}</div></section>)}
      {(mine.length > 0 || stops.length > 0 || changes.length > 0) && <Card title="Entered by me today"><div className="fe-mine">
        {(all ? mine : mine.slice(0, 12)).map((m) => <div key={m.id}><span><b>{ENTRY_NAME[m.kind]}</b>{m.jobNo ? ` · ${jobWithBuyer(m.jobNo, m.buyer)}` : ''}<small>{[m.color, m.place, m.hour && `Hour ${m.hour}`].filter(Boolean).join(' · ')}</small></span>
          <span className="r">{m.kind === 'NEEDLE' ? <><b>{m.checked} changed</b><small>{m.defective} broken{m.total ? `, ${m.total} missing` : ''}</small></> : <><b>{showPct(share(m))}</b> {m.result && <Badge tone={TONE[m.result]}>{m.result.charAt(0) + m.result.slice(1).toLowerCase()}</Badge>}<small>{fmtNum(m.checked)} {KG.includes(m.kind) ? 'kg' : 'pcs'}</small></>}</span>
          <Button size="sm" variant="quiet" onClick={() => setCancel(m)}>Cancel</Button></div>)}
        {!all && mine.length > 12 && <Button variant="quiet" onClick={() => setAll(true)}>Show all {fmtNum(mine.length)}</Button>}
        {stops.map((s) => <div key={s.id}><span><b>{ENTRY_NAME.STOP}</b> · {s.line}<small>{s.type}</small></span><span className="r"><b>{fmtNum(s.lost)} min</b><small>{s.minutes} min × {s.people} people</small></span><span /></div>)}
        {changes.map((c) => <div key={c.id}><span><b>{ENTRY_NAME.CHANGE}</b> · {c.line}<small>{c.reason}</small></span><span className="r"><b>{fmtNum(c.actual)} min</b><small>{c.standard ? `Standard ${c.standard} min` : ''}</small></span><span /></div>)}
      </div></Card>}
      {open === 'KNIT' && <KnitEntry {...at} />}
      {open === 'NEEDLE' && <NeedleEntry {...at} kept={kept} onKeep={keep} />}
      {(open === 'STOP' || open === 'CHANGE') && (ie ? (open === 'STOP' ? <StopPanel data={ie} start={{ line: key }} {...at} /> : <ChangePanel data={ie} {...at} start={undefined} />) : <SidePanel title={ENTRY_NAME[open]} onClose={close}>{ieError ? <div className="fl-wide"><Alert tone="danger" action={<Button size="sm" onClick={loadIe}>Retry</Button>}>{ieError}</Alert></div> : <div className="fl-wide"><SkeletonTable rows={4} cols={2} /></div>}</SidePanel>)}
      {open && !['KNIT', 'NEEDLE', 'STOP', 'CHANGE', 'OUTPUT'].includes(open) && <CheckEntry key={open} id={open as FormId} {...at} kept={kept} onKeep={keep} />}
      {cancel && <CancelPanel row={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); show('Entry cancelled'); loadMine(); }} />}
    </div>
  );
}
function CancelPanel({ row, onClose, onDone }: { row: Mine; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return <SidePanel title={`Cancel ${ENTRY_NAME[row.kind].toLowerCase()}`} tone="danger" saveLabel="Cancel entry" disabled={!reason.trim()} onClose={onClose} onSave={async () => { await post(row.table === 'knit' ? `/knitting/quality/inspections/${row.id}/void` : `/quality-center/${row.table}/${row.id}/void`, { reason }); onDone(); }}><Field label="Reason for cancelling" wide><Text autoFocus required maxLength={200} value={reason} onText={setReason} /></Field></SidePanel>;
}
