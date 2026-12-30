// The Trims Store kept in this browser's IndexedDB: used only where the ERP runs without its server (the online preview).
// Every change is one read-change-write transaction, so two open windows never overwrite each other.
import { api } from '../../lib/api';
import { demoMode } from '../../lib/demo-mode';
import { arrive, type ApprovedList } from '../../lib/trims-arrival';
import { demoStore } from '../../lib/trims-demo';
import { allocateJobs, defaultRacks, localDay, migrateV13Jobs, tidyStore, withBoardLayout, type StoreData, type TrimsJob } from '../../lib/trims-store';

const DB = 'nfl-trims-store';
const STORE = 'kv';
/** With Demo mode off the store has its own place in this browser and starts empty, so the two never mix. */
const KEY = () => (demoMode() === 'off' ? 'data-off' : 'data');
export const CHANNEL = 'nfl-trims-store';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs `change` on the newest saved data and stores the result; without `change` it only reads. */
export async function transact(initial: StoreData | null, change?: (d: StoreData) => StoreData): Promise<StoreData | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, change ? 'readwrite' : 'readonly');
      const store = tx.objectStore(STORE);
      const key = KEY(), read = store.get(key);
      let result: StoreData | null = null;
      let failure: unknown = null;
      read.onsuccess = () => {
        result = read.result ? tidyStore(withBoardLayout(read.result as StoreData)) : initial;
        if (!change || !result) return;
        try {
          const next = change(result);
          if (next !== result) store.put(next, key);
          result = next;
        } catch (err) {
          failure = err;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

function readLocal<T>(key: string): T[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(v) && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The store's own workbook. It has no rack column, so its shelves are only suggested. */
export async function workbookData(): Promise<StoreData> {
  const jobs = (await import('../../data/trims-consolidated-default.json')).default.jobs as TrimsJob[];
  const racks = defaultRacks();
  const store = tidyStore({ jobs, racks, gatePasses: [], movements: [] });
  return { ...store, jobs: allocateJobs(store.jobs, racks) };
}

/** First start on this browser: data saved by the previous release, else the store's own workbook. */
export async function firstData(): Promise<StoreData> {
  if (demoMode() === 'off') return tidyStore({ jobs: [], racks: defaultRacks(), gatePasses: [], movements: [] });
  const base = await workbookData();
  const oldJobs = readLocal<TrimsJob>('nfl_trims_checklists_v13');
  return oldJobs ? tidyStore({ ...base, jobs: allocateJobs(migrateV13Jobs(oldJobs, base.jobs), base.racks) }) : base;
}

/** The store as a page opens it. In Demo mode the goods of the days since the last visit come in and go out first. */
export async function openStore(): Promise<StoreData> {
  const saved = await transact(null), today = localDay();
  if (demoMode() !== 'on') return saved ?? firstData();
  if (saved?.demoDay === today) return saved;
  return (await transact(saved ?? (await firstData()), (d) => demoStore(d, today)))!;
}

/** What a person entered in this browser before the store moved to the server; null when there is nothing. */
export async function browserData(): Promise<StoreData | null> {
  const saved = await transact(null).catch(() => null);
  return saved ?? (readLocal('nfl_trims_checklists_v13') ? firstData() : null);
}

/** An approved checklist goes into the store of this browser, where the ERP runs without a server for the store. */
export async function arriveInBrowser(list: ApprovedList, today: string): Promise<boolean> {
  const none = await api('/trims/changes?since=0').then(() => false, (e) => (e as { status?: number }).status === 404);
  if (!none) return false;
  await transact((await transact(null)) ?? (await firstData()), (d) => arrive(d, list, today));
  const channel = new BroadcastChannel(CHANNEL); channel.postMessage('changed'); channel.close();
  return true;
}
