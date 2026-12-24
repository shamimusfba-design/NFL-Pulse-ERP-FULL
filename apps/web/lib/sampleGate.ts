import { NextResponse } from 'next/server';
import { NEST_API_URL, NEST_CONFIGURED } from './nest';

/**
 * The sample data in the web app holds jobs of many buyers. While the ERP server runs, only signed-in staff may read it.
 * Returns the refusal, or null when the sample data may be shown (also when no server is set or running: preview).
 */
export async function refuseSample(authorization: string | null) {
  let res: Response;
  try {
    res = await fetch(`${NEST_API_URL}/auth/me`, { headers: authorization ? { authorization } : {}, cache: 'no-store' });
  } catch {
    return NEST_CONFIGURED ? NextResponse.json({ message: 'The ERP server is not reachable.' }, { status: 503 }) : null;
  }
  const roles = res.ok ? (await res.json().catch(() => null))?.user?.roles : null;
  if (!Array.isArray(roles)) return NextResponse.json({ message: 'Sign in first' }, { status: 401 });
  return roles.includes('BUYER') ? NextResponse.json({ message: 'A buyer login can only read its own orders' }, { status: 403 }) : null;
}
