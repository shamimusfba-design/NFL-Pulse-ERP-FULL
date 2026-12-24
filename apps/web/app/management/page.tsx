'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../components/management/LiveOrPreview';
import ManagementWorkspace from '../../components/management/ManagementWorkspace';

const Preview = dynamic(() => import('../../components/preview/ManagementPreview'), { ssr: false });
export default function ManagementPage() { return <Suspense><LiveOrPreview title="Management Dashboard" live={<ManagementWorkspace title="Management Dashboard" />} preview={<Preview />} /></Suspense>; }
