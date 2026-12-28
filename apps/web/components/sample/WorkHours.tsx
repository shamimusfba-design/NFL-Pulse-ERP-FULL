'use client';
import React, { useEffect, useState } from 'react';
import { DAY_HOURS, hoursOn, usualHours } from '../../lib/room';
import { fmtDay } from '../../lib/format';
import { N, Num, post } from '../fabric/kit';
import { RoomProps } from './room';

/** Working hours of all lines: of every day from today, or of one day only. Saved when the field is left or with Enter. */
export function WorkHours({ d, saved, day }: Pick<RoomProps, 'd' | 'saved'> & { day?: string }) {
  // Sunday has no usual hours, so the general field asks for a working day
  const week = new Date(d.today).getUTCDay() === 0 ? Object.entries(d.crew.hours).sort().at(-1)?.[1] ?? DAY_HOURS : usualHours(d.crew, d.today), had = day ? hoursOn(d.crew, day) : week;
  return <Hours key={day} had={had} name={day ? `Hours, ${fmtDay(day)}` : 'Working hours'} can={d.can.room && (!day || day >= d.today)} save={async (hours) => { await post('/merch/sample-room/hours', { hours, day }, 'PUT'); saved(day ? `${fmtDay(day)}: ${hours} hours` : `${hours} working hours from today`); }} fail={saved} />;
}
function Hours({ had, name, can, save, fail }: { had: number; name: string; can: boolean; save: (n: number) => Promise<void>; fail: (t: string) => void }) {
  const [v, setV] = useState(String(had)), [busy, setBusy] = useState(false); useEffect(() => setV(String(had)), [had]);
  const go = async () => { if (busy || v === '' || N(v) === had) { if (v === '') setV(String(had)); return; } setBusy(true); try { await save(N(v)); } catch (e: any) { setV(String(had)); fail(e.message); } finally { setBusy(false); } };
  return <label className="sr-hours" data-enter-area>{name}<Num max={24} step={0.5} disabled={!can} value={v} onText={setV} onBlur={go} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }} /></label>;
}
