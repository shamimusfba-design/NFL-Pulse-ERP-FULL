'use client';
import React, { useState } from 'react';
import { NO_SAMPLE_FILTER } from '../../lib/sample-list';
import { LoadError } from '../fabric/kit';
import Shell from '../Shell';
import { SkeletonTable, ToastProvider, useToast } from '../ui';
import { SampleTna, TnaPanel } from './SampleTna';
import { useSamples } from './SampleWork';

/** The T&A of the samples, the same as in Merchandising > Sample, for those who plan and accept it. */
export function SampleRoomTna() { return <Shell title="Sample T&A"><ToastProvider><Page /></ToastProvider></Shell>; }
function Page() {
  const { d, ready, error, load } = useSamples(), { show } = useToast(), [filter, setFilter] = useState(NO_SAMPLE_FILTER), [open, setOpen] = useState<string | null>(null), row = open ? d?.rows.find((r) => r.id === open) : null, saved = (t: string) => { show(t); load(); };
  if (!ready || !d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;
  return <div className="fl-page"><LoadError error={error} retry={load} /><SampleTna d={d} filter={filter} setFilter={setFilter} onOpen={setOpen} onSaved={saved} />{row && <TnaPanel key={row.id} row={row} d={d} onClose={() => setOpen(null)} onSaved={saved} />}</div>;
}
