'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { api, refreshSession } from '../lib/api';
import { pageOf, sectionOf } from '../lib/navigation';
import useAddress from '../lib/useAddress';
import { applyDisplay, loadDisplay, readStoredLimits, saveDisplay, syncSettings } from '../lib/settings';
import { PageNameContext } from './PagePath';
import { PagePrintHead } from './print/PagePrint';
import { listenToKeys } from './shell/keyboard';
import CommandPalette from './shell/CommandPalette';
import Opening from './shell/Opening';
import PageTabs from './shell/PageTabs';
import Sidebar from './shell/Sidebar';
import Topbar from './shell/Topbar';
import './shell/shell.css';
import { readStore, rememberPage, writeStore } from './shell/store';

type Theme = 'light' | 'dark';
if (typeof window !== 'undefined') readStoredLimits();

function showTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.classList.toggle('dark', t === 'dark');
}

/** Tells which ?view of the page is open. On its own, so that only this part waits for the address when the site is built. */
function View({ onView }: { onView: (v: string) => void }) {
  const view = useSearchParams().get('view') || '';
  useLayoutEffect(() => { onView(view); }, [view, onView]);
  return null;
}

/** The frame of every screen: side menu, header with search, the tabs of the section, and the page. */
export default function Shell({ children, title }: { children: React.ReactNode; title: string }) {
  const pathname = usePathname() || '/';
  const [view, setView] = useState(''), address = view ? `${pathname}?view=${encodeURIComponent(view)}` : pathname;
  const [pageName, setPageName] = useState<string | null>(null);
  const [user, setUser] = useState<{ name?: string; roles?: string[] } | null>(null);
  /** A new round draws the page again with the limits that the server just sent. */
  const [limitsRound, setLimitsRound] = useState(0);
  const [theme, setTheme] = useState<Theme>('light');
  const [tasks, setTasks] = useState(0);
  const [narrow, setNarrow] = useState(false);
  /** Phone: the side menu is a drawer. */
  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    let here = true;
    const show = (t: Theme) => { setTheme(t); showTheme(t); };
    const display = loadDisplay(); applyDisplay(display); show(display.theme);
    // The server knows the limits of the factory and the display of this user on every computer.
    syncSettings().then(({ limits, display: own }) => {
      if (!here) return;
      if (limits) setLimitsRound((n) => n + 1);
      if (own) { applyDisplay(own); show(own.theme); }
    });
    const other = (e: StorageEvent) => { if (e.key === 'nos-theme') show(e.newValue === 'dark' ? 'dark' : 'light'); };
    window.addEventListener('storage', other);
    return () => { here = false; window.removeEventListener('storage', other); };
  }, [pathname]);

  const toggleTheme = () => {
    const t: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(t); showTheme(t);
    saveDisplay({ ...loadDisplay(), theme: t }).catch(() => undefined);
  };

  useEffect(listenToKeys, []);
  useEffect(() => { setNarrow(readStore<number>('nos-sidebar-collapsed', 0) === 1); }, []);
  useEffect(() => { setDrawer(false); }, [pathname]);
  const toggleMenu = () => {
    if (window.matchMedia('(max-width: 760px)').matches) { setDrawer((o) => !o); return; }
    setNarrow((n) => { writeStore('nos-sidebar-collapsed', n ? 0 : 1); return !n; });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching((o) => !o); }
      if (e.key === 'Escape') setDrawer(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let on = true;
    api('/tasks/count').then((r: any) => (typeof r?.open === 'number' ? r.open : api('/tasks/my').then((l: any) => (Array.isArray(l) ? l.length : 0)))).catch(() => 0).then((n: number) => { if (on) setTasks(n); });
    return () => { on = false; };
  }, [pathname]);

  // The last known user first, so the menu does not jump when the server answers.
  useLayoutEffect(() => { setUser(readStore('nfl_user', null)); }, []);
  useEffect(() => {
    api('/auth/me').then((data: any) => {
      if (data?.user) {
        if (data.user.roles?.includes('BUYER')) { window.location.replace('/buyer'); return; } // the server refuses a buyer everything else
        setUser((u) => (u && String(u.roles) === String(data.user.roles) ? { ...data.user, roles: u.roles } : data.user));
        // Pages read the role from storage: keep it equal to the server's.
        try {
          localStorage.setItem('nos-active-persona-id', data.user.id);
          localStorage.setItem('nos-user-role', data.user.roles?.includes('ADMIN') ? 'ADMIN' : data.user.roles?.[0] || '');
        } catch { /* storage is off */ }
        return;
      }
      setUser(readStore('nfl_user', null)); // no server: whoever signed in on this browser
    }).catch(() => {});
    const timer = setInterval(refreshSession, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const section = useMemo(() => sectionOf(pathname), [pathname]), [lastPart] = useAddress(1);
  // Header: company › section, then the page name. The section is left out where it would only repeat the page name.
  const header = useMemo((): { section: { name: string; full?: string; href?: string } | null; page: string } => {
    if (pathname.startsWith('/jobs/')) return { section: { name: 'Job 360', href: '/jobs' }, page: `Job ${lastPart || ''}` };
    const page = pageName ?? pageOf(section, address)?.name ?? title;
    const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
    return { section: section && plain(section.name) !== plain(page) ? { name: section.short || section.name, full: section.name } : null, page };
  }, [pathname, address, section, pageName, title, lastPart]);

  useEffect(() => { rememberPage({ href: address, name: header.page }); }, [address, header.page]);

  return (
    <div className={`shell ${narrow ? 'is-narrow' : ''} ${drawer ? 'is-drawer' : ''}`}>
      <Suspense fallback={null}><View onView={setView} /></Suspense>
      {drawer && <div className="side-back" onClick={() => setDrawer(false)} aria-hidden="true" />}
      <Sidebar path={pathname} section={section} roles={user?.roles} tasks={tasks} narrow={narrow && !drawer} />
      <main className="main">
        <PagePrintHead title={[header.section?.full || header.section?.name, header.page].filter(Boolean).join(': ')} />
        <Topbar section={header.section} page={header.page} path={address} tasks={tasks} theme={theme} user={user} onMenu={toggleMenu} onSearch={() => setSearching(true)} onTheme={toggleTheme} />
        <PageTabs section={section} path={address} />
        <Opening />
        <div key={`${pathname} ${limitsRound}`} className="page">
          <PageNameContext.Provider value={setPageName}>{children}</PageNameContext.Provider>
        </div>
      </main>
      {searching && <CommandPalette onClose={() => setSearching(false)} />}
    </div>
  );
}
