'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../components/management/LiveOrPreview';
import JobsWorkspace from '../../components/management/JobsWorkspace';

const Preview = dynamic(() => import('../../components/preview/JobsPreview'), { ssr: false });
export default function JobsPage() { return <Suspense><LiveOrPreview title="Job 360" live={<JobsWorkspace />} preview={<Preview />} /></Suspense>; }
