'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import Shell from '../Shell';
import { Alert, Button, SkeletonTable } from '../ui';

/**
 * Shows the real screen when the ERP server answers. A copy of the site that runs without a server (preview hosting)
 * keeps its sample screen. A server that is set up but down shows an error, never sample figures.
 */
export default function LiveOrPreview({ title, live, preview }: { title: string; live: React.ReactNode; preview: React.ReactNode }) {
  const [mode, setMode] = useState<'wait' | 'live' | 'preview'>('wait');
  const [error, setError] = useState('');
  const check = () => { setError(''); api('/management/ping').then((r) => setMode(r?.ok === true ? 'live' : 'preview')).catch((e) => (/reachable|unauthor|forbidden/i.test(e.message) ? setError(e.message) : setMode('preview'))); };
  useEffect(check, []);
  if (mode === 'live') return <>{live}</>;
  if (mode === 'preview') return <>{preview}</>;
  return <Shell title={title}>{error ? <Alert tone="danger" action={<Button size="sm" onClick={check}>Retry</Button>}>{error}</Alert> : <SkeletonTable rows={8} />}</Shell>;
}
