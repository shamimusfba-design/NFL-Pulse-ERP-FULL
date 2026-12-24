'use client';
import React, { useRef, useState } from 'react';
import { fmtDate } from '../../lib/format';
import { kg } from './kit';

const PX = 28;
export type PlanLine = { lineId: string; machineId: string; position: string | number; hold: boolean; buyer: string; jobCode: string; colour: string; fabric: string; balanceKg: number | null; start: string | null; finish: string | null; startOffset: number | null; endOffset: number | null; late: boolean; delayDays: number; taClose: string | null };
export type Plan = { today: string; machines: { id: string; dia: string; capKgDay: number; loadDays: number }[]; lines: PlanLine[] };
const shift = (d: string, k: number) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);

/** Knitting machine plan. Drag a bar to another machine or day; the server puts it in the queue and recalculates everything behind it. */
export default function MachineBoard({ plan, hit, locked, onMove, onOpen }: { plan: Plan; /** lines of the filter; the others are dimmed */ hit?: Set<string> | null; locked?: boolean; onMove: (lineId: string, machineId: string, date: string) => void; onOpen: (l: PlanLine) => void }) {
  const drag = useRef<{ id: string; grab: number } | null>(null);
  const [over, setOver] = useState('');
  const live = plan.lines.filter((l) => !l.hold && l.startOffset !== null);
  const days = Math.min(120, Math.max(30, Math.ceil(Math.max(0, ...live.map((l) => l.endOffset!))) + 4));
  const width = days * PX;
  const by = new Map<string, PlanLine[]>();
  for (const l of live) by.set(l.machineId, [...(by.get(l.machineId) || []), l]);
  return (
    <div className="fb-board">
      <div className="fb-row fb-head"><div className="fb-name">Machine</div><div className="fb-track" style={{ width }}>{Array.from({ length: Math.ceil(days / 3) }, (_, i) => <span key={i} style={{ left: i * 3 * PX + 3 }}>{fmtDate(shift(plan.today, i * 3)).slice(0, 5)}</span>)}</div></div>
      {plan.machines.map((m) => (
        <div className="fb-row" key={m.id}>
          <div className="fb-name">{m.id} · {m.dia}<small>{kg(m.capKgDay)} kg/day · {m.loadDays.toFixed(1)} days</small></div>
          <div className={`fb-track${over === m.id ? ' over' : ''}`} style={{ width, backgroundSize: `${PX}px 100%` }}
            onDragOver={(e) => { e.preventDefault(); if (over !== m.id) setOver(m.id); }} onDragLeave={() => setOver('')}
            onDrop={(e) => { e.preventDefault(); setOver(''); const d = drag.current; if (!d) return; const x = e.clientX - e.currentTarget.getBoundingClientRect().left - d.grab; onMove(d.id, m.id, shift(plan.today, Math.max(0, Math.round(x / PX)))); }}>
            {(by.get(m.id) || []).filter((l) => l.startOffset! < days).map((l) => (
              <button type="button" key={l.lineId} draggable={!locked} className={`fb-bar${hit && !hit.has(l.lineId) ? ' is-dim' : ''}${l.late ? ' late' : l.position === 'RUN' ? ' run' : ''}`} style={{ left: l.startOffset! * PX, width: Math.max(10, (Math.min(days, l.endOffset!) - l.startOffset!) * PX - 2) }}
                title={`${l.jobCode} · ${l.colour} · ${kg(l.balanceKg)} kg · ${fmtDate(l.start!)} to ${fmtDate(l.finish!)}${l.late ? ` · ${l.delayDays} days late` : ''}`}
                onDragStart={(e) => { drag.current = { id: l.lineId, grab: e.clientX - e.currentTarget.getBoundingClientRect().left }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', l.lineId); }}
                onDragEnd={() => { drag.current = null; setOver(''); }} onClick={() => onOpen(l)}>{l.jobCode}<br />{l.colour}</button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
