'use client';
import React from 'react';

/**
 * Around a recharts chart whose columns can be clicked: works out the column from the place of the click. The chart's own click event
 * tells the column that the pointer was over a moment before, which on a phone is the one of the tap before.
 */
export function PickArea({ count, line, onPick, children }: { count: number; /** points at the two edges instead of columns side by side */ line?: boolean; onPick?: (index: number) => void; children: React.ReactNode }) {
  if (!onPick || !count) return <>{children}</>;
  return <div style={{ cursor: 'pointer' }} onClick={(e) => {
    if ((e.target as Element).closest?.('.recharts-legend-wrapper')) return;
    const plot = e.currentTarget.querySelector('.recharts-cartesian-grid-horizontal line')?.getBoundingClientRect(); if (!plot?.width) return;
    const at = (e.clientX - plot.left) / plot.width, i = line ? Math.round(at * (count - 1)) : Math.floor(at * count);
    if (at > -0.02 && at < 1.02) onPick(Math.min(count - 1, Math.max(0, i)));
  }}>{children}</div>;
}
