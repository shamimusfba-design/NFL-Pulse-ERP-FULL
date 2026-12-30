import { isWrite, tellSaved } from './fresh';

const API = '/api';

export function getToken() {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('nfl_access_token') || '';
}

const SESSION_KEYS = ['nfl_access_token', 'nfl_refresh_token', 'nfl_user', 'nos_active_persona', 'nos-active-persona-id', 'nos-user-role', 'nos-display', 'nos-lists', 'nos-colours'];

let refreshing: Promise<boolean> | null = null;
/** Gets a new access token with the refresh token. Parallel callers share one request, because each refresh token works once. */
export function refreshSession(): Promise<boolean> {
  if (refreshing) return refreshing;
  const used = localStorage.getItem('nfl_refresh_token');
  if (!used) return Promise.resolve(false);
  refreshing = (async () => {
    try {
      const res = await fetch(`${API}/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: used }), cache: 'no-store' });
      const data = res.ok ? await res.json() : null;
      if (data?.accessToken) {
        localStorage.setItem('nfl_access_token', data.accessToken);
        localStorage.setItem('nfl_refresh_token', data.refreshToken);
        return true;
      }
      // Another tab may have used this token first and stored the new pair.
      return localStorage.getItem('nfl_refresh_token') !== used;
    } catch {
      return false;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/** Set at logout: NFL Live keeps its own sign-in in this browser, and the next user must not work under it. */
export const NFL_LIVE_SIGN_OUT = 'nos-nfl-live-sign-out';

/** Set at logout, gone at the next sign-in: whoever signs in next starts at their own page, not where the last person was (demo-site/page.js). */
export const SIGNED_OUT = 'nos-signed-out';

export async function signOut() {
  const refreshToken = localStorage.getItem('nfl_refresh_token');
  if (refreshToken) await fetch(`${API}/auth/logout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken }) }).catch(() => {});
  SESSION_KEYS.forEach((k) => localStorage.removeItem(k));
  localStorage.setItem(NFL_LIVE_SIGN_OUT, '1');
  localStorage.setItem(SIGNED_OUT, '1');
  window.location.href = '/login';
}

export async function api(path: string, init: RequestInit = {}) {
  const send = () => {
    const headers = new Headers(init.headers || {});
    if (!(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    const token = getToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(`${API}${path}`, { ...init, headers, cache: 'no-store' });
  };

  let res = await send();
  if (res.status === 401 && typeof window !== 'undefined' && !path.startsWith('/auth/login')) {
    if (await refreshSession()) res = await send();
    if (res.status === 401 && window.location.pathname !== '/login') {
      localStorage.removeItem('nfl_access_token');
      window.location.href = '/login';
    }
  }

  const rawText = await res.text().catch(() => '');
  let data: any = {};
  if (rawText && rawText.trim().length > 0) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = { message: rawText };
    }
  }

  if (!res.ok) {
    const details = Array.isArray(data?.details) ? data.details.filter((d: unknown) => d !== data.message).map((d: unknown) => ` ${d}`).join('') : '';
    throw Object.assign(new Error(`${data?.message || data?.error || `Request failed: ${res.status}`}${details}`), { status: res.status, data });
  }

  // Static hosting answers every address with a web page: nothing was read or saved.
  if (/^\s*<(!doctype|html)/i.test(rawText)) {
    throw Object.assign(new Error(`The ERP server is not connected.${init.method && init.method !== 'GET' ? ' Nothing was saved.' : ''}`), { status: 404 }); // the Trims Store goes to its browser copy on 404
  }

  if (isWrite(path, init.method)) tellSaved();
  return data;
}
