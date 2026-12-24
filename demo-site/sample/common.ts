import type { PrismaClient } from '../generated/client';

const TODAY = Date.parse(new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10)); // Dhaka
/** Day n days from today, as YYYY-MM-DD. */
export const day = (n = 0) => new Date(TODAY + n * 86400e3).toISOString().slice(0, 10);
export const date = (n = 0) => new Date(TODAY + n * 86400e3);
/** Always the same "random" number from 0 to 1 for the same input, so two builds give the same sample. */
export const rnd = (...seed: number[]) => { const x = Math.sin(seed.reduce((a, b) => a * 31 + b + 1, 7)) * 43758.5453; return x - Math.floor(x); };
export const pick = <T>(list: readonly T[], i: number) => list[i % list.length];

export interface Job { styleId: string; jobNo: string; styleNo: string; buyer: string; merch: string; qty: number; progress: number; colors: Array<{ color: string; qty: number }>; ship: number; print: boolean; emb: boolean; line: { id: string; name: string; floor: string } | null; smv: number; people: number }
export interface Ctx { prisma: PrismaClient; admin: { id: string; name: string }; jobs: Job[]; api: (method: string, path: string, body?: unknown) => Promise<any> }
