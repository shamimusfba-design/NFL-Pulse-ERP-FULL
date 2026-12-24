'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import MerchDashboard from '../../../components/merch/MerchDashboard';

const Preview = dynamic(() => import('../../../components/preview/MerchOverviewPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Merchandising" live={<MerchDashboard />} preview={<Preview />} />; }
