'use client';
import { useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { api, signOut } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import { DEFAULTS, LIMIT_KEYS, LimitKey, LIMITS, Limits, limitsProblem } from '../../lib/limits';
import { applyDisplay, DEFAULT_DISPLAY, Display, factoryColours, keepFactoryColours, keepLimits, loadDisplay, saveDisplay, syncSettings } from '../../lib/settings';
import { Colours, NO_COLOURS } from '../../lib/theme';
import { Field, LoadError, Num, Pick, post, Tabs, Text, useLists } from '../fabric/kit';
import { Change, ChangeTable } from '../setup/AccountsWorkspace';
import { NAV_GROUPS } from '../../lib/navigation';
import Shell from '../Shell';
import { Alert, Button, SkeletonTable, ToastProvider, useToast } from '../ui';
import ColourCard from './ColourCard';
import DemoCard from './DemoCard';
import DashboardParts from './DashboardParts';
import Lists from './Lists';
import WordCards from './Words';
import './settings.css';

type Saved = { can: boolean; values: Limits; changed: Partial<Record<LimitKey, { by: string | null; at: string }>> };
const GROUPS = [...new Set(LIMIT_KEYS.map((k) => LIMITS[k][0]))];
const COLOURS = ['#2563eb', '#7c3aed', '#0d9488', '#d97706', '#16a34a', '#db2777', '#0891b2', '#ea580c', '#be123c', '#64748b'];

export default function SettingsWorkspace() {
  return <Shell title="Settings"><ToastProvider><Suspense fallback={<SkeletonTable rows={8} />}><Workspace /></Suspense></ToastProvider></Shell>;
}

/** The screens of this page: ?view of the address, as in lib/navigation.ts. */
function Workspace() {
  const view = useSearchParams().get('view') || '', { data, ready, error, load } = useLists({ limits: '/settings/limits' }), saved: Saved | undefined = data.limits;
  const wait = error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  if (view === 'lists') return <Lists />;
  if (view === 'words') return ready && saved ? <WordCards can={saved.can} onSaved={load} /> : wait;
  if (view === 'limits') return ready && saved ? <LimitCards key={JSON.stringify(saved.values)} saved={saved} reload={load} /> : wait;
  if (view === 'dashboard') return <DashboardView />;
  if (view === 'history') return !ready ? wait : saved?.can ? <History /> : <Alert tone="info">Management sees the change history</Alert>;
  return <Mine can={!!saved?.can} />;
}

/** The day/night button in the header listens to this key. */
const tellHeader = (theme: string) => window.dispatchEvent(new StorageEvent('storage', { key: 'nos-theme', newValue: theme }));

function Mine({ can }: { can: boolean }) {
  const { show: toast } = useToast();
  const [d, setD] = useState<Display>(DEFAULT_DISPLAY), [factory, setFactory] = useState<Colours>(NO_COLOURS);
  useEffect(() => { setD(loadDisplay()); syncSettings(true).then(({ display }) => { if (display) { applyDisplay(display); tellHeader(display.theme); setD(display); } setFactory(factoryColours()); }); }, []);
  async function change(part: Partial<Display>) {
    const next = { ...d, ...part }; setD(next); applyDisplay(next);
    if (part.theme) tellHeader(part.theme);
    try { toast((await saveDisplay(next)) ? 'Saved for all your computers' : 'Saved on this computer'); } catch { toast('Saved on this computer only', 'err'); }
  }
  // Everyone else keeps own colours; whoever sets it sees the factory's from now on.
  async function everyone(c: Colours) {
    try { const r = await post('/settings/colours', c, 'PUT'); if (typeof r?.accent !== 'string') throw new Error('The ERP server is not connected'); const next = { ...d, ...NO_COLOURS }; setFactory(r); setD(next); await saveDisplay(next); keepFactoryColours(r); toast('Saved for everyone'); } catch (e: any) { toast(e.message || 'Could not save', 'err'); }
  }
  const pages = NAV_GROUPS.flatMap((g) => g.sections).filter((p) => p.id !== 'settings').map((p): [string, string] => [p.href, p.name]);
  return (
    <div className="st-cards">
      <section className="st-card"><h2>Display</h2><div className="st-mine">
        <div className="fl-f">Day or night<Tabs value={d.theme} onChange={(theme) => change({ theme })} items={[['light', 'Day'], ['dark', 'Night']]} /></div>
        <div className="fl-f">Text size<Tabs value={d.text} onChange={(text) => change({ text })} items={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} /></div>
        <Field label="First page after sign-in"><Pick value={d.startPage} onText={(startPage) => change({ startPage })} empty="Dashboard" options={pages.filter(([href]) => href !== '/')} /></Field>
      </div></section>
      <ColourCard mine={d} factory={factory} can={can} onMine={({ accent, menu }) => change({ accent, menu })} onEveryone={everyone} />
      <DemoCard />
      <Password />
    </div>
  );
}

function Password() {
  const { show: toast } = useToast();
  const [form, setForm] = useState({ current: '', password: '', again: '' }); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); if (form.password !== form.again) { setError('The two new passwords are different'); return; }
    setBusy(true);
    try { await post('/accounts/me/password', { current: form.current, password: form.password }); toast('Password changed. Sign in again.'); setTimeout(signOut, 1500); } catch (err: any) { setError(err.message); setBusy(false); }
  }
  const input = (key: keyof typeof form, label: string, autoComplete: string) => <Field label={label}><Text type="password" required minLength={key === 'current' ? 1 : 8} maxLength={72} autoComplete={autoComplete} value={form[key]} onText={(v) => setForm({ ...form, [key]: v })} /></Field>;
  return (
    <section className="st-card"><h2>Password</h2><form className="st-mine" onSubmit={save}>
      {input('current', 'Current password', 'current-password')}{input('password', 'New password', 'new-password')}{input('again', 'New password again', 'new-password')}
      {error && <Alert tone="danger">{error}</Alert>}<Button type="submit" variant="primary" disabled={busy}>Change password</Button>
    </form></section>
  );
}

function DashboardView() {
  const { data, ready, error, load } = useLists({ d: '/settings/dashboard' });
  return ready && data.d?.hidden ? <DashboardParts key={JSON.stringify(data.d.hidden)} saved={data.d} reload={load} /> : error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
}

function LimitCards({ saved, reload }: { saved: Saved; reload: () => void }) {
  const { show: toast } = useToast();
  const [typed, setTyped] = useState<Partial<Record<LimitKey, string>>>({}); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const text = (k: LimitKey) => typed[k] ?? String(saved.values[k]);
  const value = (k: LimitKey) => (text(k).trim() === '' ? NaN : Number(text(k)));
  const changed = LIMIT_KEYS.filter((k) => value(k) !== saved.values[k]);
  const next = Object.fromEntries(LIMIT_KEYS.map((k) => [k, value(k)])) as Limits, problem = changed.length ? limitsProblem(next) : null;
  async function save() {
    setBusy(true); setError('');
    try {
      const r: Saved = await post('/settings/limits', { values: Object.fromEntries(changed.map((k) => [k, next[k]])) }, 'PUT');
      keepLimits(r.values); toast('Saved. All pages use the new limits.'); reload();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <>
    <div className="st-cards">{GROUPS.map((g, i) => (
      <section className="st-card" key={g} style={{ '--st': COLOURS[i % COLOURS.length] } as React.CSSProperties}><h2>{g}</h2>
        {LIMIT_KEYS.filter((k) => LIMITS[k][0] === g).map((k) => { const [, label, unit, , min, max] = LIMITS[k], who = saved.changed[k], own = value(k) !== DEFAULTS[k]; return (
          <div className={`st-row${own ? ' is-own' : ''}`} key={k}>
            <label htmlFor={`limit-${k}`}>{label}<small className="unit">{unit}</small>{who && <small>{[who.by, fmtDate(who.at)].filter(Boolean).join(', ')}</small>}</label>
            <Num id={`limit-${k}`} min={min} max={max} disabled={!saved.can} value={text(k)} onText={(v) => setTyped({ ...typed, [k]: v })} />
            <small>{unit}</small>
            {saved.can && own ? <Button size="sm" variant="quiet" title={`Back to ${DEFAULTS[k]}`} aria-label={`${label}: back to ${DEFAULTS[k]}`} onClick={() => setTyped({ ...typed, [k]: String(DEFAULTS[k]) })}>↺</Button> : <span />}
          </div>); })}
      </section>))}</div>
    {changed.length > 0 && <div className="st-save" role="status">{problem || error ? <Alert tone="danger">{problem || error}</Alert> : <span>{changed.length} changed</span>}<span style={{ flex: 1 }} /><Button onClick={() => { setTyped({}); setError(''); }}>Undo</Button><Button data-enter="save" variant="primary" disabled={busy || !!problem} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></div>}
  </>;
}

function History() {
  const [rows, setRows] = useState<Change[] | null>(null); const [error, setError] = useState('');
  useEffect(() => { let on = true; api('/settings/history').then((r) => on && setRows(Array.isArray(r) ? r : [])).catch((e) => on && setError(e.message)); return () => { on = false; }; }, []);
  return error ? <Alert tone="danger">{error}</Alert> : <ChangeTable name="settings-history" rows={rows} empty="No changes yet" />;
}
