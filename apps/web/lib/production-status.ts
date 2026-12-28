/** Production Status: one row per colour or per PO of a job, and the sections whose columns can be shown. */
type Fig = Partial<Record<string, number>>;
export type StatusJob = { id: string; jobNo: string; buyer: string; styleNo: string; item?: string | null; image?: string | null; merchandiser: string | null; qty: number; ccd: string | null; /** print and embroidery of the job, in words */ work: string; shipped: boolean; total: Fig; colours: ({ color: string; qty: number } & Record<string, any>)[]; /** colours that the order names */ count: number; pos: { po: string; qty: number; ccd: string | null; ship: number; shipBal: number }[] };
export type StatusRow = { key: string; job: StatusJob; jobNo: string; po: string; color: string; qty: number; ccd: string | null; fig: Fig };
export type StatusView = 'po' | 'colour';

/** Sections in the order of the work; the figures of each: [key, heading, unit]. */
export const SECTIONS: { key: string; name: string; bands: { name: string; cols: [key: string, header: string][] }[]; /** only where a job has it */ only?: boolean }[] = [
  { key: 'knit', name: 'Knitting', bands: [{ name: 'Knitting (kg)', cols: [['knitOrder', 'Order'], ['knitBal', 'Balance']] }] },
  { key: 'dye', name: 'Dyeing', bands: [{ name: 'Dyeing (kg)', cols: [['fabric', 'Required'], ['dyeBal', 'Balance']] }, { name: 'Fabric delivery (kg)', cols: [['dlv', 'Done'], ['dlvBal', 'Balance']] }] },
  { key: 'process', name: 'AOP, peach, brush', only: true, bands: (['aop', 'peach', 'brush'] as const).map((k) => ({ name: `${{ aop: 'AOP', peach: 'Peach', brush: 'Brush' }[k]} (kg)`, cols: [[k, 'Done'], [`${k}Bal`, 'Balance']] })) },
  { key: 'cut', name: 'Cutting', bands: [{ name: 'Cutting (pcs)', cols: [['cut', 'Done'], ['cutBal', 'Balance']] }] },
  { key: 'print', name: 'Print, embroidery', only: true, bands: [{ name: 'Print (pcs)', cols: [['print', 'Done'], ['printBal', 'Balance']] }, { name: 'Embroidery (pcs)', cols: [['emb', 'Done'], ['embBal', 'Balance']] }] },
  { key: 'sew', name: 'Sewing', bands: [{ name: 'Sewing (pcs)', cols: [['sew', 'Done'], ['sewBal', 'Balance']] }] },
  { key: 'pack', name: 'Packing', bands: [{ name: 'Packing (pcs)', cols: [['pack', 'Done'], ['packBal', 'Balance']] }] },
  { key: 'ship', name: 'Shipping', bands: [{ name: 'Shipping (pcs)', cols: [['ship', 'Done'], ['shipBal', 'Balance']] }] },
];

/** The rows inside each job. Only the shipment is entered per PO: the other figures of the PO view belong to the whole job and stand on its first row, so that sums and exports count them once. */
export function statusRows(jobs: StatusJob[], view: StatusView): StatusRow[] {
  return jobs.flatMap((job): StatusRow[] => {
    const base = { job, jobNo: job.jobNo };
    if (view === 'colour') return (job.colours.length ? job.colours : [{ color: '', qty: job.qty } as StatusJob['colours'][number]]).map(({ color, qty, ...fig }, i) => ({ ...base, key: `${job.id}|c${i}`, po: '', color, qty, ccd: job.ccd, fig }));
    const { ship, shipBal, ...rest } = job.total;
    if (!job.pos.length) return [{ ...base, key: `${job.id}|p`, po: '', color: '', qty: job.qty, ccd: job.ccd, fig: job.total }];
    return job.pos.map((p, i) => ({ ...base, key: `${job.id}|p${i}`, po: p.po, color: '', qty: p.qty, ccd: p.ccd, fig: { ...(i ? {} : rest), ship: p.ship, shipBal: p.shipBal } }));
  });
}
/** The jobs behind the rows, each once. */
export const jobsOf = (rows: StatusRow[]) => [...new Map(rows.map((r) => [r.job.id, r.job])).values()];
/** A total over jobs; null when no job has the figure. */
export const totalOf = (rows: StatusRow[], key: string) => { const l = jobsOf(rows).map((j) => (key === 'qty' ? j.qty : j.total[key])).filter((v): v is number => v !== undefined); return l.length ? l.reduce((a, b) => a + b, 0) : null; };
