'use client';
import React, { useState } from 'react';
import { fmtNum } from '../../lib/format';
import type { Rate } from '../../lib/job-sewing';
import { Facts, Field, N, Num, post, SidePanel } from '../fabric/kit';
import { Button } from '../ui';

/** What one person costs the factory in one working minute: with it the CM of a job is compared with what its sewing cost. */
export function MinuteRate({ rate, can, onDone }: { rate: Rate | null; can: boolean; onDone: () => unknown }) {
  const [open, setOpen] = useState(false), [taka, setTaka] = useState(''), [dollar, setDollar] = useState(''), t = N(taka), d = N(dollar);
  if (!can) return null;
  return <><Button size="sm" onClick={() => { setTaka(String(rate?.taka ?? '')); setDollar(String(rate?.dollar ?? '')); setOpen(true); }}>{rate ? `Cost per minute ${fmtNum(rate.taka, 2)} Tk` : 'Enter cost per minute'}</Button>
    {open && <SidePanel title="Cost per minute" onClose={() => setOpen(false)} disabled={!(t > 0 && d >= 1)} onSave={async () => { await post('/ie-cm/minute', { taka: t, dollar: d }); setOpen(false); await onDone(); }}>
      <Field label="Cost of one person per minute (Tk)"><Num required max={1000} value={taka} onText={setTaka} /></Field><Field label="Tk per dollar"><Num required max={1000} value={dollar} onText={setDollar} /></Field>
      <Facts rows={[['In dollars', t > 0 && d >= 1 ? `$${fmtNum(t / d, 4)}` : '']]} />
    </SidePanel>}</>;
}
