'use client';
import ServerGate from '../../../components/ServerGate';
import JobView from '../../../components/management/JobView';

export function Job360Client({ initialJobId }: { initialJobId?: string }) { return <ServerGate title="Job 360"><JobView jobNo={initialJobId || ''} /></ServerGate>; }
