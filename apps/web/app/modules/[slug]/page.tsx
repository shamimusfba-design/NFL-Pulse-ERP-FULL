import { notFound, redirect } from 'next/navigation';

/** Module addresses without a page of their own, from old links. Anything else does not exist. */
const MOVED: Record<string, string> = {
  lab: '/modules/testing-lab',
  administration: '/modules/admin-access', 'dyeing-machine-loading': '/modules/dyeing/entry', 'fabric-finishing': '/modules/dyeing/entry', 'floor-display': '/floor-display', 'garment-quality': '/quality', quality: '/quality', management: '/management',
  merchandising: '/modules/order-tracking?view=list', 'sample-merchandising': '/merchandising-sample', 'sample-cad-technical': '/modules/sample-room',
};
export default async function ModulePage({ params }: { params: Promise<{ slug: string }> }) {
  const to = MOVED[(await params).slug];
  if (to) redirect(to);
  notFound();
}
