'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../components/management/LiveOrPreview';
import ManagementWorkspace from '../components/management/ManagementWorkspace';

const Preview = dynamic(() => import('../components/preview/HomePreview'), { ssr: false });
export default function HomePage() { return <Suspense><LiveOrPreview title="Executive Dashboard" live={<ManagementWorkspace title="Executive Dashboard" />} preview={<Preview />} /></Suspense>; }
