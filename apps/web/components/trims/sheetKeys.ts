import type React from 'react';
import { focusBox } from '../shell/keyboard';

const BOX = 'input:not(:disabled):not([type=checkbox]),select:not(:disabled)';
const go = (e: React.KeyboardEvent, to: HTMLElement | null | undefined) => { if (!to) return; e.preventDefault(); if (to instanceof HTMLButtonElement) { to.focus(); to.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else focusBox(to); };

/**
 * The arrows between an item and its lots on the Receive & Issue sheet. Enter on an item opens its lots, down goes into
 * the first lot that can be typed in and on through the lots to the next item; up goes back. Everything else is left to
 * the keys of the whole ERP (shell/keyboard.ts).
 */
export function sheetKeys(e: React.KeyboardEvent<HTMLElement>) {
  const el = e.target as HTMLElement, down = e.key === 'ArrowDown', up = e.key === 'ArrowUp', left = e.key === 'ArrowLeft', right = e.key === 'ArrowRight';
  if (!(down || up || left || right) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const lots = el.closest<HTMLElement>('tr.ts-lots'), row = lots ?? el.closest<HTMLElement>('tr');
  if (!row) return;
  /** The first box of an item: its opener, else the quantity to receive. */
  const head = (tr: Element | null) => tr?.querySelector<HTMLElement>(`.ts-unfold,${BOX}`);
  const boxes = (tr: Element | null) => [...(tr?.querySelectorAll<HTMLElement>(`.is-qty:not(:disabled)`) ?? [])];
  if (lots) {
    if (!(down || up) || el instanceof HTMLSelectElement) return;
    const line = el.closest('tr')!, all = [...line.parentElement!.children], cell = el.closest('td')!.cellIndex;
    for (let i = all.indexOf(line) + (down ? 1 : -1); all[i]; i += down ? 1 : -1) {
      const same = (all[i] as HTMLTableRowElement).cells[cell]?.querySelector<HTMLElement>(BOX) ?? boxes(all[i])[0];
      if (same) return go(e, same);
    }
    return go(e, head(down ? lots.nextElementSibling : lots.previousElementSibling));
  }
  const tick = (tr: Element | null | undefined) => tr?.querySelector<HTMLElement>('.ts-tick input');
  if (el.closest('.ts-tick')) {
    if (left) return;
    if (right) return go(e, head(row));
    let to = down ? row.nextElementSibling : row.previousElementSibling;
    while (to && !tick(to)) to = down ? to.nextElementSibling : to.previousElementSibling; // over the open lots
    return go(e, tick(to));
  }
  if (el.matches('.ts-unfold')) {
    if (right) return go(e, row.querySelector<HTMLElement>(BOX));
    if (left) return go(e, tick(row));
    const next = (down ? row.nextElementSibling : row.previousElementSibling) as HTMLElement | null;
    if (!next?.matches('.ts-lots')) return go(e, head(next));
    const typed = boxes(next);
    return go(e, (down ? typed[0] : typed.at(-1)) ?? head(down ? next.nextElementSibling : next.previousElementSibling));
  }
  if (el instanceof HTMLButtonElement) {
    if (down || up) return;
    const all = [...row.querySelectorAll<HTMLElement>(`${BOX},button:not(:disabled)`)];
    return go(e, all[all.indexOf(el) + (right ? 1 : -1)]);
  }
  // Left of the first box stands the opener of the lots.
  if (left && el === row.querySelector(BOX)) go(e, row.querySelector<HTMLElement>('.ts-unfold') ?? tick(row));
}
