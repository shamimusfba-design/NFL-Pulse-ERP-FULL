'use client';
import { useScreenState } from '../../lib/screens';
import { useSearchParams } from 'next/navigation';
import React, { useState } from 'react';
import { Tabs, Tools } from '../fabric/kit';
import Shell from '../Shell';
import { ToastProvider } from '../ui';
import { BulkDashboard } from './BulkDashboard';
import { SampleLoad } from './SampleLoad';
import '../merch/merch.css';

export default function PlanningDeskPage() { return <Shell title="Dashboard"><ToastProvider><Views /></ToastProvider></Shell>; }
/** Production and samples each have their own load, dates and people, so each has its own view. */
function Views() {
  const [view, setView] = useScreenState<'bulk' | 'sample'>('PlanningDesk.Views.view', useSearchParams().get('view') === 'sample' ? 'sample' : 'bulk'), pick = (v: 'bulk' | 'sample') => { setView(v); window.history.replaceState(null, '', v === 'bulk' ? window.location.pathname : `${window.location.pathname}?view=sample`); };
  return <div className="fl-page"><Tools><Tabs value={view} onChange={pick} items={[['bulk', 'Bulk'], ['sample', 'Sample']]} /></Tools>{view === 'bulk' ? <BulkDashboard /> : <SampleLoad />}</div>;
}
