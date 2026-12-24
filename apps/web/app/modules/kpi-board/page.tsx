'use client';
import dynamic from 'next/dynamic';
import KpiBoard from '../../../components/ie/KpiBoard';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/KpiBoardPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Factory KPI" live={<KpiBoard />} preview={<Preview />} />; }
