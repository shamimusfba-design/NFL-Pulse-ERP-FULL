'use client';
// Saves the Trims Store in this browser's IndexedDB. Every change is one read-change-write transaction, so two open
// windows (the store desk and the TV) never overwrite each other, and each hears about the other's changes.
import { useCallback, useEffect, useRef, useState } from 'react';
import { allocateJobs, defaultRacks, migrateV13Jobs, migrateV13Racks, type StoreData, type TrimsJob } from '../../lib/trims-store';

const DB = 'nfl-trims-store';
const STORE = 'kv';
const KEY = 'data';
const CHANNEL = 'nfl-trims-store';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Runs `change` on the newest saved data and stores the result; without `change` it only reads. */
async function transact(initial: StoreData | null, change?: (d: StoreData) => StoreData): Promise<StoreData | null> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, change ? 'readwrite' : 'readonly');
      const store = tx.objectStore(STORE);
      const read = store.get(KEY);
      let result: StoreData | null = null;
      let failure: unknown = null;
      read.onsuccess = () => {
        result = (read.result as StoreData | undefined) ?? initial;
        if (!change || !result) return;
        try {
          const next = change(result);
          if (next !== result) store.put(next, KEY);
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

async function workbookData(): Promise<StoreData> {
  const jobs = (await import('../../data/trims-consolidated-default.json')).default.jobs as TrimsJob[];
  return { jobs, racks: defaultRacks(), gatePasses: [], movements: [] };
}

/** First start on this browser: data saved by the previous release, else the store's own workbook. */
async function firstData(): Promise<StoreData> {
  const base = await workbookData();
  const oldRacks = readLocal<Parameters<typeof migrateV13Racks>[0][number]>('nfl_trims_racks_v13');
  const oldJobs = readLocal<TrimsJob>('nfl_trims_checklists_v13');
  const racks = oldRacks ? migrateV13Racks(oldRacks) : base.racks;
  return { ...base, racks, jobs: oldJobs ? allocateJobs(migrateV13Jobs(oldJobs, base.jobs), racks) : base.jobs };
}

export interface TrimsStore {
  data: StoreData | null;
  /** Set while changes cannot be stored in this browser. */
  saveError: boolean;
  /** Applies a change to the newest data. Resolves to false when it could not be saved. */
  update: (change: (d: StoreData) => StoreData) => Promise<boolean>;
}

export function useTrimsStore(): TrimsStore {
  const [data, setData] = useState<StoreData | null>(null);
  const [saveError, setSaveError] = useState(false);
  const initial = useRef<StoreData | null>(null);
  const saves = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const before = saves.current;
        const saved = await transact(null);
        if (saves.current !== before) return void load(); // a save finished meanwhile; this read may be older
        // Also kept as the starting point should the saved data be cleared while this window is open.
        initial.current = saved ?? initial.current ?? (await firstData());
        if (alive) setData(initial.current);
      } catch {
        if (!alive) return;
        setSaveError(true);
        initial.current ??= await firstData().catch(() => null);
        setData((d) => d ?? initial.current);
      }
    };
    void load();
    // Ask the browser not to clear the store's data when the disk runs low.
    void navigator.storage?.persist?.().catch(() => undefined);
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = () => void load();
    }
    return () => {
      alive = false;
      channel.current?.close();
    };
  }, []);

  const update = useCallback(async (change: (d: StoreData) => StoreData) => {
    try {
      const next = await transact(initial.current ?? (await firstData()), change);
      if (!next) throw new Error('No store data to change');
      saves.current++;
      initial.current = next;
      setSaveError(false);
      setData(next);
      channel.current?.postMessage('changed');
      return true;
    } catch {
      setSaveError(true);
      return false;
    }
  }, []);

  return { data, saveError, update };
}
