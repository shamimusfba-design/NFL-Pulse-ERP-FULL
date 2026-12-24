export function attendanceProblem(r: { onRoll: number; present: number; leave: number }) { return r.present + r.leave > r.onRoll ? `present and leave (${r.present + r.leave}) are more than the roll (${r.onRoll})` : null; }
export const WARN_DAYS = 60;
/** A licence needs attention 60 days before it ends. */
export function expiryState(expiresOn: string | null, today: string): { daysLeft: number | null; state: 'NONE' | 'VALID' | 'SOON' | 'EXPIRED' } {
  if (!expiresOn) return { daysLeft: null, state: 'NONE' };
  const daysLeft = Math.round((Date.parse(expiresOn) - Date.parse(today)) / 864e5);
  return { daysLeft, state: daysLeft < 0 ? 'EXPIRED' : daysLeft <= WARN_DAYS ? 'SOON' : 'VALID' };
}
