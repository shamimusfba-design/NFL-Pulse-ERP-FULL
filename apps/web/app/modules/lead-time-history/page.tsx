'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import ReportsWorkspace from '../../../components/reports/ReportsWorkspace';

const Preview = dynamic(() => import('../../../components/preview/LeadTimePreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Lead Time" live={<ReportsWorkspace report="lead-time" title="Lead Time" />} preview={<Preview />} />; }
