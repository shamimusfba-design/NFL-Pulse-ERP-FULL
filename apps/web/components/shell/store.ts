import type { NavPage } from '../../lib/navigation';

/** What this browser remembers about the menu. */
export function readStore<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
export function writeStore(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage is off */ } }

const PINNED = 'nos-favorites-v1', RECENT = 'nos-recent-v1';
export const pinnedPages = () => readStore<NavPage[]>(PINNED, []);
export const recentPages = () => readStore<NavPage[]>(RECENT, []);
export function togglePinned(page: NavPage) {
  const now = pinnedPages(), next = now.some((p) => p.href === page.href) ? now.filter((p) => p.href !== page.href) : [page, ...now].slice(0, 12);
  writeStore(PINNED, next); return next;
}
export const rememberPage = (page: NavPage) => writeStore(RECENT, [page, ...recentPages().filter((r) => r.href !== page.href && r.name !== page.name)].slice(0, 6));
