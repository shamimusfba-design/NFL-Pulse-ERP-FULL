'use client';
import ReportCenter, { Area } from '../../../components/report-center/ReportCenter';
import ServerGate from '../../../components/ServerGate';

const AREAS: Area[] = ['quality'];
export default function Page() { return <ServerGate title="Quality Reports"><ReportCenter areas={AREAS} title="Quality Reports" /></ServerGate>; }
