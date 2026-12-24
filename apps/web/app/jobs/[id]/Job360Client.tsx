'use client';
import ServerGate from '../../../components/ServerGate';
import JobView from '../../../components/management/JobView';
import { SkeletonTable } from '../../../components/ui';
import useAddress from '../../../lib/useAddress';

export function Job360Client() {
  const [jobNo] = useAddress(1);
  return <ServerGate title="Job 360">{jobNo ? <JobView jobNo={jobNo} /> : <SkeletonTable rows={8} />}</ServerGate>;
}
