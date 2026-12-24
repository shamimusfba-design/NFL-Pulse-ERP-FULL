'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import ImportCentre from '../../../components/reports/ImportCentre';

const Preview = dynamic(() => import('../../../components/preview/DataImportPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Excel Import" live={<ImportCentre />} preview={<Preview />} />; }
