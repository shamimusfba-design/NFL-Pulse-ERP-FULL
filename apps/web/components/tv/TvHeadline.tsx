'use client';
import React from 'react';

/** Top line of every board in full screen: logo, company and what the board shows. `children` stand at the right. */
export default function TvHeadline({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="tv-headline">
      <i className="tv-logo" role="img" aria-label="Northern Fashions logo" />
      <h1>Northern Fashions Limited</h1>
      <p>ERP - {title}</p>
      {children}
    </div>
  );
}
