import type { CSSProperties } from 'react';
const GAP = 4;
/** Where a list opens: under its box, or above it when there is more room, always inside the window. */
export function placeAt(box: Element, least = 220): CSSProperties {
  const r = box.getBoundingClientRect(), width = Math.min(Math.max(r.width, least), window.innerWidth - 16), below = window.innerHeight - r.bottom - GAP - 8, up = below < 240 && r.top > below;
  return { left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), width, maxHeight: Math.min(380, up ? r.top - GAP - 8 : below), ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }) };
}
