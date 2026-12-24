'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import CapacityWorkspace from '../../../components/planning/CapacityWorkspace';

const Preview = dynamic(() => import('../../../components/preview/CapacityPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Capacity Plan" live={<CapacityWorkspace />} preview={<Preview />} />; }
