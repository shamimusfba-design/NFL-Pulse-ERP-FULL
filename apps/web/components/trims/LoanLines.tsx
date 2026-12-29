'use client';
import React from 'react';
import { fmtNum } from '../../lib/format';
import type { LoanRow } from '../../lib/trims-loans';

/** The open loans of a job, or of one of its items: "Lent 20 → 47510", "Borrowed 20 ← 48460". */
export default function LoanLines({ rows, jobId, itemId, onOpen }: { rows: LoanRow[]; jobId: string; itemId?: string; onOpen: (loanId: string) => void }) {
  return <>{rows.filter((r) => r.state === 'OPEN').flatMap((r) => (['from', 'to'] as const).filter((side) => r[side].job.id === jobId && (!itemId || r[side].item.id === itemId)).map((side) => (
    <button key={`${r.loan.id}|${side}`} type="button" className={`ts-link ts-loan ${side === 'to' ? 'is-balance' : ''}`} onClick={() => onOpen(r.loan.id)}>{side === 'from' ? 'Lent' : 'Borrowed'} {fmtNum(r.left, Number.isInteger(r.left) ? 0 : 2)} {!itemId && `${r[side].item.unit} `}{side === 'from' ? '→' : '←'} {(side === 'from' ? r.to : r.from).job.jobNo}</button>
  )))}</>;
}
