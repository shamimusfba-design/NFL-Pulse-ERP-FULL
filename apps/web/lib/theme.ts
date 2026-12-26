/**
 * Own colours of a user or of the factory: the colour of buttons and links, and the ground of the side menu.
 * The colours that mean something (blue required, amber, green done, red late), the TV boards and the white prints are not touched.
 * apps/web/lib/theme.ts and apps/api/src/settings/theme.ts are the same file; a test fails when they differ.
 */
export type Colours = { accent: string; menu: string };
/** '' is the colour of the design system */
export const NO_COLOURS: Colours = { accent: '', menu: '' };
export const ACCENTS: [hex: string, name: string][] = [['#2563eb', 'Blue'], ['#4f46e5', 'Indigo'], ['#7c3aed', 'Violet'], ['#a21caf', 'Magenta'], ['#0e7490', 'Cyan'], ['#0f766e', 'Teal'], ['#92400e', 'Brown'], ['#475569', 'Grey']];
export const MENUS: [hex: string, name: string][] = [['#12213d', 'Navy'], ['#17191d', 'Black'], ['#26323f', 'Steel'], ['#0d2f33', 'Teal'], ['#12301f', 'Green'], ['#2b1a3d', 'Plum'], ['#3d1522', 'Wine'], ['#33231a', 'Brown']];
const HEX = /^#[0-9a-f]{6}$/;
export const cleanColour = (v: unknown) => { const t = String(v ?? '').toLowerCase(); return HEX.test(t) ? t : ''; };
export const cleanColours = (v: any): Colours => ({ accent: cleanColour(v?.accent), menu: cleanColour(v?.menu) });

type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb, hexOf = (c: Rgb) => `#${c.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: Rgb, b: Rgb, part: number) => a.map((x, i) => x + (b[i] - x) * part) as Rgb;
const light = (c: Rgb) => { const [r, g, b] = c.map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const [x, y] = [light(rgb(a)), light(rgb(b))]; return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [0, 0, 0];
/** Moves a colour towards white or black until it can be read on its ground. */
function readable(hex: string, ground: string, least: number, to: Rgb) { let out = hex; for (let p = 0; contrast(out, ground) < least && p < 1; ) { p += 0.02; out = hexOf(mix(rgb(hex), to, p)); } return out; }
const NIGHT_CARD = '#1b1e23', ON_NIGHT = '#0c1526', MENU_INK = '#93a3c0';

/** The rules that come after tokens.css, for day and night. Any colour is made dark or light enough to read. */
export function coloursCss({ accent, menu }: Colours): string {
  const day: string[] = [], night: string[] = [];
  const press = (list: string[], c: string, over: string, on: string, tint: number) => list.push(`--nos-accent:${c}`, `--nos-accent-2:${over}`, `--nos-on-accent:${on}`, `--nos-tint:rgba(${rgb(c).join(',')},${tint})`, `--nos-focus:${c}`);
  if (accent) {
    const d = readable(accent, '#f3f5f7', 4.5, BLACK), n = readable(accent, NIGHT_CARD, 6.5, WHITE);
    press(day, d, hexOf(mix(rgb(d), BLACK, 0.16)), '#ffffff', 0.08); press(night, n, hexOf(mix(rgb(n), WHITE, 0.25)), ON_NIGHT, 0.13);
  }
  if (menu) { const m = readable(menu, MENU_INK, 4.6, BLACK); day.push(`--side-bg:${m}`); night.push(`--side-bg:${hexOf(mix(rgb(m), BLACK, 0.4))}`); }
  return day.length ? `html:root{${day.join(';')}}html:root[data-theme="dark"]{${night.join(';')}}` : '';
}
