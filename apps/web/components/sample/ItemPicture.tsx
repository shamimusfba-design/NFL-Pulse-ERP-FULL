'use client';
import React, { useRef } from 'react';
import type { GridColumn } from '../ui';
import './room.css';

/** A plain drawing of the kind of garment, until the merchandiser has uploaded the picture of the style. */
const SHAPES: [RegExp, string][] = [
  [/dress|frock|gown/i, 'M17 6l4 3h6l4-3 5 5-4 5-1 4 6 21H11l6-21-1-4-4-5z'], [/skirt/i, 'M16 9h16v4l6 27H10l6-27z M16 13h16'], [/short/i, 'M13 10h22l3 22H26l-2-12-2 12H10z M13 14h22'], [/pant|legging|jogger|trouser|bottom|tight/i, 'M15 6h18l3 36h-8l-4-25-4 25h-8z M15 10h18'],
  [/hood/i, 'M17 12c0-9 14-9 14 0l8 4 3 22h-6l-2-14v18H14V24l-2 14H6l3-22z M17 12c3 5 11 5 14 0'], [/sweat|jumper|pullover|cardigan|jacket/i, 'M17 7c4 3 10 3 14 0l8 5 3 26h-6l-2-16v20H14V22l-2 16H6l3-26z'], [/polo/i, 'M17 7l7 5 7-5 10 7-5 8-3-2v21H15V20l-3 2-5-8z M24 12v8'], [/tank|top|vest|singlet|camisole/i, 'M16 6h4c0 8 8 8 8 0h4c0 7 1 9 4 12v23H12V18c3-3 4-5 4-12z'], [/romper|body|onesie/i, 'M17 6c4 3 10 3 14 0l9 6-4 7-3-1v13l-6 9h-6l-6-9V18l-3 1-4-7z'], [/long sleeve|l\/s|ls /i, 'M17 7c4 3 10 3 14 0l8 5 3 26h-6l-2-16v20H14V22l-2 16H6l3-26z'],
];
const TEE = 'M17 7c4 3 10 3 14 0l10 7-5 8-3-2v21H15V20l-3 2-5-8z';
export const shapeOf = (text: string) => SHAPES.find(([re]) => re.test(text))?.[1] || TEE;

/** The picture beside a style: small in the table, large on a click. */
export function ItemPicture({ image, item, styleNo }: { image: string | null; item: string; styleNo: string }) {
  const box = useRef<HTMLDialogElement>(null);
  if (!image) return <svg className="sr-pic is-example" viewBox="0 0 48 48" role="img" aria-label={`Example picture, ${item || 'T-shirt'}`}><title>Example picture</title><path d={shapeOf(item)} /></svg>;
  return <span className="sr-box" onClick={(e) => e.stopPropagation()}><button type="button" className="sr-pic" aria-label={`Picture of ${styleNo}`} onClick={() => box.current?.showModal()}><img src={image} alt="" loading="lazy" decoding="async" /></button><dialog ref={box} className="sr-big" onClick={() => box.current?.close()}><img src={image} alt={`Style ${styleNo}`} loading="lazy" /><button type="button" autoFocus>Close</button></dialog></span>;
}
/** The picture stands right after the style number in every follow-up sheet, as the owner asked (28 December 2026). */
export const pictureColumn = <T,>(of: (r: T) => { image?: string | null; item?: string | null; styleNo: string }): GridColumn<T> => ({ key: 'picture', header: 'Picture', width: 62, filterable: false, value: (r) => (of(r).image ? 'Yes' : 'No'), render: (r) => { const x = of(r); return <ItemPicture image={x.image || null} item={x.item || ''} styleNo={x.styleNo} />; } });
