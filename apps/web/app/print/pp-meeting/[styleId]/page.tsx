'use client';
import { useParams } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import type { TechJob } from '../../../../components/technical/TechPanel';
import { api } from '../../../../lib/api';
import { displayJobNo } from '../../../../lib/display';
import { fmtDate, fmtNum } from '../../../../lib/format';

/** Size set report and PP meeting of one job on paper, for the signatures. */
export default function PpMeetingPrint() {
  const { styleId } = useParams<{ styleId: string }>(), [j, setJ] = useState<TechJob | null>(null), [error, setError] = useState('');
  useEffect(() => { api(`/technical/jobs/${styleId}`).then(setJ).catch((e) => setError(e.message)); }, [styleId]);
  if (!j) return <div className="print-loading">{error || 'Loading document…'}</div>;
  const m = j.size.measure, sizes = [...new Set(m.flatMap((x) => Object.keys(x.spec)))], bad = (x: (typeof m)[number], s: string) => x.got[s] > 0 && x.spec[s] > 0 && Math.abs(x.got[s] - x.spec[s]) > x.tol + 1e-9;
  return (
    <main className="print-page">
      <div className="print-toolbar no-print"><button onClick={() => window.print()}>Print</button><button onClick={() => window.close()}>Close</button></div>
      <header className="print-header"><div className="print-brand"><img src="/branding/northern-fashions-logo.jpg" alt="Northern Fashions Limited" /><div><h1>NORTHERN FASHIONS LIMITED</h1><p>Plot 16-18, Dakhin Panishail, EPZ Road, Kashimpur, Gazipur, Bangladesh</p></div></div><div className="print-doc-title">SIZE SET AND PP MEETING</div></header>
      <section className="print-meta-grid">{([['Job No', displayJobNo(j.jobNo, j.buyer)], ['Style', j.styleNo], ['Buyer', j.buyer], ['Item', j.item], ['Order qty', `${fmtNum(j.qty)} pcs`], ['Print / emb', j.printEmb], ['Ship date', fmtDate(j.shipDate)], ['Size set finished', j.sizeOn ? `${fmtDate(j.sizeOn)} ${j.sizeBy || ''}` : ''], ['PP meeting', j.meeting ? `${fmtDate(j.meeting.date)} ${j.meeting.time}` : ''], ['Colours', j.colours.join(', ')]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><span>{k}</span><strong>{v || '—'}</strong></div>)}</section>
      <table className="print-table"><thead><tr><th>Check</th><th>Result</th><th>Date</th><th>Note</th></tr></thead><tbody>{Object.entries(j.size.checks).map(([k, c]) => <tr key={k}><td>{k}</td><td>{c.result === 'OK' ? 'OK' : c.result ? 'Problem' : ''}</td><td>{fmtDate(c.on)}</td><td>{[c.note, ...j.size.log.filter((l) => l.check === k && l.fixedOn).map((l) => `${l.problem} (solved ${fmtDate(l.fixedOn)})`)].filter(Boolean).join('; ')}</td></tr>)}</tbody></table>
      {m.length > 0 && <table className="print-table"><thead><tr><th>Measurement, cm</th><th>Tol.</th>{sizes.map((s) => <th key={s}>{s}, sheet / garment</th>)}</tr></thead><tbody>{m.map((x) => <tr key={x.point}><td>{x.point}</td><td>{x.tol ? `± ${x.tol}` : ''}</td>{sizes.map((s) => <td key={s} style={bad(x, s) ? { fontWeight: 700 } : undefined}>{x.spec[s] || ''}{x.got[s] ? ` / ${x.got[s]}${bad(x, s) ? ' !' : ''}` : ''}</td>)}</tr>)}</tbody></table>}
      {(j.size.note || j.size.accepted) && <div className="print-note"><strong>Report:</strong> {j.size.note}{j.size.accepted ? ` Measurements accepted: ${j.size.accepted}` : ''}</div>}
      {j.meeting && <div className="print-note"><strong>Decisions:</strong> {j.meeting.note || '—'}<br /><strong>Present:</strong> {j.meeting.people.join(', ') || '—'}</div>}
      {j.points.length > 0 && <table className="print-table"><thead><tr><th>Point</th><th>Who</th><th>By</th><th>Done</th></tr></thead><tbody>{j.points.map((p) => <tr key={p.id}><td>{p.text}</td><td>{p.owner}</td><td>{fmtDate(p.due)}</td><td>{p.done ? fmtDate(p.doneOn) : ''}</td></tr>)}</tbody></table>}
      <footer className="print-footer"><div>Technical: ____________________</div><div>Merchandiser: ____________________</div><div>Production: ____________________</div></footer>
    </main>
  );
}
