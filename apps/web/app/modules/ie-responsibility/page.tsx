'use client';
import dynamic from 'next/dynamic';
import { DutyWorkspace } from '../../../components/ie/Registers';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/IeResponsibilityPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Responsible People" live={<DutyWorkspace />} preview={<Preview />} />; }
