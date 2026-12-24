'use client';
import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { LoadError, SidePanel } from '../fabric/kit';
import type { SampleRow } from './sample';
import { SamplePanel, StyleForm } from './SamplePanel';

/** The panel of one style, opened from any sample screen. It stays open after a step, on the next one. */
export function StylePanel({ id, row: given, onClose, onChanged }: { id: string; row?: SampleRow; onClose: () => void; onChanged: (text: string) => void }) {
  const [row, setRow] = useState<SampleRow | null>(given || null), [edit, setEdit] = useState(false), [error, setError] = useState('');
  const load = useCallback(async () => { try { const r: SampleRow = await api(`/merch/samples/${id}`); setRow(r); setError(''); return r; } catch (e: any) { setError(e.message); throw e; } }, [id]);
  useEffect(() => { if (!given) load().catch(() => null); }, [given, load]);
  if (!row) return <SidePanel title="Sample" onClose={onClose}><div className="fl-wide"><LoadError error={error} retry={() => { load().catch(() => null); }} /></div></SidePanel>;
  const done = (text: string, r: SampleRow) => { setRow(r); setEdit(false); onChanged(text); };
  if (edit) return <StyleForm row={row} onClose={() => setEdit(false)} onDone={done} />;
  const s = row.sheets.at(-1);
  return <SamplePanel key={`${row.stage}|${row.state}|${row.sheets.length}|${s?.makeStage}|${s?.sewnQty}|${s?.labDipStatus}|${s?.yarnReqStatus}`} row={row} onClose={onClose} onDone={done} onReload={load} onEdit={() => setEdit(true)} />;
}
