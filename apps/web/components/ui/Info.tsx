'use client';
import { Info as Icon } from 'lucide-react';
import React, { useId, useState } from 'react';
import './info.css';

/** What a figure means, behind a small icon: hover, keyboard or tap. Only where the figure alone would mislead; a page carries no explaining text (docs/UX-STANDARD.md). */
export function Info({ text, side = 'left' }: { text: string; /** where the sentence opens: left for an icon near the right edge of the page */ side?: 'left' | 'right' }) {
  const id = useId(), [open, setOpen] = useState(false);
  return <span className={`nos-info is-${side}`} onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
    <button type="button" aria-label="What this means" aria-describedby={open ? id : undefined} onClick={(e) => { e.stopPropagation(); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}><Icon size={14} aria-hidden /></button>
    {open && <span role="tooltip" id={id}>{text}</span>}
  </span>;
}
