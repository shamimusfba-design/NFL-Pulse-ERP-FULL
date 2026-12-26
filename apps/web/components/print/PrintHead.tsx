import React, { useState } from 'react';
import { fmtDate, fmtTime } from '../../lib/format';
import './print.css';

/** Top of every printed page: company, what the document is, when it was printed and when its data last changed. */
export default function PrintHead({ title, no, updated, address }: { title: string; /** Number of the document. */ no?: string; /** Date of the last entry in it. */ updated?: string; /** Under the company name, on papers that leave the factory. */ address?: string }) {
  const [printed] = useState(() => fmtTime(new Date()));
  return (
    <header className="nf-sheet-head">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <span className="nf-logo"><img src="/branding/northern-fashions-logo.jpg" alt="" /></span>
      <div><strong>Northern Fashions Limited</strong>{address && <p>{address}</p>}<h1>{title}{no && <small>{no}</small>}</h1></div>
      <dl>
        <div><dt>Printed</dt><dd>{printed}</dd></div>
        {updated && <div><dt>Last update</dt><dd>{fmtDate(updated)}</dd></div>}
      </dl>
    </header>
  );
}
