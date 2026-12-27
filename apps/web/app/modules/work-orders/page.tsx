'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import WorkOrdersWorkspace from '../../../components/work-orders/WorkOrdersWorkspace';

export default function Page() { return <ServerGate title="Work Orders"><Suspense><WorkOrdersWorkspace /></Suspense></ServerGate>; }
