/** The factory's own words for column headings, status words, figures and fields. The Settings page changes them; a word without an own name stays as it is. */
export const LABEL: Record<string, string> = {};
/** Returns true when something changed, so that the page is drawn again. */
export function setLabels(own: unknown) {
  const next = Object.fromEntries(Object.entries((own && typeof own === 'object' ? own : {}) as Record<string, unknown>).filter((x): x is [string, string] => typeof x[1] === 'string' && !!x[1].trim()));
  const changed = JSON.stringify(Object.entries(next).sort()) !== JSON.stringify(Object.entries(LABEL).sort());
  for (const k of Object.keys(LABEL)) delete LABEL[k];
  Object.assign(LABEL, next); return changed;
}
export const label = (text: string) => (Object.hasOwn(LABEL, text) ? LABEL[text] : text);
