'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../lib/api';
import Shell from './Shell';
import { Alert, Button, SkeletonTable } from './ui';

/** Shows the screen when the ERP server answers. A server that does not answer shows one error with Retry, never other figures. */
export default function ServerGate({ title, children }: { title: string; children: React.ReactNode }) {
  const [live, setLive] = useState(false);
  const [error, setError] = useState('');
  const check = () => {
    setError('');
    api('/management/ping')
      .then((r) => (r?.ok === true ? setLive(true) : setError('The ERP server is not connected.')))
      .catch((e) => setError(e.message || 'The ERP server is not connected.'));
  };
  useEffect(check, []);
  if (live) return <>{children}</>;
  return <Shell title={title}>{error ? <Alert tone="danger" action={<Button size="sm" onClick={check}>Retry</Button>}>{error}</Alert> : <SkeletonTable rows={8} />}</Shell>;
}
