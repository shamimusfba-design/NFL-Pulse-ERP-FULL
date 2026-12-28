'use client';
import React, { useState } from 'react';
import { fmtNum } from '../../lib/format';
import { LineDay, monthBefore } from '../../lib/room';
import { monthText } from '../../lib/week';
import { monthTarget, productionRows } from '../../../api/src/samples/production.sheet';
import { Facts, Field, post, SidePanel } from '../fabric/kit';
import { Alert } from '../ui';

/** The factory's Production & Productivity report and its monthly KPI report, one or both at once. Each sheet is a month; the last fourteen are taken. */
export function ProductionImport({ today, onClose, onSaved }: { today: string; onClose: () => void; onSaved: (t: string) => void }) {
  const [rows, setRows] = useState<LineDay[]>([]), [targets, setTargets] = useState<Record<string, number>>({}), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const read = async (files: File[]) => {
    if (!files.length) return; setBusy(true); setError(''); setRows([]); setTargets({});
    try {
      const XLSX = await import('xlsx'), from = monthBefore(today.slice(0, 7), 13), found: LineDay[] = [], aims: Record<string, number> = {};
      for (const file of files) { const book = XLSX.read(await file.arrayBuffer(), { cellDates: true }); for (const name of book.SheetNames) { const cells = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true }) as unknown[][], aim = monthTarget(name, cells); found.push(...productionRows(name, cells).filter((r) => r.day.slice(0, 7) >= from && r.day <= today)); if (aim && aim.month >= from) aims[aim.month] = aim.pcs; } }
      if (!found.length && !Object.keys(aims).length) throw new Error('No production found. The sheets are named by month, like "Nov\'26"');
      setRows(found); setTargets(aims);
    } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); }
  };
  const months = [...new Set([...rows.map((r) => r.day.slice(0, 7)), ...Object.keys(targets)])].sort().reverse();
  const save = async () => { const r = await post('/merch/sample-room/production', { rows, targets }); onSaved(`${fmtNum(r.days)} days of production and ${fmtNum(r.targets)} month targets saved`); };
  return <SidePanel title="Import production" onClose={onClose} saveLabel="Import" disabled={busy || !months.length} onSave={save}>
    <Field label="Production & Productivity report, KPI report" wide><input className="fl-input" type="file" multiple accept=".xlsx,.xls" onChange={(e) => read([...(e.target.files || [])])} /></Field>
    {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    {months.length > 0 && <Facts rows={months.map((m) => { const l = rows.filter((r) => r.day.startsWith(m)); return [monthText(m), [l.length && `${fmtNum(l.reduce((n, r) => n + r.pcs, 0))} pcs in ${new Set(l.map((r) => r.day)).size} days`, targets[m] && `target ${fmtNum(targets[m])}`].filter(Boolean).join(', ')]; })} />}
  </SidePanel>;
}
