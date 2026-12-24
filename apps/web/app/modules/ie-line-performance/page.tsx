'use client';
import dynamic from 'next/dynamic';
import IeWorkspace from '../../../components/ie/IeWorkspace';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/IeLinePerformancePreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Lines &amp; Targets" live={<IeWorkspace tab="days" />} preview={<Preview />} />; }
