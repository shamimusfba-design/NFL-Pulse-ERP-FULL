/** One answer for everything that goes wrong: { statusCode, error, message, details? }. The message is a sentence the user can read. */
export interface ErrorBody { statusCode: number; error: string; message: string; details?: string[]; [extra: string]: unknown }

const NAMES: Record<number, string> = { 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 413: 'Payload Too Large', 422: 'Unprocessable Entity', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' };
const body = (statusCode: number, message: string, details?: string[]): ErrorBody => ({ statusCode, error: NAMES[statusCode] || 'Error', message, ...(details?.length ? { details } : {}) });
/** "orderQty must not be less than 1" and "lines.0.orderQty must …" become words. */
const words = (s: string) => { const t = s.replace(/^(?:\w+\.(?:\d+\.)?)*(\w+)(?= )/, (_, k: string) => k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()); return t.charAt(0).toUpperCase() + t.slice(1); };

/** What the database says, for the errors a user can cause or repair. */
const DATABASE: Record<string, [number, string]> = {
  P2002: [409, 'This is already saved. Open the existing entry instead.'],
  P2003: [409, 'Other entries use this, so it cannot be changed or removed.'],
  P2014: [409, 'Other entries use this, so it cannot be changed or removed.'],
  P2025: [404, 'This entry was not found. It may have been removed by someone else.'],
  P2000: [400, 'One of the values is too long.'],
  P2028: [503, 'The server is busy. Try again.'],
  P2024: [503, 'The server is busy. Try again.'],
  P2034: [409, 'Someone else saved this at the same moment. Try again.'],
  P1001: [503, 'The database does not answer. Try again in a minute.'],
  P1002: [503, 'The database does not answer. Try again in a minute.'],
  P1017: [503, 'The database does not answer. Try again in a minute.'],
};

/** `reference` is given to the user only for an error nobody foresaw: the same code stands in the server's log. */
export function errorBody(e: any, reference: string): { body: ErrorBody; unexpected: boolean } {
  if (typeof e?.getStatus === 'function') {
    const status: number = e.getStatus(), said = e.getResponse();
    if (typeof said === 'string') return { body: body(status, said), unexpected: false };
    const { statusCode: _s, message, error, ...extra } = said || {};
    if (Array.isArray(message)) return { body: { ...extra, ...body(status, message.map(words).join('. ')) }, unexpected: false };
    return { body: { ...extra, ...body(status, String(message || error || NAMES[status] || 'Error')) }, unexpected: false };
  }
  const known = DATABASE[e?.code ?? e?.errorCode];
  if (known) return { body: body(...known), unexpected: known[0] === 503 };
  // Express: a body that is no JSON or is too large
  if (e?.type === 'entity.too.large') return { body: body(413, 'This is too large to save at once.'), unexpected: false };
  if (e?.expose && e.status >= 400 && e.status < 500) return { body: body(e.status, 'The request could not be read.'), unexpected: false };
  return { body: { ...body(500, `Something went wrong on the server. Reference ${reference}`), reference }, unexpected: true };
}
