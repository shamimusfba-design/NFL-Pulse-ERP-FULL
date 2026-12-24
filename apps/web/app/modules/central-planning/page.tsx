'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import PlanningBoard from '../../../components/planning/PlanningBoard';

/** A copy of the site without a server has no board: it opens the approvals. */
function ToApprovals() { const router = useRouter(); useEffect(() => { router.replace('/modules/planning-approvals'); }, [router]); return null; }
export default function Page() { return <LiveOrPreview title="Planning Board" live={<PlanningBoard />} preview={<ToApprovals />} />; }
