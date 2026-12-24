'use client';
import dynamic from 'next/dynamic';
import { SkillWorkspace } from '../../../components/ie/Registers';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/IeSkillMatrixPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Skill Matrix" live={<SkillWorkspace />} preview={<Preview />} />; }
