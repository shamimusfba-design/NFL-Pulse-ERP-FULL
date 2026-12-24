'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from './index';

/**
 * A side panel with typed values does not close by accident: the first Esc, ✕ or click outside asks.
 * Spread `watch` on the panel's form, close through `leave`, and show `ask` in the footer.
 */
export default function useUnsaved(onClose: () => void, canSave = true) {
  const dirty = useRef(false), [asking, setAsking] = useState(false);
  const leave = useCallback(() => { if (canSave && dirty.current) setAsking(true); else onClose(); }, [canSave, onClose]);
  const clean = useCallback(() => { dirty.current = false; setAsking(false); }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) leave(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [leave]);
  // A search inside the panel is not an entry
  const watch = { onInput: (e: React.FormEvent) => { if ((e.target as HTMLInputElement).type !== 'search') dirty.current = true; } };
  const ask = asking ? <><span role="alert" className="fl-unsaved">Not saved yet</span><Button type="button" onClick={() => setAsking(false)}>Keep editing</Button><Button type="button" variant="danger" onClick={onClose}>Close without saving</Button></> : null;
  return { leave, clean, watch, ask };
}
