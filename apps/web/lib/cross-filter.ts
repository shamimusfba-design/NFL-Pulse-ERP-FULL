/**
 * Cross-filtering, as in Power BI: a click on a slice, a bar, a month or a line of a table chooses it for the whole page; a second click takes it off.
 * The choice is one field of the page's filter, so it shows in the filter line and the server narrows every figure by it.
 * A chart of the chosen dimension still gets all its parts from the server (added up without its own choice): paint the others pale with `paleOf`.
 *
 * In a page:   const pick = (dim, value) => setFilter(toggle(filter, dim, value));
 *   <Bar onClick={(e) => pick('buyer', nameOf(e))}>{rows.map((r) => <Cell key={r.name} {...paleOf(filter, 'buyer', r.name)} />)}</Bar>
 *   <DataGrid onRowClick={(r) => pick('buyer', r.key)} … />
 */
export const toggle = <F extends Record<string, string>>(f: F, dim: keyof F, value: string): F => ({ ...f, [dim]: f[dim] === value ? '' : value });
export const isPale = <F extends Record<string, string>>(f: F, dim: keyof F, value: string) => !!f[dim] && f[dim] !== value;
/** Props of a chart part: full colour when it is chosen or nothing is, pale otherwise; the hand shows that it can be clicked. */
export const paleOf = <F extends Record<string, string>>(f: F, dim: keyof F, value: string) => ({ fillOpacity: isPale(f, dim, value) ? 0.25 : 1, cursor: 'pointer' as const });
/** What a click on a recharts bar or slice carries: the row it was drawn from. */
export const rowOf = (e: any) => e?.payload?.payload || e?.payload || e || {};
