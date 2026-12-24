// Browser stand-ins for the Node modules that apps/api uses: crypto, fs, path.
import { sha256 as hash } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';

export const sha256 = (data: string | Uint8Array) => bytesToHex(hash(typeof data === 'string' ? new TextEncoder().encode(data) : data));
export const randomUUID = () => crypto.randomUUID();
export const randomInt = (max: number) => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * max);
export function createHash(kind: string) {
  if (kind !== 'sha256') throw new Error(`createHash(${kind}) is not in the demo`);
  const h = hash.create();
  const self = { update(data: string | Uint8Array) { h.update(typeof data === 'string' ? new TextEncoder().encode(data) : data); return self; }, digest: () => bytesToHex(h.digest()) };
  return self;
}

/** Uploaded files. server.ts fills this at the start and stores what is added. */
export const files = new Map<string, Uint8Array>();
export const onFile: { changed?: (path: string, data: Uint8Array | null) => void } = {};
/** Only for the password list of a real installation; the demo has none. */
export const appendFileSync = () => { throw new Error('No password file in the demo'); };
export const mkdirSync = () => undefined;
export const writeFileSync = (path: string, data: Uint8Array) => { files.set(path, new Uint8Array(data)); onFile.changed?.(path, data); };
export const unlinkSync = (path: string) => { files.delete(path); onFile.changed?.(path, null); };

export const join = (...parts: string[]) => parts.join('/').replace(/\/+/g, '/');
export const resolve = join;
export const extname = (name: string) => /\.[^./]+$/.exec(name.replace(/^\.+/, ''))?.[0] ?? '';
