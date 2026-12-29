'use client';
import { FileSpreadsheet } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { fmtDay, fmtNum } from '../../lib/format';
import { kpiOf, resultMonths, sewDays, sewMonths, toGo } from '../../lib/room';
import { monthText } from '../../lib/week';
import { useFxScope } from '../fx';
import { Button, Card, FilterSelect } from '../ui';
import { ColumnChart } from '../ui/ColumnChart';
import { ProductionImport } from './ProductionImport';
import type { RoomProps } from './room';
import { PlanPanel } from './TargetSetting';

const BARS: [string, string, string][] = [['target', 'Target', '#94a3b8'], ['made', 'Achieved', '#2563eb']], pct = (a: number, b: number | undefined) => (b ? `${fmtNum(Math.round((a / b) * 100))}%` : '–');
/** Target against achievement of a month, per day and per month. The production report names no buyer, so these are always of the whole sample room. */
export function Production({ d, month, onMonth, whole, saved }: Pick<RoomProps, 'd' | 'saved'> & { month: string; onMonth: (m: string) => void; /** no buyer, merchandiser or type is chosen */ whole: boolean }) {
  const fx = useFxScope(), { today } = d, all = whole ? '' : ', all buyers', [form, setForm] = useState<'' | 'plan' | 'import'>(''), { months } = useMemo(() => resultMonths(d), [d]), can = d.can.room || d.can.plan;
  const days = useMemo(() => sewDays(d, month), [d, month]), trend = useMemo(() => sewMonths(d, today.slice(0, 7)), [d, today]), k = kpiOf(d, month), aim = d.months[month] || {}, left = toGo(days, aim.pcs || 0, month, today), made = k.made || 0;
  return <>
    <div className="sh-band sr-charts" {...fx}>
      <Card title={`Monthly target${all}`} action={<FilterSelect aria-label="Month of the production" value={month} onChange={(e) => onMonth(e.target.value)}>{months.map((m) => <option key={m} value={m}>{monthText(m)}</option>)}</FilterSelect>}>
        <dl className="sr-aim"><div><dt>Target</dt><dd>{aim.pcs ? fmtNum(aim.pcs) : '–'}</dd></div><div><dt>Achieved</dt><dd>{fmtNum(made)}</dd></div><div><dt>Achievement</dt><dd>{pct(made, aim.pcs)}</dd></div><div><dt>Average a day</dt><dd>{k.avg ? fmtNum(k.avg) : '–'}</dd></div>{left && <><div><dt>Balance</dt><dd>{fmtNum(left.pcs)}</dd></div>{left.days > 0 && left.pcs > 0 && <div><dt>Needed a day</dt><dd>{fmtNum(left.pcs / left.days)}</dd></div>}</>}</dl>
        {!!aim.pcs && <i className="sr-meter"><b style={{ width: `${Math.min(100, (made / aim.pcs) * 100)}%` }} /></i>}
        {can && <span className="sr-make">{d.can.plan && <Button size="sm" onClick={() => setForm('plan')}>Set target</Button>}<Button size="sm" onClick={() => setForm('import')}><FileSpreadsheet size={15} />Import</Button></span>}
      </Card>
      <div className="is-wide"><ColumnChart height={190} title={`Per day production, ${monthText(month)}${all}`} rows={days} x="day" name={(v) => (v ? fmtDay(v) : '')} bars={BARS} /></div>
      <ColumnChart height={190} title={`Production by month${all}`} rows={trend} x="month" name={(v) => (v ? monthText(v) : '')} bars={BARS} picked={month} onPick={onMonth} />
    </div>
    {form === 'plan' && <PlanPanel d={d} saved={saved} onClose={() => setForm('')} />}{form === 'import' && <ProductionImport today={today} onClose={() => setForm('')} onSaved={(t) => { setForm(''); onMonth(''); saved(t); }} />}
  </>;
}
