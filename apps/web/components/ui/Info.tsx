'use client';
import { Info as Icon } from 'lucide-react';
import React from 'react';
import './info.css';

/** A small "i" that keeps an explanation off the page: it shows on hover, on the keyboard and on a tap. Pages carry no explaining paragraphs (owner, 27 December 2026). */
export default function Info({ text, side = 'left' }: { text: string; side?: 'left' | 'right' }) {
  return <button type="button" className="nos-info" data-side={side} aria-label={text}><Icon size={15} aria-hidden /><span role="tooltip">{text}</span></button>;
}
