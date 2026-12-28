import React from 'react';
import { fmtNum } from '../../lib/format';
import { RANK } from '../../lib/sample-work';
import { Badge } from '../ui';

/** Special, PP or Delayed, as a badge. */
export const Rank = ({ rank }: { rank: number }) => (rank < 3 ? <Badge tone={rank === 1 ? 'info' : 'balance'}>{RANK[rank]}</Badge> : null);
/** What is still to make, in red while the day is past. */
export const Left = ({ left, late }: { left: number | null; late: boolean }) => (left === null ? <span className="sd-none">–</span> : left === 0 ? <Badge tone="done">Full</Badge> : <span className={late ? 'mj-bad' : undefined}>{fmtNum(left)}</span>);
