/** The newest of some times, as text for a paper's "last update"; null when none is known. */
export function lastOf(...times: (Date | null | undefined)[]): string | null {
  const last = Math.max(...times.map((t) => (t ? t.getTime() : 0)), 0);
  return last ? new Date(last).toISOString() : null;
}
