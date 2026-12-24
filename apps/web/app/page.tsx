'use client';
import { Suspense } from 'react';
import ServerGate from '../components/ServerGate';
import ManagementWorkspace from '../components/management/ManagementWorkspace';

export default function HomePage() { return <Suspense><ServerGate title="Executive Dashboard"><ManagementWorkspace title="Executive Dashboard" /></ServerGate></Suspense>; }
