'use client';
import { Suspense } from 'react';
import ServerGate from '../../components/ServerGate';
import SampleTracking from '../../components/sample/SampleTracking';

export default function Page() { return <ServerGate title="Sample"><Suspense><SampleTracking /></Suspense></ServerGate>; }
