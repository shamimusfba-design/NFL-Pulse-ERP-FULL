'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import MerchWork from '../../../components/merch/MerchWork';

export default function Page() { return <ServerGate title="Merchandising"><Suspense><MerchWork /></Suspense></ServerGate>; }
