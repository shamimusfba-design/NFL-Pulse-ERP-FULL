import { redirect } from 'next/navigation';

/** Old combined page. Yarn and knitting now have their own screens on the shared database. */
export default function YarnKnittingPage() { redirect('/modules/yarn-store'); }
