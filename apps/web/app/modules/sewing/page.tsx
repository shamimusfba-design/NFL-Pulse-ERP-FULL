'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import SewingWorkspace from '../../../components/sewing/SewingWorkspace';

export default function Page() { return <ServerGate title="Sewing Lines"><Suspense><SewingWorkspace /></Suspense></ServerGate>; }
