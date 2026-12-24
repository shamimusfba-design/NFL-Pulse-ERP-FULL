'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import FabricReport from '../../../components/reports/FabricReport';

const Preview = dynamic(() => import('../../../components/preview/DyeingReportPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Dyeing Report" live={<FabricReport kind="dyeing" />} preview={<Preview />} />; }
