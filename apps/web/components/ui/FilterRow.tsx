'use client';
/**
 * The order of a page: the figures, the one-click buttons, the filters, the list.
 * The page writes its filters once, above its tabs. When a list stands on the page the row goes down to it, right under the
 * one-click buttons; without a list, as on a board, it stays above. `above` keeps it there when a plan stands over the list.
 */
import React, { useLayoutEffect, useRef } from 'react';

type Row = { home: HTMLElement; row: HTMLElement; above: boolean };
const rows = new Set<Row>(), slots = new Set<HTMLElement>();
const inOrder = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);

/** Moves a row and leaves the cursor where the person is typing. */
function put(row: HTMLElement, into: HTMLElement) {
  if (row.parentElement === into) return;
  const at = document.activeElement, typing = at instanceof HTMLElement && row.contains(at) ? at : null;
  const mark = typing instanceof HTMLInputElement && typing.type === 'text' ? [typing.selectionStart, typing.selectionEnd] as const : null;
  into.appendChild(row);
  if (!typing) return;
  typing.focus({ preventScroll: true });
  if (mark) (typing as HTMLInputElement).setSelectionRange(mark[0], mark[1]);
}
/** Each row goes to the first list after it in its own part of the page. A list in a side panel keeps to itself. */
function arrange() {
  const free = [...slots].filter((s) => !s.closest('[role=dialog]')).sort(inOrder);
  for (const { home, row, above } of [...rows].sort((a, b) => inOrder(a.home, b.home))) {
    const at = above ? -1 : free.findIndex((s) => home.parentElement?.contains(s) && inOrder(home, s) < 0);
    put(row, at < 0 ? home : free.splice(at, 1)[0]);
  }
}

export function FilterRow({ className = 'qc-filter', above = false, children }: { className?: string; above?: boolean; children: React.ReactNode }) {
  const home = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = { home: home.current!, row: row.current!, above };
    rows.add(own); arrange();
    return () => { rows.delete(own); put(own.row, own.home); };
  }, [above]);
  return <div ref={home} className="nos-filter-home"><div ref={row} className={className}>{children}</div></div>;
}
/** The place of the filters in a list. */
export function FilterSlot() {
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const own = slot.current!;
    slots.add(own); arrange();
    return () => { slots.delete(own); arrange(); };
  }, []);
  return <div ref={slot} className="nos-filter-home" />;
}
