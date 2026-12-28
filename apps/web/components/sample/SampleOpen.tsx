'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { buyerName } from '../../lib/buyer';
import type { SampleLine } from '../../lib/sample-list';
import { LoadError, SidePanel } from '../fabric/kit';
import type { ScheduleRow } from './schedule';
import { LinePanel } from './SchedulePanels';
import { StylePanel } from './StylePanel';

/** Opens a sample where its record is: the style for one that is ordered in the ERP, the line of its colour for one of the monthly report. */
export function SampleOpen({ row, onClose, onSaved }: { row: SampleLine; onClose: () => void; onSaved: (t: string) => void }) {
  const [d, setD] = useState<{ can: boolean; rows: ScheduleRow[] } | null>(null), [error, setError] = useState(''), [line, setLine] = useState(row.lines[0]);
  const load = useCallback(async () => { try { const x = await api(`/merch/sample-schedule?month=${row.month}`); setD({ can: x.can, rows: x.rows.map((r: ScheduleRow) => ({ ...r, buyer: buyerName(r.buyer) })) }); setError(''); } catch (e: any) { setError(e.message); } }, [row.month]);
  useEffect(() => { if (row.lines.length) load(); }, [row.lines.length, load]);
  if (row.sampleStyleId) return <StylePanel id={row.sampleStyleId} onClose={onClose} onChanged={onSaved} />;
  const at = d?.rows.find((r) => r.id === line);
  if (at) return <LinePanel key={at.id} row={at} rows={d!.rows} can={d!.can} colours={d!.rows.filter((r) => row.lines.includes(r.id))} onColour={setLine} onClose={onClose} onSaved={(t) => { onSaved(t); onClose(); }} />;
  return <SidePanel title={row.styleNo} onClose={onClose}><div className="fl-wide">{d ? <LoadError error="This sample is not in the schedule any more" retry={load} /> : <LoadError error={error} retry={load} />}</div></SidePanel>;
}
