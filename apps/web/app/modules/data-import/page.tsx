'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import ImportWorkspace from '../../../components/imports/ImportWorkspace';

const Preview = dynamic(() => import('../../../components/preview/DataImportPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Excel Import" live={<ImportWorkspace />} preview={<Preview />} />; }
