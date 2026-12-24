'use client';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import OutsideWorkspace from '../../../components/outside/OutsideWorkspace';
import FloorWorkspace from '../../../components/production/FloorWorkspace';

export default function Page() { return <LiveOrPreview title="Printing" live={<OutsideWorkspace kind="PRINT" />} preview={<FloorWorkspace desk="printing" />} />; }
