import { Award, CalendarDays, ClipboardList, Droplets, Factory, Handshake, Layers, PackageCheck, PackageOpen, Palette, PencilRuler, Scissors, SearchCheck, Shirt, Tags, Timer, Truck, UsersRound, type LucideIcon } from 'lucide-react';
import React, { type CSSProperties } from 'react';

/** Northern Pulse in the middle, every department around it, and light going both ways on each line: green out to the department, blue back in.
    The places are clockwise in the order of the work: first for a wide window, then for a phone, in the units of .np-hub. */
const DEPARTMENTS: [string, LucideIcon, number, number, number, number][] = [
  ['Merchandising', Handshake, -10.5, -10.8, -12, -21], ['Sample', Shirt, -3.6, -12.4, 0, -23], ['CAD', PencilRuler, 3.6, -12.4, 12, -21],
  ['IE', Timer, 10.5, -10.8, 16, -12.5], ['Planning', CalendarDays, 16, -5.8, 16, -4], ['Knitting', Layers, 17.4, 0, 16, 4.5], ['Dyeing', Droplets, 16, 5.8, 16, 13],
  ['Trims Store', Tags, 10.5, 10.8, 12, 21.5], ['Cutting', Scissors, 3.6, 12.4, 0, 23.5], ['Print & Emb.', Palette, -3.6, 12.4, -12, 21.5],
  ['Sewing', Factory, -10.5, 10.8, -16, 13], ['Quality', Award, -16, 5.8, -16, 4.5], ['Finishing', PackageOpen, -17.4, 0, -16, -4], ['Shipment', Truck, -16, -5.8, -16, -12.5]
];
const angle = (x: number, y: number) => `${(Math.atan2(y, x) * 180 / Math.PI).toFixed(2)}deg`;
const length = (x: number, y: number) => Math.hypot(x, y).toFixed(2);

export const Hub = () => (
  <div className="np-hub" role="img" aria-label="Northern Pulse joins every department, and information goes both ways">
    {DEPARTMENTS.map(([name, Icon, x, y, px, py], i) => (
      <div key={name} style={{ '--x': x, '--y': y, '--a': angle(x, y), '--l': length(x, y), '--px': px, '--py': py, '--pa': angle(px, py), '--pl': length(px, py), '--wait': `${-((i * 5) % 14) * 0.31}s` } as CSSProperties}>
        <span className="np-link"><i /><i /></span>
        <span className="np-dept"><b><Icon aria-hidden /></b>{name}</span>
      </div>
    ))}
    <div className="np-core">
      <i /><i />
      <strong>Northern<br />Pulse</strong>
      <svg viewBox="0 0 120 24" aria-hidden><path d="M2 13H38L45 5L54 21L63 2L71 17L76 13H118" /></svg>
    </div>
  </div>
);

/** The way of an order through the factory. */
const CHAIN: [string, LucideIcon][] = [
  ['Order Receive', ClipboardList], ['CAD & Costing', PencilRuler], ['T&A Plan', CalendarDays], ['Knitting', Layers], ['Dyeing', Droplets], ['PP Meeting', UsersRound],
  ['Cutting', Scissors], ['Print & Emb.', Palette], ['Sewing', Factory], ['Finishing', PackageCheck], ['Inspection', SearchCheck], ['Delivery', Truck]
];

export const Chain = () => (
  <ol className="np-chain" aria-label="From order receive to delivery">
    {CHAIN.map(([name, Icon], i) => <li key={name} style={{ '--i': i } as CSSProperties}><b><Icon aria-hidden /></b>{name}</li>)}
  </ol>
);
