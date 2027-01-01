'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { Alert, Button, Skeleton } from '../ui';
import './rating.css';
import { floorText } from '../../lib/display';

export type RatedLine = { key: string; lineId: string; line: string; floor: string; factory: string; start: string; finish: string; spare: number | null; target: number; after: string | null; /** the job needs more machines or operators than the line has */ over?: string; barred?: boolean; changeover: number | null; score: number; parts: { key: string; label: string; got: number; max: number; text: string }[] };
export { floorText };

/** The lines that suit a job best, with the rating part by part. */
export function LineRating({ styleId, start, picked, skipFloor, disabled, onPick }: { styleId: string; start?: string; picked?: string; /** "NFL|Sewing-02": not on this floor */ skipFloor?: string; disabled?: boolean; onPick: (l: RatedLine) => void }) {
  const [data, setData] = useState<{ item: string | null; bulletin: string; lines: RatedLine[] } | null>(null), [error, setError] = useState(''), [count, setCount] = useState(3);
  useEffect(() => { let live = true; setData(null); setError(''); api(`/planning/lines/rate?styleId=${encodeURIComponent(styleId)}${start ? `&start=${start}` : ''}`).then((d) => live && setData(Array.isArray(d?.lines) ? d : null)).catch((e) => live && setError(e.message)); return () => { live = false; }; }, [styleId, start]);
  if (error) return <Alert tone="danger">{error}</Alert>; if (!data) return <Skeleton height={120} />;
  const lines = data.lines.filter((l) => `${l.factory}|${l.floor}` !== skipFloor);
  return <div className="lr">
    {data.bulletin === 'NONE' && <p className="lr-note">No IE bulletin for this item</p>}
    {lines.slice(0, count).map((l) => <button key={l.key} type="button" className="lr-line" disabled={disabled || l.barred} aria-pressed={picked === l.key} onClick={() => onPick(l)}>
      <span className="lr-score" data-tone={l.score >= 70 ? 'g' : l.score >= 45 ? 'a' : 'r'}>{l.score}</span>
      <span className="lr-head"><b>Line {l.line}</b> {floorText(l.factory, l.floor)}</span>
      <span className="lr-when">{fmtDate(l.start)} to {fmtDate(l.finish)}{l.spare !== null && <em className={l.spare < 0 ? 'is-late' : ''}>{l.spare < 0 ? `${-l.spare} days after ship date` : `${l.spare} days before ship date`}</em>}</span>
      <span className="lr-parts">{l.parts.map((p) => <i key={p.key} className={p.got < 0 ? 'is-none' : ''}><small>{p.label}</small><s><s style={{ width: `${p.got < 0 ? 0 : (p.got / p.max) * 100}%` }} /></s><b>{p.text}</b></i>)}</span>
      {l.over && <span className="is-late">{l.over}</span>}
      <span className="lr-foot">{[l.after && `After ${displayJobNo(l.after)}`, l.changeover && `Changeover ${l.changeover} min`, `${fmtNum(l.target)} pcs a day`].filter(Boolean).join(' · ')}</span>
    </button>)}
    {lines.length > count && <Button type="button" size="sm" onClick={() => setCount(count + 10)}>More lines</Button>}
  </div>;
}
