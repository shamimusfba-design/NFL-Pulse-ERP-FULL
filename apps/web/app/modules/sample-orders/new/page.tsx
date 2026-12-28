'use client';
import { Suspense } from 'react';
import ServerGate from '../../../../components/ServerGate';
import SampleOrderForm from '../../../../components/sample/SampleOrderForm';

export default function Page() { return <ServerGate title="Create Work Order"><Suspense><SampleOrderForm /></Suspense></ServerGate>; }
