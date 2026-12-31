import { fmtDate } from '../../lib/format';

/** What the page is filtered by, as the person sees it on the screen. */
export function shownFilters(): string {
  const page = document.querySelector('.page'), all = (what: string) => [...(page?.querySelectorAll<HTMLElement>(what) || [])].filter((x) => x.offsetParent);
  return [
    ...all('.flt.is-on .flt-btn').map((b) => b.getAttribute('aria-label') || ''),
    ...all('.nos-filter-home input').map((i) => i as HTMLInputElement).filter((i) => i.value && i.type !== 'checkbox' && i.type !== 'radio').map((i) => `${i.getAttribute('aria-label') || i.placeholder}: ${/^\d{4}-\d\d-\d\d$/.test(i.value) ? fmtDate(i.value) : i.value}`),
    ...all('.nos-quick [aria-pressed=true], .nos-dg-chip').map((b) => b.innerText.replace(/\s+/g, ' ').trim()),
  ].filter((x, i, l) => x && l.indexOf(x) === i).join(' · ');
}
/** The name of the page, as on every print from the screen. */
export const pageTitle = () => document.querySelector('.page-print-head h1')?.textContent || document.title;

/** Width between the margins of the paper the page is printed on, in CSS pixels. A4 landscape when the browser's own print is used. */
let room = 279;
export const setPaperRoom = (mm: number) => { room = mm; };
export const paperRoom = () => (room * 96) / 25.4;
