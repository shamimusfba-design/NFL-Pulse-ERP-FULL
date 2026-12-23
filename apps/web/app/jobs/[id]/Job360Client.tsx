'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import JobView from '../../../components/management/JobView';

const Preview = dynamic(() => import('../../../components/preview/JobsPreview').then((m) => m.Job360Content), { ssr: false });
export function Job360Client({ initialJobId }: { initialJobId?: string }) { return <LiveOrPreview title="Job 360" live={<JobView jobNo={initialJobId || ''} />} preview={<Preview initialJobId={initialJobId} />} />; }
