'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import MerchDashboard from '../../../components/merch/MerchDashboard';

export default function Page() { return <ServerGate title="Merchandising"><Suspense><MerchDashboard /></Suspense></ServerGate>; }
