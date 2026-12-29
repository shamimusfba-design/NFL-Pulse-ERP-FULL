'use client';
/**
 * The low charts above a list, each at most about 120 px high, so that the list is seen without scrolling (docs/UX-STANDARD.md, "What stands above a list").
 * All of them take the bars of lib/bars.ts and work like BarList: with `onPick` a click filters the page and the others turn pale.
 *   Columns   something over time: weeks, T&A slots, days
 *   Steps     the stages of the work, one after the other
 *   NameTable names side by side with a few figures each: floors, buyers, departments
 *   Share     the parts of one total in one bar
 *   Ring      the parts of one total, up to five
 *   LineMap   many small ones at a glance: the sewing lines
 */
import React from 'react';
import { fmtNum } from '../../lib/format';
import type { BarItem } from './BarList';
import './shapes.css';

type Tone = BarItem['parts'][number][1];
type Shape = { items: BarItem[]; picked?: string; onPick?: (id: string) => void; empty?: string };
const total = (x: BarItem) => x.parts.reduce((n, [v]) => n + v, 0), full = (x: BarItem) => [x.name, x.value, x.sub, x.note].filter(Boolean).join(', ');
const paleOf = (x: BarItem, picked: string) => (picked && picked !== x.id ? 'is-pale' : '');
/** A part that filters the page, or only shows. */
function Part({ x, picked = '', onPick, className = '', style, children }: { x: BarItem; className?: string; style?: React.CSSProperties; children: React.ReactNode } & Pick<Shape, 'picked' | 'onPick'>) {
  const look = `${className} ${paleOf(x, picked)}`;
  return onPick && x.id ? <button type="button" title={full(x)} aria-label={full(x)} aria-pressed={picked === x.id} className={look} style={style} onClick={() => onPick(x.id)}>{children}</button> : <div title={full(x)} className={look} style={style}>{children}</div>;
}
const None = ({ text }: { text: string }) => <p className="bl-none">{text}</p>;
const keyOf = (x: BarItem) => `${x.id}|${x.name}`;

/** A slot such as Jan-2nd'27 breaks before the year, never inside the day. */
const lines = (name: string) => { const m = /^(\w{3})-(\w+)('\d\d)$/.exec(name); return m ? <>{m[1]}&#8209;{m[2]}<wbr />{m[3]}</> : name; };
export function Columns({ items, picked, onPick, empty = 'Nothing here' }: Shape) {
  const most = Math.max(1, ...items.map(total)), short = items.length > 7 && most >= 100_000, two = items.some((x) => x.name.length > 8);
  if (!items.length) return empty ? <None text={empty} /> : <div className="sh-cols is-two" aria-busy="true" />;
  return <div className={`sh-cols${two ? ' is-two' : ''}`}>{items.map((x, i) => <Part key={keyOf(x)} x={x} picked={picked} onPick={onPick}>
    <strong>{short ? `${fmtNum(Math.round(total(x) / 1000))}k` : fmtNum(Math.round(total(x)))}</strong><span className="sh-col"><i className="fx-bar" style={{ height: `${(total(x) / most) * 100}%`, '--fx-i': i } as React.CSSProperties}>{x.parts.map(([v, t]) => v > 0 && <u key={t} className={`bl-${t}`} style={{ flexGrow: v }} />)}</i></span><small>{lines(x.name)}</small>
  </Part>)}</div>;
}
export function Steps({ items, picked, onPick, empty = 'Nothing here' }: Shape) {
  if (!items.length) return <None text={empty} />;
  return <div className={`sh-steps${items.length > 7 ? ' is-many' : ''}`}>{items.map((x) => <Part key={keyOf(x)} x={x} picked={picked} onPick={onPick}>
    <span>{x.name}</span><strong>{x.value}</strong><small>{!(x.note && items.length > 7) && x.sub}{x.note && <em>{x.note}</em>}</small><i data-fx-ignore>{x.parts.map(([v, t]) => v > 0 && <u key={t} className={`bl-${t}`} style={{ flexGrow: v }} />)}</i>
  </Part>)}</div>;
}
/** The name of a row, its text, and its colour when the figure needs attention. */
export type NameRow = [name: string, text: (x: BarItem) => string, tone?: Tone | ((x: BarItem) => Tone | '')];
const toneOf = (t: NameRow[2], x: BarItem) => { const v = typeof t === 'function' ? t(x) : t; return v ? `is-${v}` : ''; };
export function NameTable({ title, items, rows, picked = '', onPick, empty = 'Nothing here' }: Shape & { title: string; rows: NameRow[] }) {
  if (!items.length) return <section className="nos-card"><div className="nos-card-hd"><b>{title}</b></div><None text={empty} /></section>;
  return <div className="sh-names" data-no-export><table><thead><tr><th scope="col">{title}</th>{items.map((x) => <th key={keyOf(x)} scope="col" className={paleOf(x, picked)}>{onPick && x.id ? <button type="button" title={x.name} aria-pressed={picked === x.id} onClick={() => onPick(x.id)}>{x.name}</button> : <span title={x.name}>{x.name}</span>}</th>)}</tr></thead>
    <tbody>{rows.map(([name, text, tone]) => <tr key={name}><th scope="row">{name}</th>{items.map((x) => <td key={keyOf(x)} className={`${toneOf(tone, x)} ${paleOf(x, picked)}`} onClick={onPick && x.id ? () => onPick(x.id) : undefined}>{text(x)}</td>)}</tr>)}</tbody></table></div>;
}
/** Parts of the same colour get lighter one after the other. */
const shades = (items: BarItem[]) => { const seen = new Map<Tone, number>(); return items.map((x) => { const t = x.parts[0][1], n = seen.get(t) || 0; seen.set(t, n + 1); return Math.max(0.3, 1 - n * 0.24); }); };
const Legend = ({ items, picked, onPick }: Shape) => { const light = shades(items); return <div className="sh-legend">{items.map((x, i) => <Part key={keyOf(x)} x={x} picked={picked} onPick={onPick}><i data-fx-ignore className={`bl-${x.parts[0][1]}`} style={{ opacity: light[i] }} /><span>{x.name}</span><strong>{x.value}</strong><small>{x.sub}</small></Part>)}</div>; };
export function Share({ items, picked = '', onPick, empty = 'Nothing here' }: Shape) {
  const l = items.filter((x) => total(x) > 0), light = shades(l);
  if (!l.length) return <None text={empty} />;
  return <><div className="sh-share fx-hbar">{l.map((x, i) => <Part key={keyOf(x)} x={x} picked={picked} onPick={onPick} style={{ flexGrow: total(x) }}><i data-fx-ignore className={`bl-${x.parts[0][1]}`} style={{ opacity: light[i] }} /></Part>)}</div><Legend items={l} picked={picked} onPick={onPick} /></>;
}
export function Ring({ items, picked = '', onPick, empty = 'Nothing here' }: Shape) {
  const l = items.filter((x) => total(x) > 0), all = l.reduce((n, x) => n + total(x), 0), light = shades(l), C = 2 * Math.PI * 30; let at = 0;
  if (!l.length) return <None text={empty} />;
  return <div className="sh-ring"><svg viewBox="0 0 76 76" width={76} height={76} aria-hidden>{l.map((x, i) => { const part = (total(x) / all) * C, from = at; at += part; return <circle key={keyOf(x)} className={`fx-donut-seg sh-${x.parts[0][1]} ${paleOf(x, picked)}`} cx={38} cy={38} r={30} fill="none" strokeWidth={13} strokeOpacity={light[i]} strokeDasharray={`${Math.max(0.5, part - (l.length > 1 ? 1 : 0))} ${C}`} strokeDashoffset={-from} transform="rotate(-90 38 38)" style={{ '--fx-dash': part, '--fx-c': C, '--fx-i': i } as React.CSSProperties} onClick={onPick && x.id ? () => onPick(x.id) : undefined} />; })}</svg><Legend items={l} picked={picked} onPick={onPick} /></div>;
}
/** `value` is a short word under the name, the colour is the one of the first part. */
export function LineMap({ items, picked, onPick, empty = 'No line here' }: Shape) {
  if (!items.length) return <None text={empty} />;
  return <div className="sh-lines">{items.map((x) => <Part key={keyOf(x)} x={x} picked={picked} onPick={onPick} className={`is-${x.parts[0]?.[1] || 'none'}`}><b>{x.name}</b><small>{x.value}</small></Part>)}</div>;
}
