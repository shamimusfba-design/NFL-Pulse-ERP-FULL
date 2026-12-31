'use client';
import { Check, MonitorPlay } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useEffect, useState } from 'react';
import { canOpen, leave, onScreens, open, runScreen, screenRole, send, targetScreen, unsent } from '../../lib/screens';
import './screens.css';

/** Tells the connected screen which page is open. On its own, so that only this part waits for the address when the site is built. */
function Address() { const path = usePathname(), search = useSearchParams().toString(); useEffect(() => { send(); }, [path, search]); return null; }

/** Around every page: a window that is a screen follows here, and the PC that is connected to one says so (lib/screens.ts). */
export default function Screens({ children }: { children: React.ReactNode }) {
  const router = useRouter(), path = usePathname() || '/', [round, setRound] = useState(0), [, draw] = useState(0);
  useEffect(() => { open.go = (to) => router.push(to); open.again = () => setRound((n) => n + 1); }, [router]);
  useEffect(() => onScreens(() => draw((n) => n + 1)), []);
  const away = /^\/(login|buyer|print)\b/.test(path), [role, setRole] = useState(''), [ready, setReady] = useState(false);
  useEffect(() => { const look = () => setRole(screenRole()); look(); setReady(true); return onScreens(look); }, []);
  useEffect(() => { if (role && !away) return runScreen(); }, [role, away]);
  const to = ready && !away ? targetScreen() : null, lost = [...unsent];
  return <>
    <Suspense fallback={null}><Address /></Suspense>
    <Fragment key={round}>{children}</Fragment>
    {(to || (ready && lost.length > 0)) && <div className="screen-bar" role="status" data-nos>
      <MonitorPlay size={18} aria-hidden />
      {to && <b>{to.name}</b>}
      {to && !canOpen(to, path) ? <span className="is-bad">This TV cannot open this page</span> : lost.length > 0 ? <span className="is-bad">{lost.join(', ')}: not sent, no connection</span> : <span>Connected</span>}
      {to && <button type="button" onClick={leave}><Check size={16} aria-hidden />Done</button>}
    </div>}
  </>;
}
