'use client';
import ServerGate from '../../../components/ServerGate';
import ReportsWorkspace from '../../../components/reports/ReportsWorkspace';

export default function Page() { return <ServerGate title="Quality History"><ReportsWorkspace report="quality" title="Quality History" /></ServerGate>; }
