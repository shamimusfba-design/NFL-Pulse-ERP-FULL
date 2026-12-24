'use client';
import dynamic from 'next/dynamic';
import BulletinWorkspace from '../../../components/ie/BulletinWorkspace';
import LiveOrPreview from '../../../components/management/LiveOrPreview';

const Preview = dynamic(() => import('../../../components/preview/IeBulletinPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="IE Bulletin" live={<BulletinWorkspace />} preview={<Preview />} />; }
