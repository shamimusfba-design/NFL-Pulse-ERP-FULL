'use client';
import ServerGate from '../../../components/ServerGate';
import WorkOrdersWorkspace from '../../../components/work-orders/WorkOrdersWorkspace';

export default function Page() { return <ServerGate title="Work Orders"><WorkOrdersWorkspace /></ServerGate>; }
