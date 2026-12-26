/** Front and back picture of a garment. The front is always needed, the back only when it has a print. The styles of one job are the same garment, so a job has one set of pictures; a top and bottom set has them for the top and for the bottom (owner, 26 December 2026). */
import { api } from './api';

export type Pictures = { front?: string; back?: string; backPrint?: boolean; /** top and bottom set: front and back are the top */ set?: boolean; bottom?: string; bottomBack?: string; bottomBackPrint?: boolean; /** the front came out of the buyer's file */ fromFile?: boolean };
export type Side = 'front' | 'back' | 'bottom' | 'bottomBack';
export const sideName = (side: Side, set?: boolean) => (set ? { front: 'Top front', back: 'Top back', bottom: 'Bottom front', bottomBack: 'Bottom back' } : { front: 'Front', back: 'Back', bottom: 'Bottom front', bottomBack: 'Bottom back' })[side];
export const NO_PICTURE = 'This picture cannot be read. Use JPG or PNG';
export const picturesDue = (p: Pictures = {}): Side[] => [...(p.front ? [] : ['front' as const]), ...(p.backPrint && !p.back ? ['back' as const] : []), ...(p.set && !p.bottom ? ['bottom' as const] : []), ...(p.set && p.bottomBackPrint && !p.bottomBack ? ['bottomBack' as const] : [])];
type Has = { pictures?: Pictures };
/** The pictures of a job: those of its first style, or of the first style that has one as long as nothing was chosen. */
export const jobPictures = (styles: Has[]): Pictures => { const own = styles[0]?.pictures; return own && 'front' in own ? own : { ...styles.find((s) => s.pictures?.front)?.pictures, ...own }; };
/** The second style of a set is often its bottom, so its picture is taken for it. */
export function setTicked(p: Pictures, set: boolean, styles: Has[]): Pictures { const bottom = p.bottom || (set ? styles.map((s) => s.pictures?.front).find((x) => x && x !== p.front) : undefined); return { ...p, set, ...(bottom ? { bottom } : {}) }; }
/** The PO of a set counts sets. When top and bottom are two styles of the job, each counts its own pcs. */
export const unitOf = (styles: Has[]): 'sets' | 'pcs' => (styles.length === 1 && jobPictures(styles).set ? 'sets' : 'pcs');
// "Btm" alone is no sign: in the factory's reports it is mostly the hem ("LS TS w btm lace").
const TOP = '(?:tops?|ts|t-?shirts?|tees?|shirts?|hood(?:y|ie)s?|hoddie|jackets?|blazers?|dress|frock|body|frt|vest)', BOTTOM = '(?:shorts|short(?! ?sl| ?sleeve)|pants?|trousers?|leggings?|joggers?|skirts?|pla(?:zz?|z)oo?)';
const SET = new RegExp(`\\b${BOTTOM} set\\b|\\b(?:pyjama|pajama|pj|top)s? set\\b|\\btops? ?(?:&|\\+|and) ?(?:btm|bottoms?)\\b|\\b${TOP}\\b.*(?:&|\\+|\\band\\b).*\\b${BOTTOM}\\b|\\b${BOTTOM} ?\\+`, 'i');
export const isSet = (text?: string) => SET.test(text || '');
/** "Front picture due", or "S1: front picture due" when there are several styles. */
export function dueText(styles: { styleNo: string; pictures?: Pictures }[]): string {
  const list = styles.flatMap((s) => { const due = picturesDue(s.pictures); return due.length ? [`${styles.length > 1 ? `${s.styleNo || 'Style'}: ` : ''}${due.map((d) => sideName(d, s.pictures?.set).toLowerCase()).join(' and ')} picture due`] : []; }), text = list.slice(0, 2).join(' · ') + (list.length > 2 ? ` · ${list.length - 2} more` : '');
  return styles.length > 1 ? text : text.replace(/^./, (c) => c.toUpperCase());
}

/** A picture from a phone is 5 MB. This makes about 80 KB of it, on white, before it is kept or sent. */
export async function shrink(source: Blob | string, max = 800): Promise<string> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => fail(new Error(NO_PICTURE)); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); if (!g || !c.width || !c.height) throw new Error(NO_PICTURE);
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85);
  } finally { if (typeof source !== 'string') URL.revokeObjectURL(url); }
}

async function send(picture?: string) {
  if (!picture?.startsWith('data:')) return picture;
  const raw = atob(picture.split(',')[1]), body = new FormData(); body.append('file', new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: 'image/jpeg' }), 'picture.jpg');
  const { url } = await api('/uploads/item-image', { method: 'POST', body }); if (!url) throw new Error('The picture could not be saved');
  return url as string;
}
/** Sends what is not on the server yet, and gives the addresses. */
export const storePictures = async (p: Pictures): Promise<Pictures> => ({ ...p, front: await send(p.front), back: await send(p.back), ...(p.set ? { bottom: await send(p.bottom), bottomBack: await send(p.bottomBack) } : {}) });
