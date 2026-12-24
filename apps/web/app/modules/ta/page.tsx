'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import TnaWorkspace from '../../../components/planning/TnaWorkspace';

const Preview = dynamic(() => import('../../../components/preview/TaPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="T&amp;A Plan" live={<TnaWorkspace />} preview={<Preview />} />; }
