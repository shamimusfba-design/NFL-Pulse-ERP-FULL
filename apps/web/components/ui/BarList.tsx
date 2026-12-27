'use client';
import React from 'react';
import './bar-list.css';

type Tone = 'red' | 'amber' | 'green' | 'blue' | 'grey';
/** Without an `id` a line cannot be clicked, such as "5 others". `parts`: the bar in pieces, in the unit of the chart. `value` and `sub` are written beside it, `note` is a short word that needs attention. */
export type BarItem = { id: string; name: string; parts: [number, Tone][]; value: string; sub?: string; note?: string };

/** The bar chart of the dashboards: one line per name, the longest bar fills the width. With `onPick` a click on a line filters the page and the others turn pale. */
export function BarList({ items, picked = '', onPick, empty = 'Nothing here' }: { items: BarItem[]; picked?: string; onPick?: (id: string) => void; empty?: string }) {
  const total = (x: BarItem) => x.parts.reduce((n, [v]) => n + v, 0), most = Math.max(1, ...items.map(total)), notes = items.some((x) => x.note);
  if (!items.length) return <p className="bl-none">{empty}</p>;
  return <ul className={`bl${notes ? ' bl-notes' : ''}`}>{items.map((x) => {
    const line = <><span>{x.name}</span><i><b className="fx-hbar" style={{ width: `${(total(x) / most) * 100}%` }}>{x.parts.map(([v, t]) => v > 0 && <u key={t} className={`bl-${t}`} style={{ flexGrow: v }} />)}</b></i><strong>{x.value}</strong><small>{x.sub}</small>{notes && <em>{x.note}</em>}</>;
    return <li key={`${x.id}|${x.name}`}>{onPick && x.id ? <button type="button" aria-pressed={picked === x.id} className={picked && picked !== x.id ? 'bl-pale' : ''} onClick={() => onPick(x.id)}>{line}</button> : <div className={picked ? 'bl-pale' : ''}>{line}</div>}</li>;
  })}</ul>;
}
/** The words for the colours of a bar, beside the title of its card. */
export const BarKey = ({ items }: { items: [Tone, string][] }) => <span className="bl-key">{items.map(([t, text]) => <span key={t}><i className={`bl-${t}`} />{text}</span>)}</span>;
