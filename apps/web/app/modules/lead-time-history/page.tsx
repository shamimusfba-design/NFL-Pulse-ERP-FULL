'use client';
import ServerGate from '../../../components/ServerGate';
import ReportsWorkspace from '../../../components/reports/ReportsWorkspace';

export default function Page() { return <ServerGate title="Lead Time"><ReportsWorkspace report="lead-time" title="Lead Time" /></ServerGate>; }
