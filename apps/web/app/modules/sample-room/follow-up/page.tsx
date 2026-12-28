'use client';
import { Suspense } from 'react';
import ServerGate from '../../../../components/ServerGate';
import SampleFollow from '../../../../components/sample/SampleFollow';

export default function Page() { return <ServerGate title="Sample Follow-up"><Suspense><SampleFollow /></Suspense></ServerGate>; }
