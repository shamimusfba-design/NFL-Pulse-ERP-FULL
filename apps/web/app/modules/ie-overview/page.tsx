'use client';
import dynamic from 'next/dynamic';
import IeWorkspace from '../../../components/ie/IeWorkspace';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/IeOverviewPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Lines &amp; Targets" live={<IeWorkspace tab="lines" />} preview={<Preview />} />; }
