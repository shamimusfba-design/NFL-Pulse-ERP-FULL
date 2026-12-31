'use client';
import { useScreenState } from '../../lib/screens';
import { Printer } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import React, { useMemo, useState } from 'react';
import { NO_SAMPLE_FILTER, SampleData, withPictures } from '../../lib/sample-list';
import { LoadError, Tabs, useLists } from '../fabric/kit';
import Shell from '../Shell';
import { Alert, SkeletonTable, ToastProvider, useToast } from '../ui';
import { SampleTna, TnaPanel } from './SampleTna';

/** Work Order Requests: Planning approves the T&A of a sample order, then every section accepts its own. One page for all of them. */
export default function SampleOrders() { return <Shell title="Work Order Requests"><ToastProvider><SampleRequests /></ToastProvider></Shell>; }
export function SampleRequests({ start }: { start?: string }) {
  const { data, ready, error, load } = useLists({ t: '/merch/sample-tracking' }), d: SampleData | undefined = useMemo(() => (data.t?.styles ? withPictures(data.t) : undefined), [data.t]), { show } = useToast(), at = useSearchParams(), q = at.get('q') || '', artwork = at.get('artwork'), done = at.get('done'), [filter, setFilter] = useScreenState('SampleOrders.SampleRequests.filter', { ...NO_SAMPLE_FILTER, q }), [from, setFrom] = useScreenState<'ERP' | 'REPORT'>('SampleOrders.SampleRequests.from', 'ERP'), [open, setOpen] = useState<string | null>(null), row = open ? d?.rows.find((r) => r.id === open) : null, saved = (t: string) => { show(t); load(); };
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  // The samples of the monthly report have no work order: their T&A stands apart, so that the requests are only requests.
  const count = (k: string) => d.rows.filter((r) => r.from === k && (r.tnaState || r.now[0] === 'Returned by Planning')).length, left = <Tabs value={from} onChange={setFrom} items={[['ERP', 'Work orders', count('ERP')], ['REPORT', 'T&A of report samples', count('REPORT')]]} />;
  return <div className="fl-page"><LoadError error={error} retry={load} />{done && <Alert tone="info">Work order {done} is with Planning. <a className="sl-print" href={`/print/sample-order/${encodeURIComponent(done)}`} target="_blank" rel="noreferrer"><Printer size={14} aria-hidden />Print</a></Alert>}{artwork && <Alert tone="warn">The work order is with Planning. The artwork of {artwork} could not be saved; add it under Sample, Styles.</Alert>}<SampleTna key={from} left={left} start={start} d={{ ...d, rows: d.rows.filter((r) => r.from === from) }} filter={filter} setFilter={setFilter} onOpen={setOpen} onSaved={saved} />{row && <TnaPanel key={`${row.id}${row.tnaState}`} row={row} d={d} onClose={() => setOpen(null)} onSaved={saved} />}</div>;
}
