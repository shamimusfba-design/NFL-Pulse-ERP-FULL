'use client';
import Link from 'next/link';
import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { NavSection, pageOf } from '../../lib/navigation';
import { useFresh } from '../ui/useFresh';

const PLACE = 'page-actions';

/** The pages of the open section, one strip under the header. The buttons of the page (PageActions) stand at its right end. */
export default function PageTabs({ section, path }: { section: NavSection | null; path: string }) {
  const strip = useRef<HTMLElement>(null), here = pageOf(section, path)?.href;
  // The open page is always in sight, also where the strip is wider than a phone.
  useEffect(() => { const el = strip.current, on = el?.querySelector<HTMLElement>('[aria-current]'); if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }, [here]);
  if (!section?.pages?.length) return null;
  return (
    <div className="page-tabs">
      <nav ref={strip} aria-label={section.name}>{section.pages.map((p) => <Link key={p.href} href={p.href} aria-current={p.href === here ? 'page' : undefined}>{p.name}{p.count && <Waiting from={p.count} />}</Link>)}</nav>
      <div id={PLACE} />
    </div>
  );
}

/** How much waits on a page. Who may not see it, sees no figure. */
function Waiting({ from }: { from: string }) {
  const [n, setN] = useState(0), load = useCallback(() => { api(from).then((d) => setN(Object.values(d || {}).reduce((a: number, v) => a + (Number(v) || 0), 0))).catch(() => setN(0)); }, [from]);
  useEffect(load, [load]); useFresh(load);
  return n > 0 ? <em>{n}</em> : null;
}

/** The buttons of a page, beside its tabs, so that they take no row of their own above the table. */
export function PageActions({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setPlace(document.getElementById(PLACE)); }, []);
  return place && createPortal(children, place);
}
