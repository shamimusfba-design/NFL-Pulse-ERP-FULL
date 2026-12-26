'use client';
import Link from 'next/link';
import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NavSection, pageOf } from '../../lib/navigation';

const PLACE = 'page-actions';

/** The pages of the open section, one strip under the header. The buttons of the page (PageActions) stand at its right end. */
export default function PageTabs({ section, path }: { section: NavSection | null; path: string }) {
  const strip = useRef<HTMLElement>(null), here = pageOf(section, path)?.href;
  // The open page is always in sight, also where the strip is wider than a phone.
  useEffect(() => { const el = strip.current, on = el?.querySelector<HTMLElement>('[aria-current]'); if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }, [here]);
  if (!section?.pages?.length) return null;
  return (
    <div className="page-tabs">
      <nav ref={strip} aria-label={section.name}>{section.pages.map((p) => <Link key={p.href} href={p.href} aria-current={p.href === here ? 'page' : undefined}>{p.name}</Link>)}</nav>
      <div id={PLACE} />
    </div>
  );
}

/** The buttons of a page, beside its tabs, so that they take no row of their own above the table. */
export function PageActions({ children }: { children: ReactNode }) {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setPlace(document.getElementById(PLACE)); }, []);
  return place && createPortal(children, place);
}
