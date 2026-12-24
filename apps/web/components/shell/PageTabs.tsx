import Link from 'next/link';
import type { NavSection } from '../../lib/navigation';

/** The pages of the open section, one strip under the header. */
export default function PageTabs({ section, path }: { section: NavSection | null; path: string }) {
  if (!section?.pages?.length) return null;
  return (
    <nav className="page-tabs" aria-label={section.name}>
      {section.pages.map((p) => <Link key={p.href} href={p.href} aria-current={p.href === path ? 'page' : undefined}>{p.name}</Link>)}
    </nav>
  );
}
