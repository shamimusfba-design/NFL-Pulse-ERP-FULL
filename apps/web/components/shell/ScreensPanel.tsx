'use client';
import { useEffect, useState } from 'react';
import { pageOf, sectionOf } from '../../lib/navigation';
import { closeMonitor, connect, isOnline, MONITOR, nameScreen, ownScreen, removeScreen, Screen, targetScreen, watchScreens } from '../../lib/screens';
import { Field, SidePanel, Text } from '../fabric/kit';
import { Alert, Button } from '../ui';

const pageName = (path: string) => { const page = path.split('?')[0]; if (page === '/floor-display') return 'Sewing Lines, TV screen'; const s = sectionOf(path); return [s?.short || s?.name, pageOf(s, path)?.name].filter((x, i, l) => x && l.indexOf(x) === i).join(' › ') || page; };

/** The screens of the factory: the administrator connects to one, and every computer can be made one here. */
export default function ScreensPanel({ admin, onClose }: { admin: boolean; onClose: () => void }) {
  const [list, setList] = useState<Screen[] | null>(null), [connected, setConnected] = useState<boolean | null>(null), [error, setError] = useState(''), own = ownScreen(), [name, setName] = useState(own?.name || '');
  useEffect(() => (admin ? watchScreens((l, on) => { setList(l); setConnected(on); }) : undefined), [admin]);
  const others = (list || []).filter((s) => s.id !== own?.id), now = targetScreen()?.id;
  return <SidePanel title="Screens" onClose={onClose} onSave={name.trim() !== (own?.name || '') ? async () => { await nameScreen(name); onClose(); } : undefined} saveLabel={name.trim() ? 'Make this computer a screen' : 'Stop using as a screen'}>
    {admin && <div className="fl-wide">
      {connected === false && <Alert tone="danger">No connection to the screens of other computers</Alert>}
      <ul className="screen-list">{others.map((s) => { const on = isOnline(s.seen); return <li key={s.id} className={on ? 'is-on' : ''}>
        <i aria-hidden /><span><b>{s.name}</b><small>{on ? 'On' : 'Off'}{s.view ? ` · ${pageName(s.view.path)}` : ''}</small></span>
        {s.id === MONITOR ? <Button type="button" size="sm" onClick={() => { closeMonitor(); setList(others.filter((x) => x !== s)); }}>Close</Button> : !on && <Button type="button" size="sm" variant="quiet" onClick={() => removeScreen(s.id).catch((e) => setError(e.message))}>Remove</Button>}
        <Button type="button" size="sm" variant="primary" disabled={s.id === now} onClick={() => { connect(s); onClose(); }}>{s.id === now ? 'Connected' : 'Connect'}</Button>
      </li>; })}</ul>
      {list && !others.length && <p>No screens yet</p>}{error && <Alert tone="danger">{error}</Alert>}
    </div>}
    <Field label="Name of this computer as a screen" wide><Text value={name} onText={setName} placeholder="Sewing 1" maxLength={40} /></Field>
  </SidePanel>;
}
