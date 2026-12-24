'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import SampleWorkspace from '../../../components/sample/SampleWorkspace';

const Preview = dynamic(() => import('../../../components/preview/SampleRoomPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Sample Room" live={<SampleWorkspace title="Sample Room" view="room" />} preview={<Preview />} />; }
