'use client';
import dynamic from 'next/dynamic';
import CuttingPlanWorkspace from '../../../components/cutting/CuttingPlanWorkspace';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/CuttingPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Cutting Plan" live={<CuttingPlanWorkspace />} preview={<Preview />} />; }
