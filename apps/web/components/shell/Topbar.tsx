'use client';

import { History, ListTodo, LogOut, Menu, MonitorPlay, Moon, Search, Star, Sun } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { signOut } from '../../lib/api';
import { PagePath } from '../PagePath';
import { PagePrintButton } from '../print/PagePrint';
import ScreensPanel from './ScreensPanel';
import { pinnedPages, togglePinned } from './store';

export default function Topbar({ history, section, page, path, tasks, theme, user, onMenu, onSearch, onTheme }: {
  history: string | null; section: { name: string; href?: string } | null; page: string; path: string; tasks: number; theme: 'light' | 'dark'; user: { name?: string; roles?: string[] } | null;
  onMenu: () => void; onSearch: () => void; onTheme: () => void;
}) {
  const [pinned, setPinned] = useState(false), [screens, setScreens] = useState(false);
  useEffect(() => { setPinned(pinnedPages().some((p) => p.href === path)); }, [path]);
  const name = user?.name || 'Account', role = String(user?.roles?.[0] || '').replace(/_/g, ' ').toLowerCase(), pin = pinned ? 'Unpin this page' : 'Pin this page';
  return (
    <header className="topbar">
      <button type="button" className="top-icon" onClick={onMenu} aria-label="Menu" title="Menu"><Menu size={20} /></button>
      <div className="top-title">
        <PagePath section={section} />
        <h1><span>{page}</span><button type="button" className={`top-pin ${pinned ? 'is-on' : ''}`} aria-pressed={pinned} aria-label={pin} title={pin} onClick={() => setPinned(togglePinned({ href: path, name: page }).some((p) => p.href === path))}><Star size={16} /></button></h1>
      </div>
      <button type="button" className="top-search" onClick={onSearch} aria-label="Search jobs and pages"><Search size={16} aria-hidden /><span>Search job, style or page</span><kbd>Ctrl K</kbd></button>
      <div className="top-actions">
        <Link className="top-icon" href="/my-pending-work" aria-label={`My tasks: ${tasks}`} title="My tasks"><ListTodo size={19} />{tasks > 0 && <em>{tasks > 99 ? '99+' : tasks}</em>}</Link>
        {history && <Link className="top-icon" href={history} aria-label="Change history and imports" title="Change history and imports"><History size={19} /></Link>}
        <button type="button" className="top-icon top-screens" onClick={() => setScreens(true)} aria-label="Screens" title="Screens"><MonitorPlay size={19} /></button>
        <PagePrintButton />
        <button type="button" className="top-icon" onClick={onTheme} aria-label={theme === 'dark' ? 'Day mode' : 'Night mode'} title={theme === 'dark' ? 'Day mode' : 'Night mode'}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button>
        <Link className="top-user" href="/settings" title="My settings"><i aria-hidden>{name[0].toUpperCase()}</i><span><b>{name}</b>{role && <small>{role}</small>}</span></Link>
        {/* Always in sight, so that another user can sign in on the same PC, phone or TV */}
        <button type="button" className="nos-btn nos-btn-secondary top-logout" onClick={signOut}><LogOut size={15} aria-hidden />Logout</button>
      </div>
      {screens && <ScreensPanel admin={!!user?.roles?.includes('ADMIN')} onClose={() => setScreens(false)} />}
    </header>
  );
}
