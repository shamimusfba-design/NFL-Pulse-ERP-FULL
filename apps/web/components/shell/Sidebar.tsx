'use client';

import { ChevronDown } from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { menuFor, NavSection } from '../../lib/navigation';
import { COMPANY } from '../PagePath';
import { SECTION_ICON } from './icons';
import { readStore, writeStore } from './store';

const CLOSED = 'nos-menu-closed';
/** Every page draws its own menu, so the place of its scroll is kept here. */
let scrolled = 0;

/** On a slow line: the entry that was clicked shows at once that its page is coming. */
function Going() { return useLinkStatus().pending ? <i className="side-going" aria-hidden /> : null; }

export default function Sidebar({ path, section, roles, tasks, narrow }: { path: string; section: NavSection | null; roles?: string[]; tasks: number; narrow: boolean }) {
  const groups = useMemo(() => menuFor(roles), [roles]);
  /** null: the user has not opened or closed a group yet. Then the overview, the own department and the group of the open page are unfolded, and the menu fits a laptop. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const closed = useMemo(() => chosen ?? groups.map((g) => g.id).filter((id) => id !== 'overview' && id !== 'mine'), [chosen, groups]);
  const list = useRef<HTMLElement>(null);
  const own = groups.find((g) => section && g.sections.includes(section))?.id;
  useEffect(() => { setChosen(readStore<string[] | null>(CLOSED, null)); }, []);
  useLayoutEffect(() => {
    const el = list.current; if (!el) return;
    el.scrollTop = scrolled;
    const here = el.querySelector<HTMLElement>('[aria-current]'); if (!here) return;
    const top = here.offsetTop - el.offsetTop;
    if (top < el.scrollTop || top + here.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight / 2;
  }, [path, closed]);
  const toggle = (id: string) => { const next = closed.includes(id) ? closed.filter((x) => x !== id) : [...closed, id]; writeStore(CLOSED, next); setChosen(next); };

  return (
    <aside className="sidebar">
      <Link className="side-brand" href="/" title={COMPANY}><i aria-hidden /><span><b>{COMPANY}</b><small>NFL Pulse ERP</small></span></Link>
      <nav ref={list} aria-label="Main menu" onScroll={(e) => { scrolled = e.currentTarget.scrollTop; }}>
        {groups.map((g) => {
          const open = narrow || g.id === own || !closed.includes(g.id);
          return (
            <section key={g.id}>
              <button type="button" className="side-group" aria-expanded={open} disabled={g.id === own} onClick={() => toggle(g.id)}>{g.name}<ChevronDown size={14} aria-hidden /></button>
              {open && g.sections.map((s) => {
                const Icon = SECTION_ICON[s.id], count = s.id === 'tasks' ? tasks : 0;
                return (
                  <Link key={s.id} className="side-link" href={s.href} title={s.name} aria-current={s === section ? 'page' : undefined}>
                    {Icon && <Icon size={17} strokeWidth={1.8} aria-hidden />}<span>{s.short || s.name}</span>{count > 0 && <em>{count > 99 ? '99+' : count}</em>}<Going />
                  </Link>
                );
              })}
            </section>
          );
        })}
      </nav>
    </aside>
  );
}
