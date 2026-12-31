/**
 * The whole ERP without the mouse, the same on every page (docs/UX-STANDARD.md, "Keyboard").
 * Arrows go to the next box, button, link or row, whatever stands there; Enter presses the main button of the entry, once.
 * Nothing has to be marked or listed for the arrows: a new form has them by itself.
 * One listener for the whole ERP: a page that handles a key itself calls preventDefault and is left alone.
 */
import { nextBox, partAfter, Way } from '../../lib/keys';

const WAY: Record<string, Way> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const BOX = 'input:not([type=hidden]),select,textarea';
/** Everything the arrows stop at. */
const STOP = `${BOX},button,summary,a[href],[tabindex]:not([tabindex="-1"],svg,svg *),tr[tabindex]`; // a chart (svg) keeps the arrows for its own columns
/** Where an entry starts: its first box, or first choice between buttons. */
const START = 'summary.fl-input,input:not([type=hidden]):not([type=file]):not([type=radio]),select,textarea,.fl-chips button,.fl-panel .fl-seg button,.fl-hits button,.sr-days button,.sr-steps button';
/** An open list or menu keeps the arrows inside. */
const POPUP = '.flt-pop,.nos-dg-menu,[role=listbox]', PANEL = '[role=dialog],dialog';
/** Enter in a filter never saves. */
const FILTERS = `.qc-filter,.fb-filter,.ts-bar,${POPUP}`;
const seen = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[aria-hidden=true],[inert],details:not([open])>:not(summary)');
const usable = (el: HTMLElement) => !(el as HTMLInputElement).disabled && !(el as HTMLInputElement).readOnly && seen(el);
const typed = (el: Element | null): el is HTMLInputElement => el instanceof HTMLInputElement && !['checkbox', 'radio', 'file', 'button', 'submit', 'range', 'color'].includes(el.type);
const inParts = (el: Element): boolean => el instanceof HTMLInputElement && ['date', 'time', 'month', 'week', 'datetime-local'].includes(el.type);
/** A file or tick box that is drawn as its label stands where the label stands. */
const placeOf = (el: HTMLElement) => { const r = el.getBoundingClientRect(), own = r.width < 4 || getComputedStyle(el).opacity === '0' ? el.closest('label') : null; return own ? own.getBoundingClientRect() : r; };
/** On a phone a focused box opens the keyboard over the page. */
const finePointer = () => window.matchMedia('(hover:hover) and (pointer:fine)').matches;

export function focusBox(el: HTMLElement) {
  document.documentElement.dataset.keys = ''; // from now on the place of the keyboard is always drawn (ui/tokens.css)
  el.focus({ preventScroll: true }); if (typed(el) && !inParts(el)) el.select(); el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
/** Puts the cursor in the first box of an entry when it opens. */
export function focusFirst(area: Element | null | undefined, what = START) {
  if (!area || !finePointer() || area.contains(document.activeElement) && document.activeElement !== area) return;
  const el = [...area.querySelectorAll<HTMLElement>(what)].find(usable);
  if (el) { el.focus({ preventScroll: true }); if (typed(el) && !inParts(el)) el.select(); }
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
/** A text box with suggestions (datalist): they are open after typing, and then the arrows and Enter are theirs. */
let offers: HTMLInputElement | null = null, walked = false;
const matches = (el: HTMLInputElement) => { const v = el.value.trim().toLowerCase(); return !!v && [...(el.list?.options || [])].some((o) => o.value !== el.value && `${o.value} ${o.label}`.toLowerCase().includes(v)); };
/** A date being typed: the arrows go through its day, month and year. Before that they go on to the next box, as in a text that is marked whole. */
let date: { el: Element; at: number; digits: string } | null = null;
/** Where the keyboard was last. A button that goes away when it is pressed does not lose the place. */
let last: { el: HTMLElement; at: DOMRect } | null = null;
/** When Enter last did something. */
let pressed = 0;

/** The panel on top, when one is open. */
const panelOnTop = () => [...document.querySelectorAll<HTMLElement>('[role=dialog][aria-modal=true],dialog[open]')].filter(seen).pop() || null;
/** Rolled out of sight in a list of its own, seen from a box outside that list. */
function rolledAway(x: HTMLElement, from: HTMLElement | null) {
  const r = x.getBoundingClientRect();
  for (let p = x.parentElement; p && p !== document.body && !(from && p.contains(from)); p = p.parentElement) {
    const o = getComputedStyle(p); if (o.overflowX === 'visible' && o.overflowY === 'visible') continue;
    const b = p.getBoundingClientRect(); if (r.bottom <= b.top + 1 || r.top >= b.bottom - 1 || r.right <= b.left + 1 || r.left >= b.right - 1) return true;
  }
  return false;
}
function nextIn(area: Element, from: DOMRect, el: HTMLElement | null, way: Way): HTMLElement | null {
  const popup = el?.closest(POPUP), rows = el?.closest('tbody'), panel = el?.closest(PANEL);
  const all = [...area.querySelectorAll<HTMLElement>(STOP)].filter((x) => x !== el && !(el && (x.contains(el) || el.contains(x))) && !(rows && x.matches('tr') && rows.contains(x)) && (popup || !x.closest(POPUP)) && (panel || area.matches(PANEL) || !x.closest(PANEL)) && usable(x));
  const at = all.map((x) => (x instanceof HTMLInputElement ? placeOf(x) : x.getBoundingClientRect()));
  for (;;) {
    const i = nextBox(from, at, way); if (i < 0) return null;
    if (!rolledAway(all[i], el)) return all[i];
    all.splice(i, 1); at.splice(i, 1);
  }
}
/** The next stop of the keyboard: in the open menu, the panel or the page; at the edge of a page on into the menus around it. */
function nextStop(el: HTMLElement, way: Way): HTMLElement | null {
  const from = placeOf(el), closed = el.closest(POPUP) || el.closest(PANEL), page = el.closest('.page'), hit = nextIn(closed || page || document.body, from, el, way);
  // Straight below or above it is the next one. Sideways of that, what stands in the same part of the page comes before another pane.
  if (hit && (way === 'up' || way === 'down')) {
    const h = placeOf(hit); if (Math.min(h.right, from.right) - Math.max(h.left, from.left) <= 4) for (let p = el.parentElement; p && p !== page && p !== closed && p !== document.body; p = p.parentElement) { const own = nextIn(p, from, el, way); if (own) return own; }
  }
  if (hit || closed) return hit;
  const row = way === 'left' ? el.closest<HTMLElement>('tr[tabindex]') : null; if (row && row !== el) return row;
  return page && (way === 'up' || (way === 'left' && !el.matches(BOX))) ? nextIn(document.body, from, el, way) : null;
}

function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement;
  if (!['Enter', 'Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) pressed = 0; // something was typed since: the next Enter is a new one
  if (e.defaultPrevented || e.isComposing || !(el instanceof HTMLElement) || el.isContentEditable) return;
  const way = WAY[e.key], plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
  if (inParts(el) && /^\d$/.test(e.key)) { const was = date?.el === el ? date : { at: 0, digits: '' }; date = { el, ...partAfter((el as HTMLInputElement).type, was.at, was.digits + e.key) }; }
  const tv = document.querySelector('.tv-stage.is-full');
  if (e.key === 'Enter' && e.repeat && el instanceof HTMLButtonElement) { e.preventDefault(); return; } // the Enter that opened a panel is still held
  const top = panelOnTop(), behind = !!top && !top.contains(el) && !el.closest(`${POPUP},${PANEL}`); // the row behind the open panel
  if (behind && e.key === 'Enter') { e.preventDefault(); return; }
  if (behind || el === document.body || el === document.documentElement || el.matches(PANEL)) { if (way && plain && !tv) fromNowhere(e, way); return; }
  if (el instanceof HTMLSelectElement) {
    if (isOpen(el)) { if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') listOpen = null; return; }
    if (e.key === ' ' || e.key === 'F4' || (e.altKey && WAY[e.key])) { listOpen = el; return; }
    // Enter opens the list, it never saves from here. In the open list the browser itself takes the arrows and the Enter that chooses.
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); if (!e.repeat) openList(el); return; }
  }
  if (el instanceof HTMLInputElement && el.list && usable(el)) {
    if (e.key === 'Escape' || e.key === 'Tab') offers = null;
    if (offers === el && plain && (way === 'up' || way === 'down')) { walked = true; return; }
    if (offers === el && plain && walked && e.key === 'Enter') { offers = null; return; }
    if (e.key === 'F4' || (e.altKey && e.key === 'ArrowDown') || (plain && e.key === 'Enter' && !el.value && el.list.options.length && !el.closest('td'))) {
      e.preventDefault(); try { el.showPicker(); offers = el; walked = true; } catch { /* a browser that cannot */ }
      return;
    }
  }
  if (e.key === 'Enter') return enter(e, el);
  if (!way || !plain || tv) return;
  if (el.matches('tr[tabindex]') && row(e, el, way)) return;
  if (!el.matches(STOP)) return;
  if (el instanceof HTMLTextAreaElement || (typed(el) && !inParts(el) && el.type !== 'number')) {
    const box = el as HTMLInputElement, across = way === 'left' || way === 'right', a = box.selectionStart ?? 0, b = box.selectionEnd ?? box.value.length /* an email box does not tell */, all = a === 0 && b === box.value.length;
    // Inside a text the arrows move the cursor; at its end they go on to the next box. A text of several lines keeps up and down until the cursor stands at its edge.
    if ((across || el instanceof HTMLTextAreaElement) && !all && !(a === b && (way === 'right' || way === 'down' ? b === box.value.length : a === 0))) return;
    // From the search straight into the list under it
    const first = way === 'down' && el.closest(FILTERS) ? el.closest('.page')?.querySelector<HTMLElement>('.nos-dg-scroller tbody tr[tabindex]') : null;
    if (first && seen(first)) { e.preventDefault(); return focusBox(first); }
  } else if (inParts(el) && date?.el === el && (way === 'left' || way === 'right')) { // day, month and year
    const to = date.at + (way === 'right' ? 1 : -1);
    if (to >= 0 && to < partAfter((el as HTMLInputElement).type, 0, '').parts) { date = { el, at: to, digits: '' }; return; }
  }
  const to = nextStop(el, way);
  if (!el.matches(BOX)) {
    // Reading a page: while the next stop is far below, the arrow rolls the page as always.
    if (!to) return;
    const r = to.getBoundingClientRect(); if (!el.closest(`${PANEL},${POPUP}`) && (r.top > innerHeight + 80 || r.bottom < -80)) return;
  }
  e.preventDefault(); // also at the edge: an arrow never changes a quantity or a chosen value
  if (to) focusBox(to);
}

/** An arrow while nothing is chosen: into the open panel, back to where the keyboard was, or into the first box on the screen. */
function fromNowhere(e: KeyboardEvent, way: Way) {
  const panel = panelOnTop(), area = panel || document.querySelector('.page') || document.body, lost = last && (!last.el.isConnected || !usable(last.el)) ? last.at : null;
  if (!panel && last && !lost && last.el.closest('.page') && last.at.top < innerHeight && last.at.bottom > 0) { e.preventDefault(); return focusBox(last.el); }
  let to = lost && ((['down', 'right', 'up', 'left'] as Way[]).sort((a, b) => Number(b === way) - Number(a === way)).map((w) => nextIn(area, lost, null, w)).find(Boolean) || null);
  if (!to && (panel || way === 'down' || way === 'right')) {
    const on = (x: HTMLElement) => usable(x) && !x.closest(POPUP) && (panel || x.getBoundingClientRect().top < innerHeight && x.getBoundingClientRect().bottom > 0), find = (what: string) => [...area.querySelectorAll<HTMLElement>(what)].find(on);
    to = find(panel ? START : `${START},tr[tabindex]`) || (panel ? find('input[type=file]') || find('footer .nos-btn-primary') || find(STOP) : null) || null;
  }
  if (to) { e.preventDefault(); last = null; focusBox(to); }
}

/** The next box of the entry, or its main button: for Enter where nothing is to be saved yet. */
function goOn(el: HTMLElement): HTMLElement | null {
  const area = el.closest(PANEL) || el.closest('form') || el.closest('.page') || document.body, all = [...area.querySelectorAll<HTMLElement>(`${BOX},button.nos-btn-primary`)].filter((x) => x === el || (usable(x) && !x.closest(FILTERS)));
  return all[all.indexOf(el) + 1] || null;
}

function enter(e: KeyboardEvent, el: HTMLElement) {
  const strong = e.ctrlKey || e.metaKey;
  if (!strong && el.matches('tr[tabindex],[role=button][tabindex],[role=tab][tabindex],[data-pick]') && !el.matches('button,a,summary')) { e.preventDefault(); if (!e.repeat) { pressed = Date.now(); el.click(); } return; }
  if (e.shiftKey || e.altKey || !(strong || el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return settle(el);
  if ((!strong && (el as HTMLInputElement).type === 'file') || el.closest(FILTERS)) return; // Enter opens the file box, Ctrl and Enter saves with the chosen file
  const hits = el instanceof HTMLInputElement ? el.closest('.fl-f')?.querySelector('.fl-hits') : null;
  if (hits) { // a search: Enter takes the first line found, never saves
    e.preventDefault(); const panel = el.closest('[role=dialog]'), hit = hits.querySelector<HTMLElement>('button:not(:disabled)');
    if (hit && (el as HTMLInputElement).value.trim() && !e.repeat) { pressed = Date.now(); hit.click(); setTimeout(() => focusFirst(panel, `.body :is(${START})`), 60); }
    return;
  }
  if (el.matches('[type=search],.ts-search input') && !el.closest('[data-enter-area]')) { e.preventDefault(); return; } // a search only narrows a list, Enter there must not save or import
  const button = mainButton(el, strong);
  if (!button) { // nothing to save here: a tick box is ticked, any other box goes on to the next one
    if (strong || e.repeat) return;
    if (el.matches('[type=checkbox],[type=radio]')) { e.preventDefault(); el.click(); return; }
    const to = el.closest(`${PANEL},form,table,.nos-card,.nos-sheet,[data-enter-area]`) && goOn(el); if (to) { e.preventDefault(); focusBox(to); }
    return;
  }
  e.preventDefault();
  // A held or a second Enter never saves, issues or receives twice.
  if (e.repeat || button.disabled || Date.now() - pressed < 1000) return;
  pressed = Date.now(); button.click(); settle(button);
}
/** After a button such as Next or Enter by hand: when it went away with its page, the cursor goes to the first box of what stands there now. A line taken out of a sheet, or a filter cleared, keeps the place (fromNowhere). */
function settle(el: HTMLElement) {
  const part = !!el.closest(`table,li,.flt,[data-enter-area],${FILTERS}`);
  setTimeout(() => {
    if (document.activeElement !== document.body) return;
    const panel = panelOnTop(); if (panel) return focusFirst(panel);
    if (!part && !el.isConnected) focusFirst([...document.querySelectorAll<HTMLElement>('.page form,.page .nos-card,.page .nos-sheet')].find((x) => seen(x) && x.querySelector(BOX)) || document.querySelector('.page'));
  }, 120);
}

/** Rows of a list: up and down go through them, right goes to what can be pressed in the row, Enter opens it. */
function row(e: KeyboardEvent, el: HTMLElement, way: Way): boolean {
  if (way === 'left') return true;
  let to: HTMLElement | null;
  if (way === 'right') to = [...el.querySelectorAll<HTMLElement>(STOP)].find((x) => usable(x) && x.getBoundingClientRect().right <= innerWidth) || null;
  else {
    to = (way === 'down' ? el.nextElementSibling : el.previousElementSibling) as HTMLElement | null;
    while (to && !to.matches('tr[tabindex]')) to = (way === 'down' ? to.nextElementSibling : to.previousElementSibling) as HTMLElement | null;
    if (!to) return false; // the first or last row: out of the list
  }
  if (to) { e.preventDefault(); focusBox(to); }
  return true;
}

/** Every panel that opens gets the cursor, also when its boxes come later; closed, the cursor goes back to where it was. */
let open: { panel: HTMLElement; until: number } | null = null, looking = false;
const openers = new WeakMap<Element, HTMLElement>();
function lookForPanel() {
  looking = false;
  if (!open && !document.querySelector(PANEL)) return;
  const panel = panelOnTop(), at = document.activeElement as HTMLElement | null, nowhere = !at || at === document.body;
  if (open && !open.panel.isConnected) { const before = openers.get(open.panel); open = null; if (nowhere && !panel && before?.isConnected) before.focus({ preventScroll: true }); }
  if (!panel || !finePointer()) return;
  if (open?.panel !== panel) { open = { panel, until: Date.now() + 5000 }; if (!openers.has(panel) && last && !panel.contains(last.el)) openers.set(panel, last.el); }
  if (Date.now() > open.until || (at && at !== panel && panel.contains(at))) { open.until = 0; return; }
  const first = [...panel.querySelectorAll<HTMLElement>(START)].find(usable);
  if (first) { open.until = 0; focusFirst(panel); } else if (at !== panel) { if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1; panel.focus({ preventScroll: true }); }
}

export function listenToKeys() {
  const panels = new MutationObserver(() => { if (!looking) { looking = true; setTimeout(lookForPanel, 60); } }); panels.observe(document.body, { childList: true, subtree: true });
  const down = (e: MouseEvent) => { const el = (e.target as Element | null)?.closest?.('select') || null; listOpen = el && listOpen !== el ? el : null; delete document.documentElement.dataset.keys; const box = e.target as Element; if (box instanceof Element && inParts(box)) date = { el: box, at: 0, digits: '' }; };
  const shut = (e: Event) => { if (e.target === listOpen) listOpen = null; if (e.type === 'focusout') { offers = null; if (date?.el === e.target && document.hasFocus()) date = null; } };
  const input = (e: Event) => { const el = e.target; if (el instanceof HTMLInputElement && el.list) { offers = (e as InputEvent).inputType !== 'insertReplacementText' && e instanceof InputEvent && matches(el) ? el : null; walked = false; } };
  const here = (e: Event) => { const el = e.target; if (e.type === 'keydown' && open) open.until = 0; if (el instanceof HTMLElement && el !== document.body && !el.matches(PANEL)) { const panel = el.closest(PANEL); if (panel && last && !openers.has(panel) && !panel.contains(last.el)) openers.set(panel, last.el); last = { el, at: el.getBoundingClientRect() }; } };
  const on: [string, (e: any) => void][] = [['keydown', here], ['keydown', onKey], ['mousedown', down], ['change', shut], ['focusout', shut], ['focusin', here], ['input', input]];
  for (const [name, f] of on) document.addEventListener(name, f);
  return () => { panels.disconnect(); for (const [name, f] of on) document.removeEventListener(name, f); };
}
