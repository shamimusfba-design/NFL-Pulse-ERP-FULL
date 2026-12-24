'use client';
import ServerGate from '../../../components/ServerGate';
import PackingWorkspace from '../../../components/packing/PackingWorkspace';

export default function Page() { return <ServerGate title="Shipment"><PackingWorkspace desk="shipment" /></ServerGate>; }
