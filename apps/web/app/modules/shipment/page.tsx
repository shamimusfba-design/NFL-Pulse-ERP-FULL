'use client';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import PackingWorkspace from '../../../components/packing/PackingWorkspace';
import FloorWorkspace from '../../../components/production/FloorWorkspace';

export default function Page() { return <LiveOrPreview title="Shipment" live={<PackingWorkspace desk="shipment" />} preview={<FloorWorkspace desk="shipment" />} />; }
