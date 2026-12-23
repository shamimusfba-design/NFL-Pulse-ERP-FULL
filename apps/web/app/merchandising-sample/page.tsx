'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../components/management/LiveOrPreview';
import SampleWorkspace from '../../components/sample/SampleWorkspace';

const Preview = dynamic(() => import('../../components/preview/SamplePreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Sample Merchandising" live={<SampleWorkspace title="Sample Merchandising" view="styles" />} preview={<Preview />} />; }
