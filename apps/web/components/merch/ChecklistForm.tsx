'use client';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { blankLine, type BomLine, changed, copied, extraOf, fromExcel, garmentsFor, garmentsOf, lineProblem, perColour, requiredOf, toBody, toLine, UNITS, usedLines } from '../../lib/checklist';
import { fmtDate, fmtNum } from '../../lib/format';
import type { MerchRow } from '../../lib/merch';
import { withSheet } from '../../lib/po-sheet';
import { checklistJobNo, parseChecklists } from '../../lib/trims-checklist';
import { merchandiserLines } from '../../lib/trims-common-items';
import { openWorkbook } from '../../lib/trims-workbook-parser';
import { LinePicker, LoadError, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import { focusFirst } from '../shell/keyboard';
import { Alert, Badge, Button, Choice, SkeletonTable } from '../ui';
import { PageSheet } from '../ui/PageSheet';
import '../packing/packing.css';
import { headOf } from './checklist-head';
import { jobText } from './parts';
import './checklist.css';
import './merch.css';

type Row = BomLine & { key: number };
/** The choice that makes one row for every garment colour. */
const EACH = '*each*';
let count = 0;
const keyed = (l: BomLine): Row => ({ ...l, key: ++count });

/** The checklist of one job: the job's one trims list, in the columns of the factory's own form. */
export default function ChecklistForm({ styleId, jobs, onClose, onSaved, onError }: { styleId: string; jobs: MerchRow[]; onClose: () => void; onSaved: (text: string) => void; onError: (text: string) => void }) {
  const [d, setD] = useState<any>(null), [error, setError] = useState(''), [rows, setRows] = useState<Row[]>([]), [busy, setBusy] = useState(false), [copy, setCopy] = useState(false), [dirty, setDirty] = useState(false), [asking, setAsking] = useState(false), sheet = useRef<HTMLDivElement>(null), file = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => {
    try {
      const x = await api(`/merch/bulk/jobs/${styleId}`); if (!x?.style) throw new Error('The ERP server is not connected');
      const s = x.style, saved = s.trimsChecklist?.lines ?? [];
      let lines = saved;
      if (!saved.length) { const common = await api('/trims/buyer-items').catch(() => null); lines = withSheet(merchandiserLines(s.order.buyer?.name || '', Array.isArray(common) ? common : []).map((l) => ({ ...l, unit: /thread/i.test(l.name) ? 'cone' : l.unit, wastePct: extraOf({ name: l.name, forColour: '' }, garmentsOf(s)) })), s.sourceMetadata?.sheet); }
      setRows(lines.map((l: any) => keyed(toLine(l)))); setD(x); setDirty(false); setError('');
    } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (d) focusFirst(sheet.current); }, [d]);
  useEffect(() => { if (!dirty) return; const stay = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener('beforeunload', stay); return () => window.removeEventListener('beforeunload', stay); }, [dirty]);
  if (!d) return error ? <LoadError error={error} retry={load} /> : <SkeletonTable rows={10} />;

  const s = d.style, g = garmentsOf(s), h = { ...headOf(d), merchandiser: jobs.find((j) => j.styleId === styleId)?.merchandiser || '' }, cl = s.trimsChecklist, store = d.trimsStore, sentBack = store?.status === 'REVIEW_REQUESTED';
  const ordered = !sentBack && Boolean(cl?.lines.some((l: any) => l.orderStatus === 'ORDERED')), can = Boolean(d.can?.EDIT) && !ordered, used = usedLines(rows), wrong = used.filter((l) => lineProblem(l, g)), sent = !dirty && !sentBack && ['SUBMITTED', 'READY'].includes(cl?.status);
  const change = (next: Row[]) => { setRows(next); setDirty(true); }, set = (key: number, x: Partial<BomLine>) => change(rows.map((r) => (r.key === key ? { ...changed(r, x, garmentsOf(s)), key } : r)));
  const put = (i: number, more: BomLine[], drop = 0) => change([...rows.slice(0, i), ...more.map(keyed), ...rows.slice(i + drop)]);
  const run = async (work: () => Promise<unknown>) => { if (busy) return; setBusy(true); try { await work(); } catch (e: any) { onError(e.message || 'Could not save'); } finally { setBusy(false); } };
  const base = `/merch/bulk/jobs/${styleId}/checklist`, save = () => post(base, toBody(rows), 'PUT');
  const draft = () => run(async () => { await save(); await load(); onSaved('Checklist saved'); });
  const send = () => run(async () => { await save(); await post(`${base}/submit`); await load(); onSaved('Checklist submitted to Planning'); });
  const excel = () => run(async () => { const { saveChecklist } = await import('../../lib/checklist-xlsx'); saveChecklist(h, rows, g); });
  const read = (f: File) => run(async () => {
    const { wb, utils } = await openWorkbook(f), { lists } = parseChecklists(wb, utils), no = checklistJobNo(h.job).toLowerCase(), hit = lists.find((l) => l.jobNo.toLowerCase() === no) ?? (lists.length === 1 ? lists[0] : null);
    if (!hit) throw new Error(lists.length ? `Job ${h.job} is not in this file` : 'No checklist found in this file');
    if (hit.jobNo.toLowerCase() !== no) onError(`The sheet is of job ${hit.jobNo}. Check the items before saving`);
    change(fromExcel(hit, g).map(keyed));
  });
  const actions = <>
    {can && <Button type="button" onClick={() => setCopy(true)}>Copy from a job</Button>}{can && <Button type="button" onClick={() => file.current?.click()}>Read Excel</Button>}
    <Button type="button" onClick={excel} disabled={!used.length}>Download Excel</Button><a className="nos-btn nos-btn-secondary" aria-disabled={!cl || dirty} href={!cl || dirty ? undefined : `/print/checklist/${styleId}`} target="_blank" rel="noreferrer" title={dirty ? 'Save first' : undefined}>Print</a>{cl?.status === 'READY' && !dirty && <a className="nos-btn nos-btn-secondary" href={`/modules/work-orders?new=TRIMS&styles=${styleId}`}>Work order sheet</a>}
  </>;
  return (
    <div className="fl-page">
      <div className="bom-bar"><Button type="button" variant="quiet" onClick={() => (dirty ? setAsking(true) : onClose())}>← All jobs</Button><h2>{h.job}</h2>{cl?.status === 'SUBMITTED' && <Badge tone="info">With Planning</Badge>}{cl?.status === 'READY' && !sentBack && <Badge tone="done">Approved</Badge>}<span className="spacer" />{asking && dirty ? <><span role="alert" className="fl-unsaved">Not saved yet</span><Button type="button" onClick={() => setAsking(false)}>Keep editing</Button><Button type="button" variant="danger" onClick={onClose}>Close without saving</Button></> : actions}
        <input ref={file} hidden type="file" accept=".xls,.xlsx,.xlsm" aria-label="Checklist file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} /></div>
      <dl className="bom-facts">{([['Buyer', h.buyer], ['Style', h.style], ['Style name', h.styleName], ['Garment', h.garment], ['PO', h.po], ['Fabric', h.fabric], ['Print / emb', h.print], ['Order qty', `${fmtNum(g.qty)} pcs`], ['Ship date', h.ship]] as [string, string][]).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {cl?.status === 'DRAFT' && cl.returnNote ? <Alert tone="danger">Returned by Planning: {cl.returnNote}</Alert> : sentBack && cl?.status !== 'SUBMITTED' && <Alert tone="danger">Returned by the store: {store.note}</Alert>}{ordered && <Alert>Some items are already ordered, so the list is closed.</Alert>}
      <div ref={sheet}><PageSheet><table className="bom-table">
        <thead><tr><th>SL</th><th>Item</th><th>Colour</th><th>Measurement</th><th>For garment colour</th><th>Garments</th><th>Per pc</th><th>Extra %</th><th>Required</th><th>Unit</th><th>Supplier</th><th>Import item</th><th>Remarks</th>{can ? <th /> : <><th>Booking date</th><th>Received</th></>}</tr></thead>
        <tbody>{rows.map((l, i) => { const each = Number(l.perPc) > 0, off = !can, name = l.name || `line ${i + 1}`; return <tr key={l.key} className={l.name.trim() && lineProblem(l, g) ? 'is-bad' : undefined} title={l.name.trim() ? lineProblem(l, g) || undefined : undefined}>
          <td>{i + 1}</td>
          <td className="bom-w"><Choice cell list="TRIMS_ITEM" aria-label="Item" maxLength={180} value={l.name} disabled={off} onText={(v) => set(l.key, { name: v })} /></td>
          <td><Text aria-label={`Colour of ${name}`} maxLength={100} value={l.colour} disabled={off} onText={(colour) => set(l.key, { colour })} /></td>
          <td><Text aria-label={`Measurement of ${name}`} maxLength={100} value={l.size} disabled={off} onText={(size) => set(l.key, { size })} /></td>
          <td><Pick aria-label={`Garment colour for ${name}`} value={l.forColour} disabled={off} onText={(forColour) => forColour === EACH ? put(i, perColour(l, g), 1) : set(l.key, { forColour, ...(!l.colour || l.colour === l.forColour ? { colour: forColour } : {}) })} empty="All" options={[...(g.colours.length > 1 && !l.forColour ? [[EACH, 'One row per colour'] as [string, string]] : []), ...g.colours.map((c) => c.name), ...(l.forColour && !g.colours.some((c) => c.name === l.forColour) ? [l.forColour] : [])]} /></td>
          <td>{each ? fmtNum(garmentsFor(l, g)) : ''}</td>
          <td className="bom-n"><Num aria-label={`Per piece of ${name}`} value={l.perPc} disabled={off} onText={(perPc) => set(l.key, { perPc })} /></td>
          <td className="bom-n"><Num aria-label={`Extra % of ${name}`} value={l.wastePct} disabled={off || !each} onText={(wastePct) => set(l.key, { wastePct })} /></td>
          <td className="bom-need">{each || off ? fmtNum(requiredOf(l, g)) : <Num aria-label={`Required quantity of ${name}`} value={l.typedQty} onText={(typedQty) => set(l.key, { typedQty })} />}</td>
          <td className="bom-u"><Pick aria-label={`Unit of ${name}`} value={l.unit} disabled={off} onText={(unit) => set(l.key, { unit })} options={[...new Set([...UNITS, l.unit])]} /></td>
          <td className="bom-s"><Choice cell list="SUPPLIER_TRIMS" aria-label={`Supplier of ${name}`} maxLength={180} value={l.supplier} disabled={off} onText={(supplier) => set(l.key, { supplier })} /></td>
          <td><input type="checkbox" aria-label={`${name} is an import item`} checked={l.imported} disabled={off} onChange={(e) => set(l.key, { imported: e.target.checked })} /></td>
          <td><Text aria-label={`Remarks of ${name}`} maxLength={200} value={l.spec} disabled={off} onText={(spec) => set(l.key, { spec })} /></td>
          {can ? <td className="bom-acts">
            <Button type="button" size="sm" variant="quiet" title="Same item in another colour" aria-label={`Another row of ${name}`} onClick={() => put(i + 1, [blankLine({ ...l, id: undefined, colour: '', forColour: '', typedQty: '' })])}>+</Button>
            <Button type="button" size="sm" variant="quiet" aria-label={`Remove ${name}`} onClick={() => change(rows.filter((r) => r.key !== l.key))}>✕</Button>
          </td> : <><td>{fmtDate(l.orderedAt)}</td><td>{l.receivedQty ? fmtNum(l.receivedQty) : ''}</td></>}
        </tr>; })}</tbody>
      </table></PageSheet>
      {can && <div className="pk-save"><span>{fmtNum(used.length)} items{used.some((l) => l.imported) ? ` · ${used.filter((l) => l.imported).length} import` : ''}{wrong.length > 0 && <em className="mj-bad"> · {wrong.length} without quantity</em>}</span>
        <Button type="button" onClick={() => change([...rows, keyed(blankLine({ wastePct: '' }))])}>+ Item</Button><Button type="button" data-enter="save" disabled={busy || !used.length || sent} onClick={draft}>Save draft</Button><Button type="button" variant="primary" disabled={busy || !used.length || sent} onClick={send}>Submit to Planning</Button></div>}</div>
      {copy && <CopyPanel jobs={jobs.filter((j) => j.styleId !== styleId && j.trims?.lines)} buyer={h.buyer} onClose={() => setCopy(false)} onPick={async (id) => { const x = await api(`/merch/bulk/jobs/${id}`); change(copied(x.style.trimsChecklist?.lines ?? [], g).map(keyed)); setCopy(false); }} />}
    </div>
  );
}

function CopyPanel({ jobs, buyer, onClose, onPick }: { jobs: MerchRow[]; buyer: string; onClose: () => void; onPick: (styleId: string) => Promise<void> }) {
  const [job, setJob] = useState<MerchRow | null>(null), sorted = [...jobs].sort((a, b) => Number(b.buyer === buyer) - Number(a.buyer === buyer));
  return <SidePanel title="Copy from a job" onClose={onClose} saveLabel="Copy" disabled={!job} onSave={() => onPick(job!.styleId)}><LinePicker rows={sorted} value={job} onPick={setJob} label="Job" id={(r) => r.styleId} text={(r) => `${jobText(r)} · ${r.styleNo}`} sub={(r) => `${r.buyer} · ${r.trims?.lines} items`} /></SidePanel>;
}
