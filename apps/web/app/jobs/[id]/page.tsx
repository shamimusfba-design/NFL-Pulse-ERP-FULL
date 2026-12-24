import React, { Suspense } from 'react';
import { SkeletonTable } from '../../../components/ui';
import { Job360Client } from './Job360Client';

/** Jobs live in the database, so no job page is made at build time. On a site that only serves files, the app itself opens the page of the job in the address. */
export function generateStaticParams() { return []; }

export default async function JobDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let jobNo = id;
  try { jobNo = decodeURIComponent(id); } catch {}
  return <Suspense fallback={<SkeletonTable rows={8} />}><Job360Client initialJobId={jobNo} /></Suspense>;
}
