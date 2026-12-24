'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../../components/management/LiveOrPreview';
import LinePlanWorkspace from '../../../../components/sewing/LinePlanWorkspace';

const Preview = dynamic(() => import('../../../../components/preview/LinePlanPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Line Plan & Shipment Follow-up" live={<LinePlanWorkspace />} preview={<Preview />} />; }
