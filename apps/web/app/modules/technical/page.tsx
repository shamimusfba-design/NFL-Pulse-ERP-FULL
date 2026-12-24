'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import TechnicalWorkspace from '../../../components/technical/TechnicalWorkspace';

const Preview = dynamic(() => import('../../../components/preview/TechnicalPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Technical" live={<TechnicalWorkspace />} preview={<Preview />} />; }
