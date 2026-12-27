'use client';
import React, { useState } from 'react';
import { cleanParts, DASH_GROUPS, DASH_PARTS, DashboardParts as Parts, DashGroup, keepParts } from '../../lib/dashboard-parts';
import { post } from '../fabric/kit';
import { Alert, Button, useToast } from '../ui';

const PAGES = [...new Set(DASH_PARTS.map((p) => p[1]))], COLOURS = ['#2563eb', '#0d9488', '#7c3aed'];
/** Settings > Dashboard: the factory switches cards and charts of the dashboards off and on, for those who see all jobs and for those on their own jobs. */
export default function DashboardParts({ saved, reload }: { saved: Parts & { can: boolean }; reload: () => void }) {
  const { show: toast } = useToast(), was = cleanParts(saved), [hidden, setHidden] = useState(was.hidden), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const changed = JSON.stringify(cleanParts({ hidden })) !== JSON.stringify(was), count = DASH_GROUPS.reduce((a, [g]) => a + hidden[g].length, 0);
  const flip = (g: DashGroup, id: string) => setHidden({ ...hidden, [g]: hidden[g].includes(id) ? hidden[g].filter((x) => x !== id) : [...hidden[g], id] });
  async function save() {
    setBusy(true); setError('');
    try { const r = await post('/settings/dashboard', { hidden }, 'PUT'); if (!r?.hidden) throw new Error('The ERP server is not connected'); keepParts(r); toast('Saved. The dashboards follow it when they are opened next.'); reload(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return <>
    <Alert tone="info">A tick shows the card or chart on the dashboard. Without the tick it is left out for that group. This is display only: nobody sees more jobs or prices than the login allows.{!saved.can && ' Management changes this.'}</Alert>
    <div className="st-cards">{PAGES.map((page, i) => (
      <section className="st-card" key={page} style={{ '--st': COLOURS[i % COLOURS.length] } as React.CSSProperties}><h2>{page}</h2>
        {DASH_PARTS.filter((p) => p[1] === page).map(([id, , name, groups]) => (
          <div className={`st-part${groups.some((g) => hidden[g].includes(id)) ? ' is-own' : ''}`} key={id}><span>{name}</span>
            {DASH_GROUPS.map(([g, label]) => (groups.includes(g) ? <label key={g}><input type="checkbox" disabled={!saved.can} checked={!hidden[g].includes(id)} onChange={() => flip(g, id)} />{label}</label> : <span key={g} />))}
          </div>))}
      </section>))}</div>
    {saved.can && count > 0 && !changed && <p><Button size="sm" onClick={() => setHidden({ ALL: [], OWN: [] })}>Show everything again</Button></p>}
    {changed && <div className="st-save" role="status">{error ? <Alert tone="danger">{error}</Alert> : <span>{count} left out</span>}<span style={{ flex: 1 }} /><Button onClick={() => { setHidden(was.hidden); setError(''); }}>Undo</Button><Button data-enter="save" variant="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></div>}
  </>;
}
