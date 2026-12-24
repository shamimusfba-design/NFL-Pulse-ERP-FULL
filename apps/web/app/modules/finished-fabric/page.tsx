'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import FabricReport from '../../../components/reports/FabricReport';

const Preview = dynamic(() => import('../../../components/preview/FinishedReportPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Finished Fabric Report" live={<FabricReport kind="finished" />} preview={<Preview />} />; }
