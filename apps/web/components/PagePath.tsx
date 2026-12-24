'use client';

import { Fragment, createContext, useContext, useEffect } from 'react';
import Link from 'next/link';

export const COMPANY = 'Northern Fashions Ltd.';

/** Company and section, shown small above the page name on every screen and TV. */
export function PagePath({ section }: { section?: { name: string; href?: string } | null }) {
  return (
    <div className="page-path">
      <b>{COMPANY}</b>
      {section && <Fragment><i aria-hidden>›</i>{section.href ? <Link href={section.href}>{section.name}</Link> : <span>{section.name}</span>}</Fragment>}
    </div>
  );
}

export const PageNameContext = createContext<(name: string | null) => void>(() => {});

/** For a screen with its own tabs: the open tab becomes the page name in the header. */
export function usePageName(name: string) {
  const set = useContext(PageNameContext);
  useEffect(() => { set(name); return () => set(null); }, [set, name]);
}
