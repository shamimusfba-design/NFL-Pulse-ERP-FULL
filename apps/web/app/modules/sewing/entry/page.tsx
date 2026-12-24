'use client';
import { Suspense } from 'react';
import SewingWorkspace from '../../../../components/sewing/SewingWorkspace';

export default function Page() { return <Suspense><SewingWorkspace tab="hours" /></Suspense>; }
