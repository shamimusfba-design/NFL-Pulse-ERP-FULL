'use client';
import React, { useEffect, useState } from 'react';
import { Database, FileSpreadsheet } from 'lucide-react';
import { Alert, Button, Card } from '../ui';
import { fmtNum } from '../../lib/format';
import type { StoreData } from '../../lib/trims-store';
import { browserData, workbookData } from './browserStore';
import type { Update } from './shared';

/** Shown once, while the database has no Trims Store: brings in what this computer has, or the store workbook. */
export default function StartStore({ canWrite, update }: { canWrite: boolean; update: Update }) {
  const [mine, setMine] = useState<StoreData | null>(null);
  const [book, setBook] = useState<StoreData | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!canWrite) return;
    void browserData().then(setMine);
    void workbookData().then(setBook);
  }, [canWrite]);
  const start = async (data: StoreData) => { setBusy(true); await update(() => data, 'RESTORE'); setBusy(false); };

  if (!canWrite) return <Alert tone="info">No trims data yet.</Alert>;
  return (
    <div data-nos>
      <Card title="Start the Trims Store">
        <div className="ts-start">
          {mine && <Button variant="primary" disabled={busy} onClick={() => start(mine)}><Database size={15} />Use the data on this computer: {fmtNum(mine.jobs.length)} jobs, {fmtNum(mine.movements.length)} stock movements</Button>}
          {book && <Button variant={mine ? undefined : 'primary'} disabled={busy} onClick={() => start(book)}><FileSpreadsheet size={15} />Load the store workbook: {fmtNum(book.jobs.length)} jobs</Button>}
        </div>
      </Card>
    </div>
  );
}
