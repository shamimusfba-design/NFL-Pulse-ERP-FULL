'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import SampleOrders from '../../../components/sample/SampleOrders';

export default function Page() { return <ServerGate title="Work Order Requests"><Suspense><SampleOrders /></Suspense></ServerGate>; }
