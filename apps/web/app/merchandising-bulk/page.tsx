import { redirect } from 'next/navigation';

/** The Bulk Follow-up sheet is the Job list of Order Tracking since 27 December 2026. Old links land there. */
export default function Page() { redirect('/modules/order-tracking?view=list'); }
