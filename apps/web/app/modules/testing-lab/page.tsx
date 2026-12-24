'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import { FabricCheckWorkspace } from '../../../components/fabric/DyeingWorkspace';

const Preview = dynamic(() => import('../../../components/preview/TestingLabPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Testing Lab" live={<FabricCheckWorkspace kind="testing-lab" />} preview={<Preview />} />; }
