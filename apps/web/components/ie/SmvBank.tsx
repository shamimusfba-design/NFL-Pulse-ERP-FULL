'use client';
import React, { useState } from 'react';
import { api } from '../../lib/api';
import { fmtDate, fmtNum } from '../../lib/format';
import { BankOperation } from '../../lib/ie';
import { Facts, Field, Kpis, LoadError, N, Num, Pick, post, SidePanel, Text, Tools, useLists } from '../fabric/kit';
import { Alert, Button, DataGrid, GridColumn, SkeletonTable, useCross, useToast, useFresh } from '../ui';
import { isIe, Page, sorted, useFilters } from './Registers';

const PART: Record<BankOperation['part'], string> = { SEWING: 'Sewing', HAND: 'Hand work', FINISHING: 'Finishing' };
export default function SmvBankWorkspace() { return <Page title="SMV Data Bank"><Bank /></Page>; }

/** Standard minutes of every operation that IE has timed; the bulletin takes its processes from here. */
function Bank() {
  const { show } = useToast(), { data, ready, error, load } = useLists({ rows: '/ie-smv-bank', me: '/auth/me' }), rows: BankOperation[] = data.rows || [], ie = isIe(data.me), [open, setOpen] = useState<Partial<BankOperation> | null>(null), [excel, setExcel] = useState(false);
  useFresh(load);
  const { shown, bar } = useFilters(rows, [['part', 'Section', (r) => PART[r.part]], ['group', 'Group', (r) => r.groupName], ['machine', 'Machine', (r) => r.machineType], ['item', 'Item', (r) => r.item]], (r) => `${r.code} ${r.operation} ${r.fabric} ${r.item} ${r.machineType} ${r.remarks}`);
  const x = useCross<BankOperation>([{ key: 'est', label: 'Estimated, not timed', tone: 'amber', test: (r) => !!r.estimated }, { key: 'used', label: 'Used in bulletins', tone: 'green', test: (r) => !!r.used }]), seen = x.rows(shown, 'cards');
  const done = (t: string) => { show(t); setOpen(null); setExcel(false); load(); };
  const columns: GridColumn<BankOperation>[] = [
    { key: 'code', header: 'Code', width: 80, value: (r) => r.code, render: (r) => <b>{r.code}</b> }, { key: 'operation', header: 'Operation', width: 260, value: (r) => r.operation }, { key: 'smv', header: 'SMV', width: 80, numeric: true, decimals: 3, value: (r) => r.smv }, { key: 'target', header: 'Pcs/hour', width: 90, numeric: true, value: (r) => Math.floor(60 / r.smv + 1e-9) }, { key: 'machineType', header: 'Machine', width: 170, value: (r) => r.machineType }, { key: 'groupName', header: 'Group', width: 150, value: (r) => r.groupName }, { key: 'part', header: 'Section', width: 100, value: (r) => PART[r.part] },
    { key: 'fabric', header: 'Fabric', width: 190, value: (r) => r.fabric }, { key: 'item', header: 'Item', width: 130, value: (r) => r.item }, { key: 'stitchLength', header: 'Stitch length', width: 105, value: (r) => r.stitchLength }, { key: 'estimated', header: 'Basis', width: 95, value: (r) => (r.estimated ? 'Estimated' : 'Timed') },
    { key: 'used', header: 'Bulletins', width: 90, numeric: true, value: (r) => r.used || '' }, { key: 'average', header: 'SMV in bulletins', width: 125, numeric: true, decimals: 3, value: (r) => r.average ?? '' }, { key: 'studiedOn', header: 'Timed on', width: 95, value: (r) => (r.studiedOn ? fmtDate(r.studiedOn) : '') }, { key: 'remarks', header: 'Remarks', width: 170, value: (r) => r.remarks }, { key: 'by', header: 'By', width: 120, hiddenByDefault: true, value: (r) => r.by || '' },
  ];
  return <div className="fl-page"><Tools>{ie && <><Button variant="primary" onClick={() => setOpen({})}>+ Operation</Button><Button onClick={() => setExcel(true)}>Excel</Button></>}</Tools>{bar}<LoadError error={error} retry={load} />
    {!ready ? !error && <SkeletonTable rows={8} /> : <><Kpis {...x.cards} items={[{ label: 'Operations', value: seen.length, tone: 'blue' }, { label: 'Used in bulletins', value: seen.filter((r) => r.used).length, tone: 'green', pick: 'used' }, { label: 'Estimated, not timed', value: seen.filter((r) => r.estimated).length, tone: 'amber', pick: 'est' }]} />
      <DataGrid storageKey="ie-smv-bank" exportName="smv-data-bank" {...x.table(shown)} columns={columns} rowKey={(r) => r.id} emptyText="No operation entered yet" onRowClick={ie ? setOpen : undefined} /></>}
    {open && <OperationPanel key={open.id || 'new'} row={open} rows={rows} onClose={() => setOpen(null)} onDone={done} />}{excel && <BankExcel onClose={() => setExcel(false)} onDone={done} />}</div>;
}

function OperationPanel({ row, rows, onClose, onDone }: { row: Partial<BankOperation>; rows: BankOperation[]; onClose: () => void; onDone: (t: string) => void }) {
  const [f, setF] = useState({ part: row.part || 'SEWING', code: row.code || '', groupName: row.groupName || '', operation: row.operation || '', machineType: row.machineType || '', fabric: row.fabric || '', item: row.item || '', stitchLength: row.stitchLength || '', smv: row.smv ? String(row.smv) : '', basis: row.estimated ? 'EST' : 'TIMED', studiedOn: row.studiedOn || '', remarks: row.remarks || '' }), set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const same = rows.filter((r) => r.part === f.part), list = (id: string, values: string[]) => <datalist id={id}>{sorted(values).map((v) => <option key={v} value={v} />)}</datalist>;
  return <SidePanel title={row.id ? `Operation ${row.code}` : 'New operation'} onClose={onClose} extra={row.id && <Button type="button" onClick={async () => { await post(`/ie-smv-bank/${row.id}/remove`); onDone('Operation removed'); }}>Remove</Button>} onSave={async () => { const { basis, studiedOn, ...rest } = f; await post('/ie-smv-bank', { id: row.id, ...rest, smv: N(f.smv), estimated: basis === 'EST', studiedOn: studiedOn || undefined }); onDone('Operation saved'); }}>
    {row.id && <Facts rows={[['Used in', row.used ? `${fmtNum(row.used)} bulletins` : ''], ['SMV in bulletins', row.average ?? '']]} />}
    <Field label="Section"><Pick value={f.part} onText={set('part')} options={Object.entries(PART)} /></Field><Field label="Code"><Text required maxLength={20} placeholder="1.10" value={f.code} onText={set('code')} /></Field>
    <Field label="Operation" wide><Text required maxLength={120} value={f.operation} onText={set('operation')} /></Field>
    <Field label="Group"><Text maxLength={80} list="smv-groups" value={f.groupName} onText={set('groupName')} /></Field><Field label="Machine"><Text maxLength={60} list="smv-machines" value={f.machineType} onText={set('machineType')} /></Field>
    <Field label="SMV"><Num required min={0.001} max={100} value={f.smv} onText={set('smv')} /></Field><Field label="Basis"><Pick value={f.basis} onText={set('basis')} options={[['TIMED', 'Timed'], ['EST', 'Estimated']]} /></Field>
    <Field label="Fabric"><Text maxLength={120} value={f.fabric} onText={set('fabric')} /></Field><Field label="Item"><Text maxLength={80} list="smv-items" value={f.item} onText={set('item')} /></Field>
    <Field label="Stitch length"><Text maxLength={40} value={f.stitchLength} onText={set('stitchLength')} /></Field><Field label="Timed on"><Text type="date" value={f.studiedOn} onText={set('studiedOn')} /></Field>
    <Field label="Remarks" wide><Text maxLength={200} value={f.remarks} onText={set('remarks')} /></Field>
    {list('smv-groups', same.map((r) => r.groupName))}{list('smv-machines', same.map((r) => r.machineType))}{list('smv-items', same.map((r) => r.item))}
  </SidePanel>;
}

type Check = { rows: number; added: number; changed: number; skipped: number; sheets: string[]; changes: { code: string; operation: string; from: number; to: number }[] };
function BankExcel({ onClose, onDone }: { onClose: () => void; onDone: (t: string) => void }) {
  const [file, setFile] = useState<File | null>(null), [check, setCheck] = useState<Check | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const send = (f: File, dry: boolean) => { const body = new FormData(); body.append('file', f); return api(`/ie-smv-bank/excel${dry ? '?dryRun=1' : ''}`, { method: 'POST', body }); };
  const read = async (f: File | null) => { setFile(f); setCheck(null); setError(''); if (!f) return; setBusy(true); try { setCheck(await send(f, true)); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  return <SidePanel title="SMV data bank from Excel" onClose={onClose} disabled={busy || !check || !(check.added + check.changed)} saveLabel={check ? `Save ${check.added + check.changed} operations` : 'Save'} onSave={async () => { const r = await send(file!, false); onDone(`${r.saved} operations saved`); }}>
    <label className="fl-f fl-wide">File<input className="fl-input" type="file" accept=".xls,.xlsx,.xlsm" onChange={(e) => read(e.target.files?.[0] || null)} /></label>
    {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    {check && <><Facts rows={[['Sheets', check.sheets.join(', ')], ['Operations', fmtNum(check.rows)], ['New', fmtNum(check.added)], ['Changed', fmtNum(check.changed)], ['Without SMV or twice', check.skipped ? fmtNum(check.skipped) : '']]} />
      {check.changes.filter((c) => c.from !== c.to).slice(0, 50).map((c) => <div key={c.code} className="fl-job fl-wide"><span>{c.code} · {c.operation}</span><b>{c.from} to {c.to}</b></div>)}</>}
  </SidePanel>;
}
