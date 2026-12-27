'use client';
/**
 * What stands on the screen while the ERP opens: the logo, and a thread that draws a shirt and knits it.
 * It never adds time. After a sign-in it goes on from the sign-in page; else it comes only when the first page takes
 * longer than a blink, and it goes the moment that page has its figures. From page to page it is never shown.
 */
import React, { useEffect, useRef, useState } from 'react';
import './opening.css';

const FLAG = 'nos-opening', LONGEST = 20_000;
/** Read before the first paint, so that nothing jumps between the sign-in page and the first page, and the thread goes on where it was. */
const EARLY = `try{var t=sessionStorage.getItem('${FLAG}');if(t){var d=document.documentElement;d.dataset.opening='1';d.style.setProperty('--open-at',(t-Date.now())+'ms')}}catch(e){}`;
let since = 0;
export const openNext = () => { try { sessionStorage.setItem(FLAG, String(since || Date.now())); } catch { /* storage is off */ } };

export const forgetOpening = () => { try { sessionStorage.removeItem(FLAG); } catch { /* storage is off */ } };

const SHIRT = 'M8 96C24 96 30 74 46 62L78 42C84 52 116 52 122 42L154 62L168 92L146 102L140 90V158H60V90L54 102L38 95';
export function OpeningScene() {
  useEffect(() => { since ||= Date.now(); }, []);
  return (
    <div className="open-scene" role="status">
      <div className="open-logo"><img src="/branding/login/northern-group.webp" alt="Northern Group" width={800} height={526} /></div>
      <svg viewBox="0 0 200 172" aria-hidden>
        <defs><pattern id="open-knit" width="8" height="7" patternUnits="userSpaceOnUse"><path d="M0 0L4 5L8 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></pattern></defs>
        <path className="open-cloth" d="M46 62L78 42C84 52 116 52 122 42L154 62L168 92L146 102L140 90V158H60V90L54 102L32 92Z" fill="url(#open-knit)" />
        <path className="open-thread" pathLength={100} d={SHIRT} />
        <g className="open-cone"><path d="M3 104L6 88H12L15 104Z" /><path d="M1 107H17" /></g>
      </svg>
      <p>Opening Northern Pulse ERP</p>
    </div>
  );
}

let opened = false;
/** In the frame of every page, but only for the first page of a visit. */
export default function Opening() {
  const [on, setOn] = useState(!opened), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened) return;
    const from = Date.now(), end = () => { clearInterval(timer); delete document.documentElement.dataset.opening; forgetOpening(); setOn(false); opened = true; };
    let still = 0;
    const timer = setInterval(() => {
      const page = box.current?.parentElement?.querySelector<HTMLElement>('.page'), wait = !page || !page.innerText.trim() || [...page.querySelectorAll('.nos-sk')].some((x) => (x as HTMLElement).offsetParent);
      still = wait ? 0 : still + 1;
      if (still > 1 || Date.now() - from > LONGEST) end();
    }, 60);
    return () => clearInterval(timer);
  }, []);
  if (!on) return null;
  return <><script dangerouslySetInnerHTML={{ __html: EARLY }} /><div ref={box} className="opening"><OpeningScene /></div></>;
}
