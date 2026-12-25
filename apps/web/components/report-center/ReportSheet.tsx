'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import { isNumber, isOver, Report, show, totalOf, valueOf } from '../../lib/report-center';
import { PAPERS, PrintFacts, PrintSheet, PrintSigns, PrintView } from '../print/PrintView';

/** A report on paper: the same head, figures, table and signatures for every one. */
export default function ReportSheet({ title, period, filters, report, signs, onClose }: { title: string; period: string; filters: string; report: Report; signs: string[]; onClose: () => void }) {
  const { columns, rows, kpis } = report, many = columns.length > 14;
  return (
    <PrintView title={title} papers={[PAPERS.A4L, PAPERS.A4]} remember="report" onClose={onClose}>{() => (
      <PrintSheet title={title} no={period}>
        {filters && <PrintFacts items={[['Shown', filters]]} />}
        <dl className="nf-facts rc-figures" style={{ '--n': Math.max(1, kpis.length) } as React.CSSProperties}>{kpis.map((k) => <div key={k.label}><dt>{k.label}</dt><dd>{k.value === null ? '—' : `${fmtNum(k.value, k.dec ?? 0)}${k.unit ? `${k.unit === '%' ? '' : ' '}${k.unit}` : ''}`}</dd></div>)}</dl>
        <table className={`rc-paper ${many ? 'is-many' : ''}`}>
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.narrow ? 'is-turned' : ''}><span>{c.header}</span></th>)}</tr></thead>
          <tbody>
            {rows.map((r) => <tr key={r.id}>{columns.map((c) => { const v = valueOf(c, r); return <td key={c.key} className={`${isNumber(c) ? 'n' : c.type === 'date' || c.job ? 'nw' : ''} ${isOver(c, v, r) ? 'is-over' : ''}`}>{c.narrow && !v ? '' : show(c, v)}</td>; })}</tr>)}
            {report.total && rows.length > 0 && <tr className="is-total">{columns.map((c, i) => <td key={c.key} className={isNumber(c) ? 'n' : ''}>{i ? (isNumber(c) && c.type !== 'plain' ? show(c, totalOf(c, rows)) : '') : 'Total'}</td>)}</tr>}
          </tbody>
        </table>
        <PrintSigns names={signs} />
      </PrintSheet>
    )}</PrintView>
  );
}
