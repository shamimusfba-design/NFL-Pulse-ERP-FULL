'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../components/management/LiveOrPreview';
import MerchWorkspace from '../../components/merch/MerchWorkspace';

const Preview = dynamic(() => import('../../components/preview/MerchBulkPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Bulk Merchandising" live={<MerchWorkspace />} preview={<Preview />} />; }
