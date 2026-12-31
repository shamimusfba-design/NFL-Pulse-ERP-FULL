'use client';
import React, { useState } from 'react';
import { fmtNum } from '../../lib/format';
import { KpiMonth, LineDay, monthBefore } from '../../lib/room';
import { monthText } from '../../lib/week';
import { monthKpi, monthTarget, productionRows } from '../../../api/src/samples/production.sheet';
import { Facts, Field, post, SidePanel } from '../fabric/kit';
import { Alert } from '../ui';

/** The factory's Production & Productivity report and its monthly KPI report, one or both at once. Each sheet is a month; the last fourteen are taken. */
export function ProductionImport({ today, onClose, onSaved }: { today: string; onClose: () => void; onSaved: (t: string) => void }) {
  const [rows, setRows] = useState<LineDay[]>([]), [targets, setTargets] = useState<Record<string, number>>({}), [kpi, setKpi] = useState<Record<string, KpiMonth>>({}), [busy, setBusy] = useState(false), [error, setError] = useState(''), [names, setNames] = useState('');
  const read = async (files: File[]) => {
    if (!files.length) return; setBusy(true); setError(''); setRows([]); setTargets({}); setKpi({}); setNames(files.map((f) => f.name).join(', ').slice(0, 300));
    try {
      const XLSX = await import('xlsx'), from = monthBefore(today.slice(0, 7), 13), found: LineDay[] = [], aims: Record<string, number> = {}, told: Record<string, KpiMonth> = {};
      for (const file of files) { const book = XLSX.read(await file.arrayBuffer(), { cellDates: true }); for (const name of book.SheetNames) { const cells = XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true }) as unknown[][], aim = monthTarget(name, cells), k = monthKpi(name, cells); found.push(...productionRows(name, cells).filter((r) => r.day.slice(0, 7) >= from && r.day <= today)); if (aim && aim.month >= from) aims[aim.month] = aim.pcs; if (k && k.month >= from) told[k.month] = k.kpi; } }
      if (!found.length && !Object.keys(aims).length) throw new Error('No production found. The sheets are named by month, like "Nov\'26"');
      setRows(found); setTargets(aims); setKpi(told);
    } catch (e: any) { setError(e.message || 'Could not read the file'); } finally { setBusy(false); }
  };
  const months = [...new Set([...rows.map((r) => r.day.slice(0, 7)), ...Object.keys(targets)])].sort().reverse();
  const save = async () => { const r = await post('/merch/sample-room/production', { rows, targets, kpi, file: names }); onSaved(`Saved: ${([[r.days, 'days of production'], [r.targets, 'month targets'], [r.kpi, 'months of KPI']] as const).filter(([n]) => n).map(([n, what]) => `${fmtNum(n)} ${what}`).join(', ') || 'nothing new'}`); };
  return <SidePanel title="Import production and KPI" onClose={onClose} saveLabel="Import" disabled={busy || !months.length} onSave={save}>
    <Field label="Production & Productivity report, KPI report" wide><input className="fl-input" type="file" multiple accept=".xlsx,.xls" onChange={(e) => read([...(e.target.files || [])])} /></Field>
    {busy && <div className="fl-wide">Checking…</div>}{error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
    {months.length > 0 && <Facts rows={months.map((m) => { const l = rows.filter((r) => r.day.startsWith(m)); return [monthText(m), [l.length && `${fmtNum(l.reduce((n, r) => n + r.pcs, 0))} pcs in ${new Set(l.map((r) => r.day)).size} days`, targets[m] && `target ${fmtNum(targets[m])}`, kpi[m]?.delivered && `${fmtNum(kpi[m].onTime!)} of ${fmtNum(kpi[m].delivered!)} styles on time`].filter(Boolean).join(', ')]; })} />}
  </SidePanel>;
}
