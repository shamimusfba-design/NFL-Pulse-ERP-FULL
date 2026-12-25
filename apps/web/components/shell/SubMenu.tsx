'use client';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { readStore, writeStore } from './store';

/** Is this second menu folded? Kept on this computer, apart from the main menu, which folds with the button in the header. */
export function useFold(key: string): [boolean, () => void] {
  const [folded, setFolded] = useState(false);
  useEffect(() => { setFolded(readStore<number>(key, 0) === 1); }, [key]);
  return [folded, useCallback(() => setFolded((f) => { writeStore(key, f ? 0 : 1); return !f; }), [key])];
}

/**
 * The second menu on the left, for every page that needs one. The arrow folds it to a narrow strip and opens it again; the choice holds for
 * all these pages. `compact` is the same choice as a drop-down: it stands above the page while the menu is folded, and always on a phone.
 */
export default function SubMenu({ label, menu, compact, children }: { label: string; menu: ReactNode; compact: ReactNode; children: ReactNode }) {
  const [folded, toggle] = useFold('nos-submenu-folded'), text = folded ? `Show ${label.toLowerCase()}` : `Hide ${label.toLowerCase()}`;
  return (
    <div className={`sub${folded ? ' is-folded' : ''}`}>
      <nav className="sub-menu" aria-label={label}>
        <button type="button" className="sub-fold" aria-expanded={!folded} aria-label={text} title={text} onClick={toggle}>{folded ? <ChevronsRight size={18} aria-hidden /> : <ChevronsLeft size={18} aria-hidden />}</button>
        {!folded && menu}
      </nav>
      <div className="sub-page"><div className="sub-compact">{compact}</div>{children}</div>
    </div>
  );
}
