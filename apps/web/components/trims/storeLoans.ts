import { api } from '../../lib/api';
import { loanRows, type LoanRow } from '../../lib/trims-loans';
import { applyDelta } from '../../lib/trims-sync';
import { transact } from './browserStore';

/** The open loans between jobs, for a page outside the Trims Store. Where the store works without a server they come from this browser. */
export async function storeLoans(today: string): Promise<LoanRow[]> {
  const data = await api('/trims/loans')
    .then((d) => applyDelta(null, { revision: 1, canWrite: false, full: true, deletedJobIds: [], racks: [], gatePasses: [], movements: [], jobs: d.jobs, loans: d.loans }))
    .catch(() => transact(null).catch(() => null));
  return data ? loanRows(data, today).filter((r) => r.state === 'OPEN') : [];
}
