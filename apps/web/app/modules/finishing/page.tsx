'use client';
import ServerGate from '../../../components/ServerGate';
import PackingWorkspace from '../../../components/packing/PackingWorkspace';

export default function Page() { return <ServerGate title="Finishing & Packing"><PackingWorkspace desk="finishing" /></ServerGate>; }
