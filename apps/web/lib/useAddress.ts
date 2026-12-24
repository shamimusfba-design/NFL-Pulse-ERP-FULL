'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const read = (n: number) => window.location.pathname.split('/').filter(Boolean).slice(-n).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });

/**
 * The last `n` parts of the address, empty until the page runs in the browser.
 * A page of one job has one prepared file for every job on a site that only serves files (see `rewrites` in firebase.json),
 * so the address, not the file, says which job it is.
 */
export default function useAddress(n: number): string[] {
  const path = usePathname(), [parts, setParts] = useState<string[]>([]);
  useEffect(() => { setParts(read(n)); }, [n, path]);
  return parts;
}
