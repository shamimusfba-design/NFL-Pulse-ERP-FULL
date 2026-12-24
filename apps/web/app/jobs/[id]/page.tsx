import { Job360Client } from './Job360Client';

/** Jobs live in the database, so one prepared file serves every job, see lib/useAddress.ts. */
export function generateStaticParams() { return [{ id: '_' }]; }

export default function JobDetailPage() { return <Job360Client />; }
