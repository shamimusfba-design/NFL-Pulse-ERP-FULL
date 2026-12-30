// Demo mode: what every part of the filling uses. Figures are made up, always the same for the same input, and only stand where nothing is entered.

/** The same text gives the same number (0 to 1) every time. */
export function part(...text: unknown[]) { let h = 2166136261; for (const c of text.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32; }
export const pick = <T>(list: readonly T[], ...text: unknown[]) => list[Math.floor(part(...text) * list.length)];
export const between = (from: number, to: number, ...text: unknown[]) => from + part(...text) * (to - from);
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
export const daysFrom = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
export const dhaka = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
export const isSunday = (day: string) => new Date(day).getUTCDay() === 0;
export const round = (v: number, to = 1) => Number((Math.round(v / to) * to).toFixed(3));

/** People of the made-up entries. No real person of the factory. */
export const PEOPLE = ['Abdul Karim', 'Rahima Begum', 'Selina Akter', 'Nadia Islam', 'Kamrul Hasan', 'Faridul Alam', 'Lipi Khatun', 'Jamal Uddin', 'Mitu Akter', 'Sohel Rana'];
export const PRINTERS = ['Print Unit 1', 'Print Unit 2', 'Print Unit 3'], EMBROIDERERS = ['Embroidery Unit 1', 'Embroidery Unit 2'];

type Row = Record<string, unknown>;
export class Fill {
  private columns = new Map<string, string[]>();
  private n = 0;
  constructor(readonly db: any, readonly today: string, readonly admin: { id: string; name: string }) {}
  async rows<T = any>(sql: string, params?: unknown[]): Promise<T[]> { return (await this.db.query(sql, params)).rows; }
  async count(table: string, where = 'true') { return Number((await this.rows(`select count(*)::int n from "${table}" where ${where}`))[0].n); }
  /** An id that shows the row was made here. */
  id(kind: string) { return `dm_${kind}_${this.today.replaceAll('-', '').slice(2)}_${(this.n++).toString(36)}`; }
  /** Rows of one table at once. What is there already stays as it is. */
  async add(table: string, rows: Row[]) {
    // Rows with the same columns go together, so a column that a row leaves out keeps its default.
    const alike = new Map<string, Row[]>(); for (const r of rows) { const k = Object.keys(r).sort().join(); const l = alike.get(k); if (l) l.push(r); else alike.set(k, [r]); }
    for (const l of alike.values()) await this.insert(table, l);
  }
  private async insert(table: string, rows: Row[]) {
    if (!this.columns.has(table)) this.columns.set(table, (await this.rows(`select column_name c from information_schema.columns where table_schema = 'public' and table_name = $1`, [table])).map((x) => x.c));
    const known = this.columns.get(table)!, used = new Set(Object.keys(rows[0]));
    const wrong = [...used].filter((k) => !known.includes(k)); if (wrong.length) throw new Error(`${table} has no ${wrong.join(', ')}`);
    if (known.includes('updatedAt')) used.add('updatedAt');
    const list = [...used].map((c) => `"${c}"`).join(', '), values = [...used].map((c) => (c === 'updatedAt' ? `coalesce(x."updatedAt", now())` : `x."${c}"`)).join(', ');
    for (let at = 0; at < rows.length; at += 1500) await this.db.query(`insert into "${table}" (${list}) select ${values} from jsonb_populate_recordset(null::"${table}", $1::jsonb) x on conflict do nothing`, [JSON.stringify(rows.slice(at, at + 1500))]);
  }
  /** Sets columns of many rows by id: [[id, a, b], ...]. */
  async set(table: string, columns: Record<string, string>, rows: unknown[][], key = 'id') {
    const names = Object.keys(columns), cast = names.map((c, i) => `"${c}" = ${columns[c] === 'jsonb' ? `(v->${i + 1})` : `(v->>${i + 1})::${columns[c]}`}`).join(', ');
    for (let at = 0; at < rows.length; at += 1500) await this.db.query(`update "${table}" t set ${cast} from jsonb_array_elements($1::jsonb) v where t."${key}" = v->>0`, [JSON.stringify(rows.slice(at, at + 1500))]);
  }
}
