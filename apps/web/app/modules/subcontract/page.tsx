'use client';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import SubcontractWorkspace from '../../../components/subcontract/SubcontractWorkspace';

const Preview = dynamic(() => import('../../../components/preview/SubcontractPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Sub-contract" live={<SubcontractWorkspace />} preview={<Preview />} />; }
