'use client';
// NOS shared UI components (docs/UX-STANDARD.md). Same card, button, badge and bar on every page.
import { fmtNum } from '../../lib/format';
import { label } from '../../lib/labels';
import './date.css';
import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

/* ---------------- Card ---------------- */
export function Card({ title, action, children, className = '', style }: {
  title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; style?: React.CSSProperties;
}) {
  return (
    <section className={`nos-card ${className}`} style={style}>
      {(title || action) && (
        <div className="nos-card-hd">
          <b>{typeof title === 'string' ? label(title) : title}</b>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/* ---------------- Figures: the few numbers of a page in one line above its table ---------------- */
export type Figure = [label: string, value: number | string, unit?: string, tone?: 'done' | 'mid' | 'balance' | '', /** the button of the list that shows what this figure counts */ pick?: string];
export function Figures({ items, picked = '', onPick }: { items: Figure[]; picked?: string; onPick?: (key: string) => void }) {
  return <dl className="nos-figs">{items.map(([name, value, unit, tone, pick]) => {
    const body = <>{typeof value === 'number' ? fmtNum(Math.round(value)) : value}{unit && <small> {unit}</small>}</>;
    return <div key={name} className={tone && value ? `is-${tone}` : undefined} onClick={pick && onPick ? () => onPick(pick) : undefined}><dt>{label(name)}</dt><dd>{pick && onPick ? <button type="button" aria-label={label(name)} aria-pressed={picked === pick}>{body}</button> : body}</dd></div>;
  })}</dl>;
}

/* ---------------- KPI card: label, big number, delta, sparkline ---------------- */
export function KpiCard({ label, value, unit, sub, tone, delta, deltaDirection, series = [], onClick, onDoubleClick }: {
  label: string; value: React.ReactNode; unit?: string;
  sub?: React.ReactNode; tone?: 'plan' | 'done' | 'balance' | 'mid' | 'ink' | 'muted';
  delta?: string; deltaDirection?: 'up' | 'down' | 'flat';
  series?: number[]; onClick?: (e: React.MouseEvent<HTMLDivElement>) => void; onDoubleClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  const dir = deltaDirection ?? 'flat';
  const colour = dir === 'up' ? 'var(--nos-done)' : dir === 'down' ? 'var(--nos-balance)' : 'var(--nos-ink-3)';
  const points = useMemo(() => {
    if (series.length < 2) return '';
    const min = Math.min(...series), max = Math.max(...series), span = max - min || 1;
    return series.map((v, i) => `${(i / (series.length - 1)) * 76 + 2},${22 - ((v - min) / span) * 18}`).join(' ');
  }, [series]);
  return (
    <div
      className="nos-kpi"
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter') e.currentTarget.click(); } : undefined}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      data-tone={tone}
    >
      <span className="nos-kpi-l">{label}</span>
      <span className="nos-kpi-v">{value}{unit ? <span className="u">{unit}</span> : null}</span>
      {(delta || sub || points) && <span className="nos-kpi-f">
        <span className={dir === 'up' ? 'nos-up' : dir === 'down' ? 'nos-down' : 'nos-flat'}>{delta ?? sub ?? ''}</span>
        {points && (
          <svg width="80" height="24" viewBox="0 0 80 24" aria-hidden="true">
            <polyline points={points} fill="none" stroke={colour} strokeWidth="1.6" />
          </svg>
        )}
      </span>}
    </div>
  );
}

/* ---------------- Button ---------------- */
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger'; size?: 'md' | 'sm';
};
export function Button({ variant = 'secondary', size = 'md', className = '', ...rest }: BtnProps) {
  return <button {...rest} className={`nos-btn nos-btn-${variant} ${size === 'sm' ? 'nos-btn-sm' : ''} ${className}`} />;
}

/* ---------------- Badge ---------------- */
export function Badge({ tone = 'quiet', children }: { tone?: 'done' | 'balance' | 'mid' | 'info' | 'quiet'; children: React.ReactNode }) {
  return <span className={`nos-badge nos-badge-${tone}`}>{children}</span>;
}

/* ---------------- Command bar: New / Save / Print / Export, same place everywhere ---------------- */
export function CommandBar({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="nos-cmdbar">
      {left}
      <span className="spacer" />
      {right}
    </div>
  );
}

/* ---------------- One-line alert (never a teaching banner) ---------------- */
export function Alert({ tone = 'info', children, action }: { tone?: 'warn' | 'danger' | 'info'; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={`nos-alert nos-alert-${tone}`} role={tone === 'danger' ? 'alert' : undefined}>
      <span>{children}</span>
      <span className="spacer" />
      {action}
    </div>
  );
}

/* ---------------- Skeleton ---------------- */
export function Skeleton({ width = '100%', height = 14, style }: { width?: number | string; height?: number | string; style?: React.CSSProperties }) {
  return <span className="nos-sk" style={{ display: 'block', width, height, ...style }} aria-hidden="true" />;
}
export function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} style={{ display: 'grid', gridTemplateColumns: `repeat(${cols},minmax(0,1fr))`, gap: 8, padding: '6px 0' }}>
          {Array.from({ length: cols }).map((__, c) => <Skeleton key={c} height={12} />)}
        </div>
      ))}
    </div>
  );
}

/* ---------------- Empty state ---------------- */
export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div className="nos-empty">
      <b>{typeof title === 'string' ? label(title) : title}</b>
      {hint && <span>{hint}</span>}
      {action}
    </div>
  );
}

/* ---------------- Toast ---------------- */
type Toast = { id: number; tone: 'ok' | 'err' | 'info'; text: string };
const ToastCtx = createContext<{ show: (text: string, tone?: Toast['tone']) => void }>({ show: () => {} });
export function useToast() { return useContext(ToastCtx); }

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const show = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev, { id, tone, text }]);
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);
  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="nos-toasts" role="status" aria-live="polite">
        {items.map((t) => <div key={t.id} className={`nos-toast nos-toast-${t.tone}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

export { default as DataGrid } from './DataGrid';
export type { GridColumn, GridFold, GridGroup, DataGridProps, Align } from './DataGrid';
export { default as FilterSelect } from './FilterSelect';
export { default as Choice } from './Choice';
export { default as FactorySelect } from './FactorySelect';
export { FilterRow } from './FilterRow';
export { Info } from './Info';
export { ColumnChart } from './ColumnChart';
export { useCross } from './useCross';
export { useFresh } from './useFresh';
export { PickArea } from './PickArea';
export { BarKey, BarList, type BarItem } from './BarList';
export { Columns, LineMap, NameTable, Ring, Share, Steps, type NameRow } from './Shapes';
export { default as useUnsaved } from './useUnsaved';
