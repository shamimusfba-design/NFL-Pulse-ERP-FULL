'use client';

import { ChevronDown, ChevronsDown, ChevronsUp, PencilLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, NFL_LIVE_SIGN_OUT } from '../../lib/api';
import { NFL_LIVE as SITE } from '../../lib/nfl-live';
import { loadDisplay } from '../../lib/settings';
import { useFold } from './SubMenu';

/**
 * NFL Live is a separate software with its own repository, sign-in and database. The ERP shows the published site itself,
 * never a copy of it, so every release of NFL Live is here at once.
 *
 * With ?in=erp NFL Live leaves out its own menu, top bar and Logout and sends its menu here (src/services/erpFrame.ts there).
 * So a page added to NFL Live is in this strip too, and each user finds only what NFL Live allows that user.
 */
type Item = { id: string; group: string; name: string; count: string; main: boolean };

export default function NflLiveFrame() {
  const frame = useRef<HTMLIFrameElement>(null), strip = useRef<HTMLElement>(null), told = useRef('');
  const [src, setSrc] = useState(''), [items, setItems] = useState<Item[]>([]), [user, setUser] = useState('');
  const [open, setOpen] = useState<{ group: string; left: number; top: number } | null>(null);
  const [folded, fold] = useFold('nos-live-menu-folded');
  const groups = useMemo(() => [...new Set(items.filter((i) => !i.main).map((i) => i.group))], [items]), main = items.find((i) => i.main);

  useEffect(() => {
    // The site lets a browser keep its page for an hour; a new address each time brings a release here at the next opening.
    let signOut = false; try { signOut = localStorage.getItem(NFL_LIVE_SIGN_OUT) === '1'; } catch { /* storage is off */ }
    setSrc(`${SITE}/?in=erp&theme=${loadDisplay().theme}&opened=${Date.now()}${signOut ? '&signout=1' : ''}`);
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== SITE || e.source !== frame.current?.contentWindow || e.data?.nflLive !== 'menu' || !Array.isArray(e.data.items)) return;
      setItems(e.data.items); setUser(String(e.data.user || '')); setOpen(null);
      try { localStorage.removeItem(NFL_LIVE_SIGN_OUT); } catch { /* storage is off */ }
      // Where its entries go (demo-site/feed.ts). NFL Live takes it from an Admin only and tells every phone.
      if (e.data.user && told.current !== e.data.user) { told.current = e.data.user; api('/nfl-live/link').then((f) => { if (f?.url && f.key) send({ erp: 'feed', url: f.url, key: f.key }); }).catch(() => undefined); }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const send = (message: object) => frame.current?.contentWindow?.postMessage(message, SITE);
  // Day and Night are chosen in the ERP's header only
  useEffect(() => {
    const root = document.documentElement, watch = new MutationObserver(() => send({ erp: 'theme', theme: root.dataset.theme === 'dark' ? 'dark' : 'light' }));
    watch.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(null);
    const down = (e: MouseEvent) => { if (!strip.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); strip.current?.querySelector<HTMLElement>('[aria-expanded=true]')?.focus(); } };
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key);
    window.addEventListener('blur', close); window.addEventListener('resize', close); // blur: a click inside NFL Live
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  }, [open]);

  const choose = (id: string) => { setOpen(null); send({ erp: 'open', id }); frame.current?.focus(); };
  const toggle = (group: string, button: HTMLElement) => {
    if (open?.group === group) { setOpen(null); return; }
    const at = button.getBoundingClientRect();
    setOpen({ group, left: Math.max(8, Math.min(at.left, window.innerWidth - 268)), top: at.bottom });
  };

  return (
    <div className="live-frame">
      {items.length > 0 && (
        <nav className={`live-menu${folded ? ' is-folded' : ''}`} aria-label="NFL Live" ref={strip}>
          {!folded && <>{groups.map((g) => {
            const list = items.filter((i) => i.group === g && !i.main), count = list.find((i) => i.count)?.count, shown = open?.group === g;
            return (
              <div key={g}>
                <button type="button" aria-expanded={shown} onClick={(e) => toggle(g, e.currentTarget)}>{g}{count && <em>{count}</em>}<ChevronDown size={14} aria-hidden /></button>
                {shown && <div className="live-list" style={{ left: open.left, top: open.top }}>{list.map((i) => <button key={i.id} type="button" onClick={() => choose(i.id)}>{i.name}{i.count && <em>{i.count}</em>}</button>)}</div>}
              </div>
            );
          })}
          <span title={`Signed in to NFL Live as ${user}`}>{user}</span>
          {main && <button type="button" className="nos-btn nos-btn-primary" title={main.name} aria-label={main.name} onClick={() => choose(main.id)}><PencilLine size={15} aria-hidden />{main.name}</button>}</>}
          <button type="button" className="live-fold" aria-expanded={!folded} aria-label={folded ? 'Show NFL Live menu' : 'Hide NFL Live menu'} title={folded ? 'Show NFL Live menu' : 'Hide NFL Live menu'} onClick={() => { setOpen(null); fold(); }}>{folded ? <ChevronsDown size={18} aria-hidden /> : <ChevronsUp size={18} aria-hidden />}</button>
        </nav>
      )}
      {src && <iframe ref={frame} src={src} title="NFL Live" allow="fullscreen; screen-wake-lock; clipboard-write; autoplay" />}
    </div>
  );
}
