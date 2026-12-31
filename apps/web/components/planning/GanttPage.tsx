'use client';
import { useScreenState } from '../../lib/screens';
import { useEffect, useState } from 'react';
import { Tabs } from '../fabric/kit';
import Shell from '../Shell';
import { SewingGantt } from './GanttWorkspace';
import { Section, SectionGantt } from './SectionGantt';

type View = Section | 'sewing';
const VIEWS: [View, string][] = [['sewing', 'Sewing Line Plan'], ['cutting', 'Cutting Plan'], ['printing', 'Print Plan'], ['embroidery', 'Embroidery Plan']];
/** One plan page for the four sections; the dates of all of them follow the T&A and the start of sewing. */
export default function GanttPage() {
  const [view, setView] = useScreenState<View>('GanttPage.view', 'sewing');
  useEffect(() => { const v = new URLSearchParams(window.location.search).get('section') as View; if (VIEWS.some(([k]) => k === v)) setView(v); }, []);
  const pick = (v: View) => { setView(v); window.history.replaceState(null, '', v === 'sewing' ? window.location.pathname : `?section=${v}`); }, tabs = <Tabs value={view} onChange={pick} items={VIEWS} />;
  return <Shell title="Line Plan">{view === 'sewing' ? <SewingGantt top={tabs} /> : <SectionGantt key={view} section={view} top={tabs} />}</Shell>;
}
