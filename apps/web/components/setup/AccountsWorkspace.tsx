'use client';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtTime } from '../../lib/format';
import { Facts, Field, Kpis, LoadError, Pick, post, SidePanel, Tabs, Text, Tools, useLists } from '../fabric/kit';
import { todayDhaka } from '../production/floor';
import Shell from '../Shell';
import { Alert, Badge, Button, DataGrid, GridColumn, SkeletonTable, ToastProvider, useToast } from '../ui';

type User = { id: string; name: string; email: string; active: boolean; roles: string[]; buyers: { id: string; name: string }[]; createdAt: string; lastSignIn: string | null };
type Role = { code: string; name: string };
type Buyer = { id: string; code: string; name: string; active: boolean };
export type Change = { id: string; at: string; user: string; action: string; entityType: string; before: any; after: any; jobNo?: string; buyer?: string };

const words = (s: string) => { const t = s.replace(/_/g, ' ').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const when = fmtTime;
const newPassword = () => { const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => c[n % c.length]).join(''); };

type Department = Role & { users: string[] };
const ROLE_COLUMNS: GridColumn<Department>[] = [
  { key: 'name', header: 'Department', width: 260, value: (r) => r.name },
  { key: 'state', header: 'Status', width: 110, value: (r) => (r.users.length ? 'Has users' : 'No user'), render: (r) => <Badge tone={r.users.length ? 'done' : 'balance'}>{r.users.length ? 'Has users' : 'No user'}</Badge> },
  { key: 'count', header: 'Active users', width: 120, numeric: true, value: (r) => r.users.length },
  { key: 'who', header: 'Names', width: 520, value: (r) => r.users.join(', ') },
];

export default function AccountsWorkspace() {
  return <Shell title="Admin Access Control"><ToastProvider><Workspace /></ToastProvider></Shell>;
}

function Workspace() {
  const { show: toast } = useToast();
  const { data, ready, error, load } = useLists({ accounts: '/accounts' });
  const [tab, setTab] = useState<'USERS' | 'ROLES' | 'HISTORY'>('USERS');
  const [edit, setEdit] = useState<User | 'new' | null>(null); const [first, setFirst] = useState<string[]>([]);
  const users: User[] = data.accounts?.users || []; const roles: Role[] = data.accounts?.roles || [];
  const roleName = useMemo(() => new Map(roles.map((r) => [r.code, r.name])), [roles]);
  const columns = useMemo<GridColumn<User>[]>(() => [
    { key: 'name', header: 'Name', width: 210, value: (u) => u.name },
    { key: 'email', header: 'Email', width: 230, value: (u) => u.email },
    { key: 'roles', header: 'Department', width: 300, value: (u) => (u.buyers.length ? `Buyer: ${u.buyers.map((b) => b.name).join(', ')}` : u.roles.map((r) => roleName.get(r) || r).join(', ')) },
    { key: 'active', header: 'Status', width: 100, value: (u) => (u.active ? 'Active' : 'Off'), render: (u) => <Badge tone={u.active ? 'done' : 'quiet'}>{u.active ? 'Active' : 'Off'}</Badge> },
    { key: 'lastSignIn', header: 'Last sign-in', width: 130, value: (u) => when(u.lastSignIn) || 'Never' },
    { key: 'createdAt', header: 'Added', width: 95, value: (u) => fmtDate(u.createdAt) },
  ], [roleName]);
  if (!ready) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={8} />;
  const departments: Department[] = roles.map((r) => ({ ...r, users: users.filter((u) => u.active && u.roles.includes(r.code)).map((u) => u.name) }));
  const month = Date.now() - 30 * 86400_000;
  return (
    <div className="fl-page">
      <LoadError error={error} retry={load} />
      <Kpis items={[
        { label: 'Active users', value: users.filter((u) => u.active).length, tone: 'green' },
        { label: 'Administrators', value: users.filter((u) => u.active && u.roles.includes('ADMIN')).length, tone: 'amber' },
        { label: 'No sign-in for 30 days', value: users.filter((u) => u.active && (!u.lastSignIn || +new Date(u.lastSignIn) < month)).length, tone: 'red' },
        { label: 'Departments without a user', value: roles.filter((r) => r.code !== 'BUYER' && !users.some((u) => u.active && u.roles.includes(r.code))).length, tone: 'blue' },
      ]} />
      <Tools><Tabs value={tab} onChange={setTab} items={[['USERS', 'Users', users.length], ['ROLES', 'Departments', roles.length], ['HISTORY', 'Change history']]} /><span className="spacer" /><Button variant="primary" onClick={() => { setFirst([]); setEdit('new'); }}>+ User</Button></Tools>
      {tab === 'USERS' ? <DataGrid storageKey="accounts" exportName="users" rows={users} columns={columns} rowKey={(u) => u.id} frozenColumns={1} onRowClick={setEdit} emptyText="No users" />
        : tab === 'ROLES' ? <DataGrid storageKey="accounts-departments" exportName="departments" rows={departments} columns={ROLE_COLUMNS} rowKey={(r) => r.code} onRowClick={(r) => { setFirst([r.code]); setEdit('new'); }} emptyText="No departments" /> : <History />}
      {edit && <UserPanel key={edit === 'new' ? 'new' : edit.id} user={edit === 'new' ? null : edit} roles={roles} buyers={data.accounts?.buyers || []} first={first} onClose={() => setEdit(null)} onSaved={(t) => { toast(t); setEdit(null); load(); }} />}
    </div>
  );
}

function UserPanel({ user, roles, buyers, first, onClose, onSaved }: { user: User | null; roles: Role[]; buyers: Buyer[]; first: string[]; onClose: () => void; onSaved: (t: string) => void }) {
  const [form, setForm] = useState({ name: user?.name || '', email: user?.email || '', roles: user?.roles || first, active: user?.active ?? true, buyerIds: user?.buyers.map((b) => b.id) || [] });
  const [password, setPassword] = useState(user ? '' : newPassword());
  const [given, setGiven] = useState('');
  const [error, setError] = useState('');
  const isBuyer = form.roles.includes('BUYER');
  // A buyer login has no department, so choosing one clears the other.
  const toggle = (code: string) => setForm((f) => ({ ...f, buyerIds: code === 'BUYER' ? f.buyerIds : [], roles: f.roles.includes(code) ? f.roles.filter((r) => r !== code) : code === 'BUYER' ? [code] : [...f.roles.filter((r) => r !== 'BUYER'), code] }));
  const toggleBuyer = (id: string) => setForm((f) => ({ ...f, buyerIds: f.buyerIds.includes(id) ? f.buyerIds.filter((b) => b !== id) : [...f.buyerIds, id] }));
  async function reset() {
    const next = newPassword(); setError('');
    try { await post(`/accounts/${user!.id}/password`, { password: next }); setGiven(next); } catch (e: any) { setError(e.message); }
  }
  return (
    <SidePanel title={user ? user.name : 'New user'} onClose={onClose} disabled={!form.roles.length || (isBuyer && !form.buyerIds.length)}
      onSave={async () => { if (user) await post(`/accounts/${user.id}`, form, 'PUT'); else await post('/accounts', { ...form, password }); onSaved(user ? 'User saved' : `${form.name} added`); }}
      extra={user && <Button type="button" onClick={reset}>Reset password</Button>}>
      <Field label="Name" wide><Text required maxLength={120} value={form.name} onText={(name) => setForm({ ...form, name })} /></Field>
      <Field label="Email" wide><Text required type="email" maxLength={200} value={form.email} onText={(email) => setForm({ ...form, email })} /></Field>
      {!user && <Field label="First password" wide><Text required minLength={8} maxLength={72} autoComplete="off" value={password} onText={setPassword} /></Field>}
      {given && <div className="fl-wide"><Alert tone="info">New password: <b style={{ userSelect: 'all' }}>{given}</b></Alert></div>}
      {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
      <div className="fl-f fl-wide">Department<div className="fl-chips">{roles.map((r) => <button type="button" key={r.code} aria-pressed={form.roles.includes(r.code)} onClick={() => toggle(r.code)}>{r.name}</button>)}</div></div>
      {isBuyer && <div className="fl-f fl-wide">Sees only the orders of<div className="fl-chips">{buyers.filter((b) => b.active || form.buyerIds.includes(b.id)).map((b) => <button type="button" key={b.id} aria-pressed={form.buyerIds.includes(b.id)} onClick={() => toggleBuyer(b.id)}>{b.name}{buyers.some((x) => x.id !== b.id && x.name.toLowerCase() === b.name.toLowerCase()) && ` (${b.code})`}</button>)}</div></div>}
      {user && <Field label="Status"><Pick value={form.active ? '1' : ''} onText={(v) => setForm({ ...form, active: !!v })} options={[['1', 'Active'], ['', 'Off']]} /></Field>}
    </SidePanel>
  );
}

function History() {
  const [from, setFrom] = useState(todayDhaka(-7)); const [to, setTo] = useState(todayDhaka());
  const [rows, setRows] = useState<Change[] | null>(null); const [error, setError] = useState('');
  useEffect(() => {
    let on = true;
    api(`/accounts/audit?from=${from}&to=${to}`).then((r) => { if (on) { setRows(Array.isArray(r) ? r : []); setError(''); } }).catch((e) => on && setError(e.message));
    return () => { on = false; };
  }, [from, to]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  return <ChangeTable name="accounts-history" rows={rows} empty="No changes in this period"
    toolbar={<span className="fl-bar" style={{ display: 'inline-flex', gap: 6 }}><Text type="date" aria-label="From" value={from} max={to} onText={(v) => v && setFrom(v)} /><Text type="date" aria-label="To" value={to} min={from} onText={(v) => v && setTo(v)} /></span>} />;
}

/** Who changed what; a click shows the values before and after. */
export function ChangeTable({ name, rows, empty, toolbar, jobs }: { /** with the buyer and the job of each change */ jobs?: boolean; name: string; rows: Change[] | null; empty: string; toolbar?: React.ReactNode }) {
  const [open, setOpen] = useState<Change | null>(null), named = Boolean(jobs && rows?.some((r) => r.jobNo)), widths = jobs ? [130, 130, 160, 460] : [150, 190, 280, 420];
  const columns = useMemo<GridColumn<Change>[]>(() => [
    ...(named ? [{ key: 'buyer', header: 'Buyer', width: 120, value: (r: Change) => r.buyer || '' }, { key: 'job', header: 'Job', width: 110, value: (r: Change) => r.jobNo || '' }] : []),
    { key: 'at', header: 'Time', width: widths[0], value: (r) => when(r.at) },
    { key: 'user', header: 'User', width: widths[1], value: (r) => r.user },
    { key: 'action', header: 'Change', width: widths[2], value: (r) => words(r.action) },
    { key: 'entityType', header: 'Record', width: 160, hiddenByDefault: jobs, value: (r) => (r.entityType === 'REFERENCE_VALUE' ? 'List' : words(r.entityType)) },
    { key: 'what', header: 'Details', width: widths[3], value: (r) => diff(r).map(([k, a, b]) => `${k === 'Change' ? '' : `${k}: `}${a === '—' ? '' : `${a} → `}${b}`).join(' · ').slice(0, 160) },
    { key: 'reason', header: 'Reason', width: 220, value: (r) => reasonOf(r) },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [jobs, named]);
  return <>
    <DataGrid storageKey={name} exportName="change-history" rows={rows || []} columns={columns} rowKey={(r) => r.id} loading={!rows} onRowClick={setOpen} emptyText={empty} toolbarLeft={toolbar} />
    {open && <SidePanel title={words(open.action)} onClose={() => setOpen(null)}>
      <div className="fl-job fl-wide"><span><b>{open.user}</b><br />{when(open.at)}{open.jobNo && <><br />{[open.buyer, open.jobNo].filter(Boolean).join(' ')}</>}</span></div>
      {reasonOf(open) && <Facts rows={[['Reason', reasonOf(open)]]} />}
      <table className="fl-hours fl-wide" style={{ gridColumn: '1/-1' }}><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>{diff(open).map(([k, a, b]) => <tr key={k}><td>{k}</td><td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{a}</td><td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{b}</td></tr>)}</tbody></table>
    </SidePanel>}
  </>;
}

/** Why it was changed, where the person was asked. */
const reasonOf = (r: Change) => { const v = r.after && typeof r.after === 'object' ? r.after.reason || r.after.voidReason || r.after.cancelReason : ''; return typeof v === 'string' ? v : ''; };
/** The fields that differ between the two states of a record. */
function diff(r: Change): [string, string, string][] {
  const obj = (v: any) => (v && typeof v === 'object' && !Array.isArray(v) ? v : v === null || v === undefined ? {} : { value: v });
  const show = (v: any) => (v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v).slice(0, 200) : /^\d{4}-\d\d-\d\d(T00:00:00.000Z)?$/.test(v) ? fmtDate(v) : String(v));
  const a = obj(r.before), b = obj(r.after);
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !/^(id|createdAt|updatedAt|reason|voidReason|cancelReason)$|(By|ed)Id$|^(style|line|lot|order)Id$/.test(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [words(k.replace(/([a-z])([A-Z])/g, '$1 $2')), show(a[k]), show(b[k])]);
}
