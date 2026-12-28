import React from 'react';
import { fmtNum } from '../../lib/format';
import { Badge } from '../ui';

export const RANK = ['Special', 'PP', 'Delayed', ''];
const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: string) => `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`;

/** Special, PP or Delayed, as a badge. */
export const Rank = ({ rank }: { rank: number }) => (rank < 3 ? <Badge tone={rank === 1 ? 'info' : 'balance'}>{RANK[rank]}</Badge> : null);
/** What is still to make, in red while the day is past. */
export const Left = ({ left, late }: { left: number | null; late: boolean }) => (left === null ? <span className="sd-none">–</span> : left === 0 ? <Badge tone="done">Full</Badge> : <span className={late ? 'mj-bad' : undefined}>{fmtNum(left)}</span>);
