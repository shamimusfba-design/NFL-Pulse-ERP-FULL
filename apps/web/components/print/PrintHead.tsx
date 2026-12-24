import React, { useState } from 'react';
import { fmtDate } from '../../lib/format';
import './print.css';

const DHAKA = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const printedAt = (now: Date) => {
  const p = Object.fromEntries(DHAKA.formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}`;
};

/** Top of every printed page: company, what the document is, when it was printed and when its data last changed. */
export default function PrintHead({ title, no, updated }: { title: string; /** Number of the document. */ no?: string; /** Date of the last entry in it. */ updated?: string }) {
  const [printed] = useState(() => printedAt(new Date()));
  return (
    <header className="nf-sheet-head">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className="nf-logo"><img src="/branding/northern-fashions-logo.jpg" alt="" /></span>
      <div><strong>Northern Fashions Limited</strong><h1>{title}{no && <small>{no}</small>}</h1></div>
      <dl>
        <div><dt>Printed</dt><dd>{printed}</dd></div>
        {updated && <div><dt>Last update</dt><dd>{fmtDate(updated)}</dd></div>}
      </dl>
    </header>
  );
}
