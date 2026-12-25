'use client';
import ReportCenter, { Area } from '../../../components/report-center/ReportCenter';
import ServerGate from '../../../components/ServerGate';

const AREAS: Area[] = ['production', 'quality', 'ie'];
export default function Page() { return <ServerGate title="Reports"><ReportCenter areas={AREAS} title="Reports" /></ServerGate>; }
