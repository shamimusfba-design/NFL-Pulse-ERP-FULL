'use client';
import { Suspense } from 'react';
import dynamic from 'next/dynamic';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import SewingBoard from '../../../components/sewing/SewingBoard';

const Preview = dynamic(() => import('../../../components/preview/SewingPreview'), { ssr: false });
export default function Page() { return <LiveOrPreview title="Sewing Lines" live={<Suspense><SewingBoard /></Suspense>} preview={<Preview />} />; }
