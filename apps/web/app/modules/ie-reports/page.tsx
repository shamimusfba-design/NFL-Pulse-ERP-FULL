'use client';
import ReportCenter, { Area } from '../../../components/report-center/ReportCenter';
import ServerGate from '../../../components/ServerGate';

const AREAS: Area[] = ['ie'];
export default function Page() { return <ServerGate title="IE Reports"><ReportCenter areas={AREAS} title="IE Reports" /></ServerGate>; }
