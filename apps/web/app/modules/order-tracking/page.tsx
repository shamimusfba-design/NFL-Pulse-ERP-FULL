'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import OrderTracking from '../../../components/merch/OrderTracking';

export default function Page() { return <ServerGate title="Order Tracking"><Suspense><OrderTracking /></Suspense></ServerGate>; }
