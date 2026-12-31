import type { Collection, Doc } from './live.rules';

/** Where the records come from. Tests give their own. */
export interface LiveSource {
  /** Records whose `field` is later than `after`, oldest first. */
  changed(collection: Collection, field: string, after: number): Promise<Doc[]>;
  /** Every record with `field` from `from` up to, not including, `to`. */
  between(collection: Collection, field: string, from: string | number, to: string | number): Promise<Doc[]>;
}
export type ServiceKey = { project_id: string; client_email: string; private_key: string };

/** A Firestore value in plain words. */
export function plain(v: any): any {
  if (v === undefined || v === null || 'nullValue' in v) return null;
  if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return Number(v.doubleValue); if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, plain(x)])); if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain);
  return v.stringValue ?? v.booleanValue ?? v.referenceValue ?? null;
}
const value = (v: string | number) => (typeof v === 'string' ? { stringValue: v } : { integerValue: String(Math.floor(v)) });
const b64 = (d: string | ArrayBuffer) => Buffer.from(d as any).toString('base64url');
const PAGE = 500, TIMEOUT = 30_000;
/** NFL Live does not use the first database of its project but this one. */
const DATABASE = 'ai-studio-android-nfllivea-664f462a-fb9e-483d-9567-6ac2c98cf7a4';

/** Reads the NFL Live database with a service account that may only read. Nothing is ever written there. */
export class FirestoreSource implements LiveSource {
  private token = { text: '', until: 0 };
  constructor(private key: ServiceKey) {}

  private async access() {
    if (this.token.until > Date.now() + 60_000) return this.token.text;
    const now = Math.floor(Date.now() / 1000), aud = 'https://oauth2.googleapis.com/token';
    const head = `${b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64(JSON.stringify({ iss: this.key.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud, iat: now, exp: now + 3600 }))}`;
    const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, der = Buffer.from(this.key.private_key.replace(/-----[^-]+-----|\s/g, ''), 'base64');
    const own = await globalThis.crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign']), signed = await globalThis.crypto.subtle.sign(algorithm, own, Buffer.from(head));
    const r = await fetch(aud, { method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${b64(signed)}` }), signal: AbortSignal.timeout(TIMEOUT) }), j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Google refused the key of NFL Live (${j.error_description || r.status})`);
    this.token = { text: j.access_token, until: Date.now() + (Number(j.expires_in) || 3600) * 1000 }; return this.token.text;
  }
  private async read(collection: Collection, field: string, filters: [op: string, v: string | number][]): Promise<Doc[]> {
    const base = `projects/${this.key.project_id}/databases/${DATABASE}/documents`, out: Doc[] = []; let after: any[] | null = null;
    for (;;) {
      const where = { compositeFilter: { op: 'AND', filters: filters.map(([op, v]) => ({ fieldFilter: { field: { fieldPath: field }, op, value: value(v) } })) } };
      const body = { structuredQuery: { from: [{ collectionId: collection }], where, orderBy: [{ field: { fieldPath: field } }, { field: { fieldPath: '__name__' } }], limit: PAGE, ...(after ? { startAt: { values: after, before: false } } : {}) } };
      const r: Response = await fetch(`https://firestore.googleapis.com/v1/${base}:runQuery`, { method: 'POST', headers: { authorization: `Bearer ${await this.access()}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
      const j: any = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(j)) { const e = Array.isArray(j) ? j[0]?.error : j?.error; throw new Error(r.status === 429 ? 'NFL Live has used up its free readings of today' : r.status === 403 ? 'The key has no right to read NFL Live' : `NFL Live does not answer (${e?.message || r.status})`); }
      const docs = j.filter((x: any) => x.document).map((x: any) => x.document);
      for (const d of docs) out.push({ id: d.name.slice(d.name.lastIndexOf('/') + 1), data: plain({ mapValue: { fields: d.fields } }) });
      if (docs.length < PAGE) return out;
      const last = docs[docs.length - 1]; after = [last.fields[field], { referenceValue: last.name }];
    }
  }
  changed(collection: Collection, field: string, after: number) { return this.read(collection, field, [['GREATER_THAN', after]]); }
  between(collection: Collection, field: string, from: string | number, to: string | number) { return this.read(collection, field, [['GREATER_THAN_OR_EQUAL', from], ['LESS_THAN', to]]); }
}
