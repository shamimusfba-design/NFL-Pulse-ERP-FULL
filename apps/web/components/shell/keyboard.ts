/**
 * Data entry without the mouse, the same on every page (docs/UX-STANDARD.md, "Keyboard").
 * Arrows go to the next box, Enter presses the main button of the entry, once.
 * One listener for the whole ERP: a page that handles a key itself calls preventDefault and is left alone.
 */
import { nextBox, Way } from '../../lib/keys';

const WAY: Record<string, Way> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const BOX = 'summary.fl-input,input:not([type=hidden]):not([type=file]):not([type=radio]),select,textarea,.fl-chips button,.fl-panel .fl-seg button,.fl-hits button,.sr-days button,.sr-steps button';
/** Where the arrows stay inside: a panel, a form, an entry sheet, a card. */
const FORM = '[role=dialog],form', CARD = '.nos-sheet,.nos-card';
/** Outside of these: a small entry, the days of a plan, the boxes in the rows of a list. */
const PART = '[data-enter-area],.sr-days,.nos-dg-scroller tbody';
const FILTERS = '.qc-filter,.fb-filter,.ts-bar,.nos-dg-menu,.flt-pop,[role=listbox]';
const seen = (el: HTMLElement) => el.getClientRects().length > 0 && !el.closest('[aria-hidden=true],details:not([open])>:not(summary)');
const usable = (el: HTMLElement) => !(el as HTMLInputElement).disabled && !(el as HTMLInputElement).readOnly && seen(el);
const typed = (el: Element | null): el is HTMLInputElement => el instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit'].includes(el.type);
/** On a phone a focused box opens the keyboard over the page. */
const finePointer = () => window.matchMedia('(hover:hover) and (pointer:fine)').matches;

export function focusBox(el: HTMLElement) { el.focus(); if (typed(el) && el.type !== 'date') el.select(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
/** Puts the cursor in the first box of an entry when it opens. */
export function focusFirst(area: Element | null | undefined, what = BOX) {
  if (!area || !finePointer() || area.contains(document.activeElement) && document.activeElement !== area) return;
  const el = [...area.querySelectorAll<HTMLElement>(what)].find(usable);
  if (el) { el.focus({ preventScroll: true }); if (typed(el) && el.type !== 'date') el.select(); }
}

/** The button that Enter presses: the marked one (data-enter) nearest to the box, the submit button of a form, or the main button in the foot of a panel. */
function mainButton(el: HTMLElement, print: boolean): HTMLButtonElement | null {
  const area = el.closest('[data-enter-area]'), end = area || el.closest('[role=dialog],form') || el.closest('.page');
  // A small form inside a panel (data-enter-area) keeps its button to itself.
  const mine = (b: HTMLElement) => { const own = b.closest('[data-enter-area]'); return seen(b) && (!own || own.contains(el)); };
  const last = (from: Element, what: string) => [...from.querySelectorAll<HTMLButtonElement>(what)].filter(mine).pop() || null;
  const closed = el.closest('[role=dialog]');
  if (print && end) for (const b of end.querySelectorAll<HTMLButtonElement>('[data-enter=print]')) if (mine(b)) return b;
  for (let at: Element | null = el.parentElement; at; at = at.parentElement) {
    const hit = last(at, '[data-enter=save]') || (el.closest('form') || closed ? last(at, 'button[type=submit]') : null) || (closed ? last(at, 'footer .nos-btn-primary') : null);
    if (hit) return hit; // also a closed one: Enter never goes on to another button
    if (at === end) return null;
  }
  return null;
}

/** An open drop-down list keeps its own arrows and Enter. */
let listOpen: Element | null = null;
const knowsOpen = typeof CSS !== 'undefined' && CSS.supports('selector(:open)');
/** An older browser does not tell whether the list is open; there we remember who opened it. */
const isOpen = (el: HTMLSelectElement) => (knowsOpen ? el.matches(':open') : listOpen === el);
function openList(el: HTMLSelectElement) { try { el.showPicker(); listOpen = el; } catch { /* a browser that cannot: Space opens it */ } }
/** When Enter last did something. */
let pressed = 0;

function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  if (!['Enter', 'Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) pressed = 0; // something was typed since: the next Enter is a new one
  if (e.defaultPrevented || e.isComposing || !(el instanceof HTMLElement)) return;
  if (el instanceof HTMLSelectElement) {
    if (isOpen(el)) { if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') listOpen = null; return; }
    if (e.key === ' ' || e.key === 'F4' || (e.altKey && WAY[e.key])) { listOpen = el; return; }
    // Enter opens the list, it never saves from here. In the open list the browser itself takes the arrows and the Enter that chooses.
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) openList(el); return; }
  }
  if (e.key === 'Enter') return enter(e, el);
  const way = WAY[e.key];
  if (!way || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const line = el.matches(BOX) ? null : el.closest<HTMLElement>('tr[tabindex]');
  if (line) return row(e, line, way);
  if (!el.matches(BOX)) return;
  if (el.closest(FILTERS)) {
    // from the search straight into the list under it
    const first = way === 'down' && typed(el) ? el.closest('.page')?.querySelector<HTMLElement>('.nos-dg-scroller tbody tr[tabindex]') : null;
    if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
    return;
  }
  const area = el.closest(FORM) || el.closest(CARD) || el.closest(PART); if (!area) return;
  const across = way === 'left' || way === 'right';
  if (el instanceof HTMLTextAreaElement || (typed(el) && !['number', 'date', 'time', 'month'].includes(el.type))) {
    const box = el as HTMLInputElement, a = box.selectionStart ?? 0, b = box.selectionEnd ?? 0, all = a === 0 && b === box.value.length;
    // Inside a text the arrows move the cursor; at its end they go on to the next box.
    if (across && !all && !(a === b && (way === 'right' ? b === box.value.length : a === 0))) return;
    if (!across && (el instanceof HTMLTextAreaElement ? box.value !== '' : box.hasAttribute('list'))) return;
  } else if (typed(el) && el.type !== 'number' && across) return; // day, month and year of a date
  const others = [...area.querySelectorAll<HTMLElement>(BOX)].filter((x) => x !== el && usable(x) && !x.closest(FILTERS)), at = nextBox(el.getBoundingClientRect(), others.map((x) => x.getBoundingClientRect()), way);
  e.preventDefault(); // also at the edge: an arrow never changes a quantity or a chosen value
  if (at >= 0) focusBox(others[at]);
}

function enter(e: KeyboardEvent, el: HTMLElement) {
  if (el.matches('tr[tabindex]')) { e.preventDefault(); if (!e.repeat) { pressed = Date.now(); el.click(); } return; }
  if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || (el instanceof HTMLTextAreaElement && e.ctrlKey)) || e.shiftKey || e.altKey) return;
  if ((el as HTMLInputElement).type === 'file' || el.closest(FILTERS)) return;
  const hits = el instanceof HTMLInputElement ? el.closest('.fl-f')?.querySelector('.fl-hits') : null;
  if (hits) { // a search: Enter takes the first line found, never saves
    e.preventDefault(); const panel = el.closest('[role=dialog]'), hit = hits.querySelector<HTMLElement>('button:not(:disabled)');
    if (hit && (el as HTMLInputElement).value.trim() && !e.repeat) { pressed = Date.now(); hit.click(); setTimeout(() => focusFirst(panel, `.body :is(${BOX})`), 60); }
    return;
  }
  if (el.matches('[type=search],.ts-search input') && !el.closest('[data-enter-area]')) { e.preventDefault(); return; } // a search only narrows a list, Enter there must not save or import
  const button = mainButton(el, e.ctrlKey || e.metaKey);
  if (!button) return;
  e.preventDefault();
  // A held or a second Enter never saves, issues or receives twice.
  if (e.repeat || button.disabled || Date.now() - pressed < 1000) return;
  pressed = Date.now(); button.click();
}

/** Rows of a list: up and down go through them, Enter opens one. */
function row(e: KeyboardEvent, el: HTMLElement, way: Way) {
  if (way === 'left' || way === 'right') return;
  let to = (way === 'down' ? el.nextElementSibling : el.previousElementSibling) as HTMLElement | null;
  while (to && !to.matches('tr[tabindex]')) to = (way === 'down' ? to.nextElementSibling : to.previousElementSibling) as HTMLElement | null;
  if (!to) return;
  e.preventDefault(); to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' });
}

export function listenToKeys() {
  const down = (e: MouseEvent) => { const el = (e.target as Element | null)?.closest?.('select') || null; listOpen = el && listOpen !== el ? el : null; };
  const shut = (e: Event) => { if (e.target === listOpen) listOpen = null; };
  document.addEventListener('keydown', onKey); document.addEventListener('mousedown', down); document.addEventListener('change', shut); document.addEventListener('focusout', shut);
  return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', down); document.removeEventListener('change', shut); document.removeEventListener('focusout', shut); };
}
