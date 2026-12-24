'use client';
import dynamic from 'next/dynamic';
import { KaizenWorkspace } from '../../../components/ie/Registers';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/KaizenPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Kaizen" live={<KaizenWorkspace />} preview={<Preview />} />; }
