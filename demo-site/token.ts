// Sign-in of the demo, without the database, so that signing in is quick on any device. A token only has to look right to the
// API: it opens a database in the same browser. The password is looked at in sw.ts.
import { sha256 } from './node-shims';

export const ACCESS_SECRET = 'demo';
export interface DemoUser { id: string; email: string; name: string; roles: string[] }

export function sign(payload: object, secret: string, seconds: number) {
  const body = btoa(unescape(encodeURIComponent(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + seconds }))));
  return `demo.${body}.${sha256(secret + body)}`;
}
export function decode(token: string) {
  try { return JSON.parse(decodeURIComponent(escape(atob(token.split('.')[1])))); } catch { return null; }
}
/** The payload, or null when the token is not ours or has run out. */
export function verify(token: string, secret: string) {
  const payload = decode(token), [, body, mark] = String(token).split('.');
  return payload && mark === sha256(secret + body) && payload.exp * 1000 > Date.now() ? payload : null;
}

/** The same answer as AuthService.issue(). The refresh token names the person, so it also works after a new release. */
export const session = (user: DemoUser) => ({
  accessToken: sign({ sub: user.id, email: user.email, name: user.name, roles: user.roles }, ACCESS_SECRET, 900),
  refreshToken: sign({ email: user.email, type: 'refresh' }, ACCESS_SECRET, 90 * 86400),
  user,
});
