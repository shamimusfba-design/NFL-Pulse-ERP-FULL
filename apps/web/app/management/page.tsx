'use client';
import { Suspense } from 'react';
import ServerGate from '../../components/ServerGate';
import ManagementWorkspace from '../../components/management/ManagementWorkspace';

export default function ManagementPage() { return <Suspense><ServerGate title="Management Dashboard"><ManagementWorkspace title="Management Dashboard" /></ServerGate></Suspense>; }
