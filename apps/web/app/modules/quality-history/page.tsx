'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import ReportsWorkspace from '../../../components/reports/ReportsWorkspace';

const Preview = dynamic(() => import('../../../components/preview/QualityHistoryPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Quality History" live={<ReportsWorkspace report="quality" title="Quality History" />} preview={<Preview />} />; }
