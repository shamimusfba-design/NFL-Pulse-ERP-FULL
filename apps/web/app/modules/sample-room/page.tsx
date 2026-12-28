'use client';
import { Suspense } from 'react';
import ServerGate from '../../../components/ServerGate';
import SampleWork from '../../../components/sample/SampleWork';

export default function Page() { return <ServerGate title="Daily Work"><Suspense><SampleWork /></Suspense></ServerGate>; }
