'use client';

import React from 'react';
import { Rectangle, Sector } from 'recharts';
import { FX, FX_SERIES } from './motion';

/**
 * Bar shape used by every Recharts <Bar> (via FX_BAR):
 * - solid fill in the bar's own colour
 * - each bar rises from the baseline one after another (stagger by index)
 * - when a bar's value changes (filter), that bar rebuilds from zero
 * Works for vertical and horizontal (layout="vertical") bar charts and stacked bars.
 */
export function FxBarShape(props: any) {
  const { x, y, width, height, fill, index = 0, background } = props;
  if (![x, y, width, height].every(v => typeof v === 'number' && Number.isFinite(v))) return null;
  const horizontal =
    !!background &&
    Math.abs((background.height ?? 0) - Math.abs(height)) < 1 &&
    (background.width ?? 0) > Math.abs(width) + 1;
  const color = typeof fill === 'string' && !fill.startsWith('url(') ? fill : '#2563eb';
  return (
    <g
      key={`${index}-${Math.round(width)}-${Math.round(height)}`}
      className={horizontal ? 'fx-rbar fx-rbar-h' : 'fx-rbar'}
      style={{ ['--fx-i' as any]: Math.min(index, 24) }}
    >
      <Rectangle {...props} fill={color} />
    </g>
  );
}

/** Hovered donut / pie slice grows a little. */
export function FxActiveSector(props: any) {
  return (
    <Sector
      {...props}
      outerRadius={(props.outerRadius || 0) + 4}
      style={{ cursor: 'pointer' }}
    />
  );
}

/** Spread on every <Bar>:  <Bar {...FX_BAR} dataKey="x" />  (CSS does the staggered rise) */
export const FX_BAR = { isAnimationActive: false, shape: FxBarShape } as const;

/** Spread on every <Pie>:  clockwise sweep from 12 o'clock + hover pop-out */
export const FX_PIE = {
  ...FX_SERIES,
  animationBegin: 120,
  animationDuration: FX.duration + 300,
  startAngle: 90,
  endAngle: -270,
  activeShape: FxActiveSector,
} as const;
