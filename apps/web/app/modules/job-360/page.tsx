import { redirect } from 'next/navigation';

/** The old demo page. The real jobs are under Job 360. */
export default function Page() { redirect('/jobs'); }
