'use client';
import { Suspense } from 'react';
import ServerGate from '../../components/ServerGate';
import JobsWorkspace from '../../components/management/JobsWorkspace';

export default function JobsPage() { return <Suspense><ServerGate title="Job 360"><JobsWorkspace /></ServerGate></Suspense>; }
