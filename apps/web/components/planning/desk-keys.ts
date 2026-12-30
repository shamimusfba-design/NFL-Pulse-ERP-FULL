import type React from 'react';
import { nextBox, type Way } from '../../lib/keys';
import { focusBox } from '../shell/keyboard';

const WAY: Record<string, Way> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const STOP = 'button,input:not([type=hidden]):not([type=file]),select,textarea,a[href],tr[tabindex]';
/** The arrows of the approval desk go through its buttons too: the requests, the steps, the tabs, the lines, Back and Next. Ctrl and Enter presses Next or Release from anywhere. */
export function deskKeys(e: React.KeyboardEvent<HTMLElement>) {
  const el = e.target as HTMLElement, desk = e.currentTarget;
  if (e.defaultPrevented) return;
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.repeat) { const main = desk.querySelector<HTMLButtonElement>('[data-enter=save]'); if (main) { e.preventDefault(); if (!main.disabled) main.click(); } return; }
  const way = WAY[e.key]; if (!way || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (el instanceof HTMLSelectElement && CSS.supports('selector(:open)') && el.matches(':open')) return;
  const across = way === 'left' || way === 'right';
  // Inside a text the arrows move the cursor; at its end they go on.
  if (across && el instanceof HTMLInputElement && ['text', 'search'].includes(el.type) && !el.dataset.cell) { const a = el.selectionStart ?? 0, b = el.selectionEnd ?? 0; if (!(a === 0 && b === el.value.length) && !(a === b && (way === 'right' ? b === el.value.length : a === 0))) return; }
  const list = el.closest('aside'), all = [...desk.querySelectorAll<HTMLElement>(STOP)].filter((x) => x !== el && !(x as HTMLButtonElement).disabled && x.getClientRects().length > 0 && (across || x.closest('aside') === list));
  const at = nextBox(el.getBoundingClientRect(), all.map((x) => x.getBoundingClientRect()), way), to = at >= 0 ? (way === 'down' && all[at].closest('.ap-foot') && !el.closest('.ap-foot') && all.find((x) => x.dataset.enter === 'save')) || all[at] : way === 'right' && list ? all.find((x) => !x.closest('aside')) : undefined;
  if (to) { e.preventDefault(); focusBox(to); } // else the keys of the whole ERP go on from here (shell/keyboard.ts)
}
