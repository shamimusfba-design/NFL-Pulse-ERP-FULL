'use client';

import { useEffect, useState } from 'react';
import Shell from '../../components/Shell';
import { loadDisplay } from '../../lib/settings';

/**
 * NFL Live is a separate software with its own repository, sign-in and database. The ERP shows the published site itself,
 * never a copy of it, so every release of NFL Live is here at once.
 */
const NFL_LIVE = 'https://nfllive.web.app/';

export default function Page() {
  // Opens in the Day or Night mode of the ERP. A later change is left to NFL Live's own switch: a reload would lose a half-filled entry.
  const [src, setSrc] = useState('');
  useEffect(() => { setSrc(`${NFL_LIVE}?theme=${loadDisplay().theme}`); }, []);
  return (
    <Shell title="NFL Live">
      <div className="live-frame">{src && <iframe src={src} title="NFL Live" allow="fullscreen; screen-wake-lock; clipboard-write; autoplay" />}</div>
    </Shell>
  );
}
