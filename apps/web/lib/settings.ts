/** How one user wants the screens, and the limits of the factory. The server keeps both; this browser keeps a copy, so a page opens with the right values at once. */
import { api } from './api';
import { keepParts } from './dashboard-parts';
import { cleanFormats, Formats, setFormats } from './format';
import { setLabels } from './labels';
import { setLimits } from './limits';
import { keepLists } from './list-store';
import { cleanColours, Colours, coloursCss, NO_COLOURS } from './theme';

export type TextSize = 'small' | 'medium' | 'large';
/** The colours are the user's own; '' is the colour of the factory. */
export type Display = Colours & { theme: 'light' | 'dark'; text: TextSize; startPage: string };
export const DEFAULT_DISPLAY: Display = { theme: 'light', text: 'medium', startPage: '', ...NO_COLOURS };
const MINE = 'nos-display', LIMITS = 'nos-limits', WORDS = 'nos-words', THEME = 'nos-theme', FACTORY = 'nos-factory-colours', COLOURS = 'nos-colours';
/** px of the text steps; components/ui/tokens.css has xs to 3xl, the others are set only here */
const STEPS: [string, number][] = [['xs', 12], ['sm', 13], ['md', 14], ['lg', 16], ['xl', 20], ['2xl', 24], ['3xl', 28], ['h1', 18], ['h2', 14], ['kpi', 22], ['body', 12.5], ['small', 11.5], ['meta', 11]], ADD: Record<TextSize, number> = { small: -1, medium: 0, large: 2 };

const read = (key: string) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const write = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage is off */ } };
export function cleanDisplay(v: any): Display {
  return { theme: v?.theme === 'dark' ? 'dark' : 'light', text: ['small', 'medium', 'large'].includes(v?.text) ? v.text : 'medium', startPage: /^\/(?!\/)[\w\-/]*$/.test(v?.startPage || '') ? v.startPage : '', ...cleanColours(v) };
}
/** The colours everyone has who did not choose own ones. */
export const factoryColours = (): Colours => (typeof window === 'undefined' ? NO_COLOURS : cleanColours(read(FACTORY)));
export function keepFactoryColours(c: Colours) { write(FACTORY, cleanColours(c)); showColours(loadDisplay()); }
/** The rules stay in this browser as text, so app/layout.tsx has them before the first picture of a page. */
function showColours(d: Colours) {
  const f = factoryColours(), css = coloursCss({ accent: d.accent || f.accent, menu: d.menu || f.menu }); let el = document.getElementById(COLOURS);
  if (!el) { if (!css) return; el = document.createElement('style'); el.id = COLOURS; document.head.appendChild(el); }
  if (el.textContent !== css) el.textContent = css;
  try { if (css) localStorage.setItem(COLOURS, css); else localStorage.removeItem(COLOURS); } catch { /* storage is off */ }
}
/** The day/night button in the header writes its own key, so that one wins. */
export function loadDisplay(): Display {
  if (typeof window === 'undefined') return DEFAULT_DISPLAY;
  let theme: string | null = null; try { theme = localStorage.getItem(THEME); } catch { /* storage is off */ }
  const d = cleanDisplay(read(MINE)); return theme ? { ...d, theme: theme === 'dark' ? 'dark' : 'light' } : d;
}
export function applyDisplay(d: Display) {
  const root = document.documentElement; root.dataset.theme = d.theme; showColours(d);
  for (const [name, px] of STEPS) root.style.setProperty(`--fs-${name}`, `${px + ADD[d.text]}px`);
}
const keep = (d: Display) => { write(MINE, d); try { localStorage.setItem(THEME, d.theme); } catch { /* storage is off */ } };
/** Returns false when there is no server: then the choice stays in this browser. */
export async function saveDisplay(d: Display) { keep(d); const r = await api('/settings/me', { method: 'PUT', body: JSON.stringify(d) }); return r?.ok === true; }

/** Date and week format and the own names of the factory. */
export type Words = { formats: Formats; labels: Record<string, string> };
const useWords = (v: any) => { const formats = setFormats(v?.formats), labels = setLabels(v?.labels); return formats || labels; };
export function keepWords(v: Words) { write(WORDS, { formats: cleanFormats(v.formats), labels: v.labels }); return useWords(v); }

/** The limits and words this browser saw last. */
export const readStoredLimits = () => { const v = read(LIMITS); if (v) setLimits(v); useWords(read(WORDS)); };
export function keepLimits(own: Record<string, number>) { write(LIMITS, own); return setLimits(own); }
let asked = 0;
/** Asks the server at most once in five minutes. Returns what is new on this page. */
export async function syncSettings(force = false): Promise<{ limits: boolean; display: Display | null }> {
  const none = { limits: false, display: null }; if (!force && Date.now() - asked < 300_000) return none; asked = Date.now();
  const r = await api('/settings').catch(() => null); if (!r?.limits) { asked = 0; return none; }
  const own = keepLimits(r.limits), words = r.words ? keepWords(r.words) : false, parts = r.dashboard ? keepParts(r.dashboard) : false, limits = own || words || parts; if (r.lists) keepLists(r.lists); if (r.colours) keepFactoryColours(r.colours); if (!r.mine) return { limits, display: null };
  const now = loadDisplay(), next = cleanDisplay(r.mine), same = JSON.stringify(now) === JSON.stringify(next); if (!same) keep(next);
  return { limits, display: same ? null : next };
}
