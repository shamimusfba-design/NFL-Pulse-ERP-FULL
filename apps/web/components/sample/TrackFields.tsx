'use client';
import React from 'react';
import { hasEmb, hasPrint, Track, TRACK_NAME, TrackDate } from '../../lib/sample-track';
import { Field, Text } from '../fabric/kit';

/** The day of every step. Print and embroidery stand here only for a sample that has them. */
export function TrackFields({ track: t, finish, today, disabled, onChange }: { track: Track; finish: string | null; today: string; disabled?: boolean; onChange: (t: Track) => void }) {
  const set = (k: keyof Track) => (v: string) => { const { [k]: _, ...rest } = t; onChange(v ? { ...rest, [k]: v } : rest); }, print = !finish || hasPrint(finish, t), emb = !finish || hasEmb(finish, t);
  const day = (k: TrackDate, min?: string) => <Field key={k} label={TRACK_NAME[k]}><Text type="date" max={today} min={min} value={t[k] || ''} disabled={disabled} onText={set(k)} /></Field>;
  const to = (k: 'printTo' | 'embTo', label: string) => <Field key={k} label={label}><Text maxLength={60} value={t[k] || ''} disabled={disabled} onText={set(k)} /></Field>;
  return <>
    <h3 className="sm-sec">Steps</h3>
    {day('knit')}{day('dye', t.knit)}{day('pattern')}{day('fabric')}{day('trims')}{day('cut')}
    {print && <>{day('printOut')}{day('printIn', t.printOut)}{t.printOut && to('printTo', 'Printed at')}</>}{emb && <>{day('embOut')}{day('embIn', t.embOut)}{t.embOut && to('embTo', 'Embroidered at')}</>}
    {day('sewStart')}{day('finish', t.sewStart)}{day('handover', t.finish)}
  </>;
}
