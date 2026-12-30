'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { post } from '../fabric/kit';
import { Button, useToast } from '../ui';

/** Demo mode of the free site. The factory's own server has no such address, so the card is not there. */
export default function DemoCard() {
  const { show: toast } = useToast(), [mode, setMode] = useState<{ on: boolean; can: boolean } | null>(null), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { api('/demo-mode').then((m) => { if (typeof m?.on === 'boolean') setMode(m); }).catch(() => {}); }, []);
  if (!mode?.can) return null;
  // The site reloads every open page once the other database is there (demo-site/page.js).
  const change = async () => { setBusy(true); try { await post('/demo-mode', { on: !mode.on }); } catch (e) { toast((e as Error).message, 'err'); setBusy(false); setSure(false); } };
  return (
    <section className="st-card"><h2>Demo mode <small>{mode.on ? 'On' : 'Off'}</small></h2><div className="st-mine">
      <p>{mode.on ? 'Off: every page is empty for real entry. Buyers, lines, floors and users stay.' : 'On: the demo data shows again. Real entries are kept apart.'}</p>
      {busy ? <p role="status">Changing, up to a minute</p> : sure
        ? <div className="fl-chips"><Button variant="primary" onClick={change}>{mode.on ? 'Yes, switch off' : 'Yes, switch on'}</Button><Button onClick={() => setSure(false)}>Cancel</Button></div>
        : <Button onClick={() => setSure(true)}>{mode.on ? 'Switch off' : 'Switch on'}</Button>}
    </div></section>
  );
}
