export { Buffer } from 'buffer';
/** What the API reads from its surroundings. Nothing here is a secret: the demo signs in to a database in the same browser. */
import { ACCESS_SECRET } from './token';
export const process = { env: { JWT_ACCESS_SECRET: ACCESS_SECRET, JWT_REFRESH_SECRET: 'demo-refresh', API_PUBLIC_URL: '' } as Record<string, string>, cwd: () => '/' };
/** Browsers have this only on isolated pages; the database client just checks values against it. */
export const SharedArrayBuffer = (globalThis as any).SharedArrayBuffer ?? class SharedArrayBuffer {};
