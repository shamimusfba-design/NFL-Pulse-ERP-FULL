/** Front and back picture of a garment. The front is always needed, the back only when it has a print. */
import { api } from './api';

export type Pictures = { front?: string; back?: string; backPrint?: boolean; /** the front came out of the buyer's file */ fromFile?: boolean };
export type Side = 'front' | 'back';
export const NO_PICTURE = 'This picture cannot be read. Use JPG or PNG';
export const picturesDue = (p: Pictures = {}): Side[] => [...(p.front ? [] : ['front' as const]), ...(p.backPrint && !p.back ? ['back' as const] : [])];
/** "Front picture due", or "S1: front picture due" when there are several styles. */
export function dueText(styles: { styleNo: string; pictures?: Pictures }[]): string {
  const list = styles.flatMap((s) => { const due = picturesDue(s.pictures); return due.length ? [`${styles.length > 1 ? `${s.styleNo || 'Style'}: ` : ''}${due.join(' and ')} picture due`] : []; }), text = list.slice(0, 2).join(' · ') + (list.length > 2 ? ` · ${list.length - 2} more` : '');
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
export const storePictures = async (p: Pictures): Promise<Pictures> => ({ ...p, front: await send(p.front), back: await send(p.back) });
