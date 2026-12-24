'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import { FabricCheckWorkspace } from '../../../components/fabric/DyeingWorkspace';

const Preview = dynamic(() => import('../../../components/preview/DyeingLabPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Dyeing Lab" live={<FabricCheckWorkspace kind="dyeing-lab" />} preview={<Preview />} />; }
