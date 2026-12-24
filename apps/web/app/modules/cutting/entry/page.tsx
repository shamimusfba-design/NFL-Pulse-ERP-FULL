'use client';
import dynamic from 'next/dynamic';
import CuttingWorkspace from '../../../../components/cutting/CuttingWorkspace';
import LiveOrPreview from '../../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../../components/preview/CuttingPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Cutting & Input" live={<CuttingWorkspace tab="jobs" />} preview={<Preview />} />; }
