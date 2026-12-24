'use client';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import OutsideWorkspace from '../../../components/outside/OutsideWorkspace';
import FloorWorkspace from '../../../components/production/FloorWorkspace';

export default function Page() { return <LiveOrPreview title="Embroidery" live={<OutsideWorkspace kind="EMB" />} preview={<FloorWorkspace desk="embroidery" />} />; }
