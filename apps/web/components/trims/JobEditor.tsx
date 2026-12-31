'use client';
import React, { useMemo, useRef, useState } from 'react';
import { ClipboardPaste, CopyPlus, ListChecks, Plus, Trash2, Upload } from 'lucide-react';
import { Alert, Button } from '../ui';
import { TRIMS_UNITS, allocateJobs, emptyLine, fillCells, formFromJob, formWithChecklist, jobFromForm, linesFromPaste, needWith, pasteLines, validateJobForm, withCommonItems, withUsualExtra, type JobForm, type JobFormLine, type StoreData, type TrimsJob } from '../../lib/trims-store';
import { factOf, isSameJob, mergeChecklist, newestLists, parseChecklists, storeJobOf, type Checklist } from '../../lib/trims-checklist';
import { normalizeTrimsUnit, openWorkbook, type TrimsUnit } from '../../lib/trims-workbook-parser';
import { GENERAL_ITEMS, LISTED_BUYERS, commonItems, nameKey, withBuyerList } from '../../lib/trims-common-items';
import { countsPerPiece } from '../../lib/trims-need';
import { fmtNum } from '../../lib/format';
import { storeBuyer } from '../../lib/trims-buyer';
import { oneOfEach, useList } from '../../lib/list-store';
import ChecklistPicker from './ChecklistPicker';
import { loadOrderFacts } from './ChecklistReview';
import CommonItems from './CommonItems';
import { SidePanel, type ViewProps } from './shared';

const OTHER = '+';
const uniq = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort();

export default function JobEditor({ job: opened, data, today, update, notify, onClose, onSaved }: { job: TrimsJob | null; data: StoreData; today: string; update: ViewProps['update']; notify: ViewProps['notify']; onClose: () => void; onSaved: (id: string) => void }) {
  /** The job of the store that is being changed: the one that was opened, or the one a checklist belongs to. */
  const [job, setJob] = useState(opened);
  /** The job as the imported checklist made it. */
  const [draft, setDraft] = useState<TrimsJob | null>(null);
  const [found, setFound] = useState<Checklist[] | null>(null);
  const [reading, setReading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const listOf = (buyer: string) => commonItems(buyer, data.buyerItems, data.jobs);
  const [form, setForm] = useState<JobForm>(() => {
    const f = formFromJob(job), items = job && job.items.length === 0 ? listOf(job.buyer) : null;
    return items ? { ...f, lines: withCommonItems(f.lines, items) } : f;
  });
  /** Garment colours of the job: only the usual extra % needs it, by the pieces of one colour. It is not saved. */
  const [colours, setColours] = useState('');
  const [editList, setEditList] = useState(false);
  /** A buyer that is not in the list is typed. */
  const [otherBuyer, setOtherBuyer] = useState(false);
  /** The buyer whose common items stand in the lines. A job that has items keeps them as they are. */
  const filledFor = useRef(job ? job.buyer : '');
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState('');
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const settingItems = useList('TRIMS_ITEM'), settingSuppliers = useList('SUPPLIER_TRIMS');
  const lists = useMemo(() => {
    const items = data.jobs.flatMap((j) => j.items);
    return {
      buyer: uniq([...LISTED_BUYERS, ...data.jobs.map((j) => storeBuyer(j.buyer))]),
      merchandiser: uniq(data.jobs.map((j) => j.merchandiser)),
      item: oneOfEach([...settingItems, ...uniq(items.map((it) => it.baseName ?? it.itemName))]),
      supplier: oneOfEach([...settingSuppliers, ...uniq(items.map((it) => it.supplierName))]),
    };
  }, [data.jobs, settingItems, settingSuppliers]);

  const set = (patch: Partial<JobForm>) => { setForm((f) => { const next = { ...f, ...patch }; return { ...next, lines: next.lines.map((l) => withUsualExtra(l, next.orderQty, colours)) }; }); setDirty(true); };
  const setColourCount = (n: string) => { setColours(n); setForm((f) => ({ ...f, lines: f.lines.map((l) => withUsualExtra(l, f.orderQty, n)) })); };
  const setLine = (i: number, patch: Partial<JobFormLine>) => set({ lines: form.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const hasStock = (l: JobFormLine) => (job?.items.find((it) => it.id === l.id)?.receivedQty ?? 0) > 0;

  // A known buyer's items come at once; an unknown one gets the general list when the name is complete.
  const setBuyer = (buyer: string, complete = false) => {
    const name = storeBuyer(buyer), items = name === filledFor.current || job?.items.length ? null : listOf(buyer) ?? (complete && name ? GENERAL_ITEMS : null);
    if (items) filledFor.current = name;
    if (items || buyer !== form.buyer) set({ buyer, ...(items ? { lines: withCommonItems(form.lines, items) } : {}) });
  };
  const pickBuyer = (value: string) => {
    setOtherBuyer(value === OTHER);
    if (value !== OTHER) { setBuyer(value, true); return; }
    filledFor.current = '';
    set({ buyer: '', ...(job?.items.length ? {} : { lines: withCommonItems(form.lines, []) }) });
  };
  const saveList: React.ComponentProps<typeof CommonItems>['save'] = async (items) => {
    const buyer = storeBuyer(form.buyer), lists = (saved: StoreData['buyerItems']) => withBuyerList(saved, buyer, items);
    if (!(await update((d) => ({ ...d, buyerItems: lists(d.buyerItems) })))) return;
    // An item that was removed from this job stays out of it.
    const had = new Set((listOf(buyer) ?? []).map((it) => nameKey(it.name))), here = new Set(form.lines.map((l) => nameKey(l.baseName)));
    if (!job?.items.length) set({ lines: withCommonItems(form.lines, (commonItems(buyer, lists([])) ?? []).filter((it) => here.has(nameKey(it.name)) || !had.has(nameKey(it.name)))) });
    filledFor.current = buyer;
    setEditList(false);
    notify(`Common items of ${buyer} saved`);
  };

  // A block copied from Excel fills whole rows from the pasted cell's row down.
  const paste = (text: string, at?: number) => {
    const pasted = linesFromPaste(text, normalizeTrimsUnit);
    if (pasted.length > 0) set({ lines: pasteLines(form.lines, pasted, at) });
  };
  const pasteButton = async () => {
    try {
      paste(await navigator.clipboard.readText());
    } catch {
      notify('Click an item cell and press Ctrl+V', 'info');
    }
  };

  const save = async () => {
    const found = validateJobForm(form, data.jobs);
    setErrors(found);
    if (found.length > 0) return;
    setSaving(true);
    let savedId = '';
    const ok = await update((d) => {
      const old = form.id ? d.jobs.find((j) => j.id === form.id) ?? null : null;
      const made = draft && !old && d.jobs.some((j) => j.id === draft.id) ? { ...draft, id: `${draft.id}-${Date.now().toString(36)}` } : draft;
      const next = jobFromForm(form, old, today, made);
      savedId = next.id;
      return { ...d, jobs: allocateJobs(old ? d.jobs.map((j) => (j.id === old.id ? next : j)) : [next, ...d.jobs], d.racks, d.places) };
    }, 'CHANGE', { reason });
    setSaving(false);
    if (ok) { notify(`Job ${form.jobNo.trim()} saved`); onSaved(savedId); }
  };
  /** Head and items of one checklist into the form. Nothing is saved before Save. */
  const fill = async (list: Checklist) => {
    const facts = await loadOrderFacts(), stored = job ?? storeJobOf(data.jobs, list), change = mergeChecklist(stored, list, today).job;
    const next = { ...change, shipmentDate: change.shipmentDate || factOf(facts, list)?.shipDate || '' };
    setFound(null); setJob(stored); setDraft(next); setErrors([]); setOtherBuyer(false); setDirty(true);
    filledFor.current = next.buyer;
    setForm((f) => formWithChecklist(f, next, stored));
    notify(stored && !job ? `Job ${stored.jobNo} is already in the store. Check and save` : `${next.items.length} items from the checklist. Check and save`);
  };
  const readChecklist = async (chosen?: File) => {
    if (!chosen) return;
    setReading(true); setErrors([]);
    try {
      const { wb, utils } = await openWorkbook(chosen), { lists: all, noJob } = parseChecklists(wb, utils), newest = newestLists(all);
      const mine = job ? newest.filter((l) => isSameJob(l.jobNo, job.jobNo)) : newest;
      if (mine.length === 1) await fill(mine[0]);
      else if (mine.length > 1) setFound(mine);
      else setErrors([newest.length > 0 ? `This checklist is for job ${newest.slice(0, 3).map((l) => l.jobNo).join(', ')}, not for ${job?.jobNo}.` : noJob.length > 0 ? 'This checklist has no job number. Write it in the Job No. column and choose the file again.' : 'No checklist found in this file. Monthly store sheets go in Jobs > Import Excel.']);
    } catch {
      setErrors(['This file could not be read. Use .xlsx, .xls or .csv.']);
    } finally {
      setReading(false);
      if (file.current) file.current.value = '';
    }
  };
  const close = () => { if (dirty && !leaving) setLeaving(true); else onClose(); };

  const text = (label: string, key: 'jobNo' | 'buyer' | 'styleNo' | 'itemDescription' | 'orderQty' | 'merchandiser' | 'sewingLine' | 'shipmentDate' | 'ccd', over: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ts-field"><span>{label}</span><input type="text" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} {...over} /></label>
  );

  if (found) return <ChecklistPicker lists={found} jobs={data.jobs} onPick={fill} onClose={() => setFound(null)} />;
  if (editList) return <CommonItems buyer={storeBuyer(form.buyer)} items={listOf(form.buyer) ?? GENERAL_ITEMS} names={lists.item} save={saveList} onClose={() => setEditList(false)} />;
  return (
    <SidePanel
      wide
      title={job ? `Edit job ${job.jobNo}` : 'New job'}
      onClose={close}
      action={<><Button size="sm" disabled={reading} title="Fill this form from the merchandiser's checklist" onClick={() => file.current?.click()}><Upload size={14} />{reading ? 'Reading…' : 'Import checklist'}</Button><input ref={file} type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => void readChecklist(e.target.files?.[0])} /></>}
      footer={<><label className="ts-check"><input type="checkbox" checked={form.checklistReceived} onChange={(e) => set({ checklistReceived: e.target.checked })} />Checklist received</label>{job && <input type="text" className="ts-why" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason for change" aria-label="Reason for change" />}<span className="spacer" /><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={saving} onClick={save}>Save</Button></>}
    >
      {leaving && <Alert tone="warn" action={<><Button size="sm" onClick={() => setLeaving(false)}>Keep editing</Button><Button size="sm" variant="danger" onClick={onClose}>Discard</Button></>}>Changes are not saved.</Alert>}
      {errors.length > 0 && <div className="ts-errors" role="alert">{errors.slice(0, 5).map((e) => <p key={e}>{e}</p>)}</div>}
      <div className="ts-form">
        {otherBuyer
          ? text('Buyer *', 'buyer', { autoFocus: true, placeholder: 'New buyer', onChange: (e) => setBuyer(e.target.value), onBlur: (e) => (e.target.value.trim() ? setBuyer(e.target.value, true) : setOtherBuyer(false)) })
          : <label className="ts-field"><span>Buyer *</span><select value={form.buyer} autoFocus={!job} onChange={(e) => pickBuyer(e.target.value)}>
            <option value="" disabled>Select buyer</option>
            {uniq([...lists.buyer, form.buyer]).map((v) => <option key={v}>{v}</option>)}
            <option value={OTHER}>Other buyer…</option>
          </select></label>}
        {text('Job No *', 'jobNo')}
        {text('Style', 'styleNo')}
        {text('Order pcs', 'orderQty', { inputMode: 'numeric' })}
        <label className="ts-field" title="The usual extra % goes by the pieces of one colour"><span>Garment colours</span><input type="text" inputMode="numeric" placeholder="1" value={colours} onChange={(e) => setColourCount(e.target.value)} /></label>
        {text('Merchandiser', 'merchandiser', { list: 'ts-merch' })}
        {text('Ship date', 'shipmentDate', { type: 'date' })}
        {text('CCD', 'ccd', { type: 'date' })}
        {text('Line', 'sewingLine')}
        {text('Description', 'itemDescription')}
      </div>
      <datalist id="ts-merch">{lists.merchandiser.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ts-items">{lists.item.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ts-suppliers">{lists.supplier.map((v) => <option key={v} value={v} />)}</datalist>
      <div className="ts-bar">
        <h3>Items</h3>
        <Button size="sm" disabled={!form.buyer.trim()} title={`Items every new job of ${storeBuyer(form.buyer) || 'this buyer'} starts with`} onClick={() => setEditList(true)}><ListChecks size={14} />Common items</Button>
        <Button size="sm" onClick={pasteButton}><ClipboardPaste size={14} />Paste from Excel</Button>
        <Button size="sm" onClick={() => set({ lines: [...form.lines, emptyLine()] })}><Plus size={14} />Add item</Button>
      </div>
      <div className="ts-scroll">
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Colour</th><th>Measurement</th><th>Unit</th><th>Order qty</th><th>Per piece</th><th>Quantity</th><th>Extra %</th><th>Required</th><th>Supplier</th><th>Import</th><th aria-label="Add or remove" /></tr></thead>
          <tbody
            onPaste={(e) => {
              const t = e.clipboardData.getData('text');
              if (!/[\t\n]/.test(t.replace(/\r?\n$/, ''))) return; // one cell: ordinary paste
              e.preventDefault();
              const cell = (e.target as HTMLElement).closest('td'), row = (cell?.parentElement as HTMLTableRowElement | undefined)?.sectionRowIndex;
              if (cell && row !== undefined && cell.cellIndex > 0) set({ lines: fillCells(form.lines, t, row, cell.cellIndex, normalizeTrimsUnit) });
              else paste(t, row);
            }}
          >
            {form.lines.map((l, i) => {
              const cell = (key: 'baseName' | 'colour' | 'size' | 'pieces' | 'perPiece' | 'requiredQty' | 'wastagePct' | 'supplierName', label: string, over: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
                <td><input type="text" aria-label={`${label}, line ${i + 1}`} value={l[key]} onChange={(e) => setLine(i, { [key]: e.target.value, ...(key === 'baseName' ? { common: false } : key === 'wastagePct' ? { extra: 'TYPED' } : {}) })} {...over} /></td>
              );
              const need = needWith(l, form.orderQty, l.id ? [...(draft?.items ?? []), ...(job?.items ?? [])].find((it) => it.id === l.id) : undefined), counted = countsPerPiece(l.unit);
              return (
                <tr key={l.id ?? `new-${i}`}>
                  {cell('baseName', 'Item', { list: 'ts-items', title: l.baseName })}
                  {cell('colour', 'Colour')}
                  {cell('size', 'Measurement')}
                  <td><select aria-label={`Unit, line ${i + 1}`} value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value as TrimsUnit })}>{TRIMS_UNITS.map((u) => <option key={u}>{u}</option>)}</select></td>
                  {cell('pieces', 'Order qty', { inputMode: 'numeric', placeholder: form.orderQty, title: 'Garments this item is for. Empty: the whole order' })}
                  {cell('perPiece', 'Per piece', { inputMode: 'decimal', disabled: !counted, ...(counted ? { title: l.unit === 'GROSS' ? 'Pieces on one garment' : `${l.unit} on one garment` } : { value: '', title: `Enter the quantity: ${l.unit.toLowerCase()} are not counted per piece` }) })}
                  {cell('requiredQty', 'Quantity', { inputMode: 'decimal', ...(need.calculated ? { value: need.quantity ? String(need.quantity) : '', readOnly: true, title: 'Order qty × per piece' } : {}) })}
                  {cell('wastagePct', 'Extra %', { inputMode: 'decimal' })}
                  <td><output aria-label={`Required, line ${i + 1}`}>{need.required > 0 && fmtNum(need.required, Number.isInteger(need.required) ? 0 : 2)}</output></td>
                  {cell('supplierName', 'Supplier', { list: 'ts-suppliers' })}
                  <td className="ts-tick"><input type="checkbox" aria-label={`Import item, line ${i + 1}`} title="Comes from abroad" checked={Boolean(l.imported)} onChange={(e) => setLine(i, { imported: e.target.checked })} /></td>
                  <td className="ts-line-tools"><button type="button" className="ts-icon" aria-label={`Add ${l.baseName || 'item'} in another colour`} title="Same item, another colour" onClick={() => set({ lines: [...form.lines.slice(0, i + 1), { ...emptyLine(), baseName: l.baseName, unit: l.unit, perPiece: l.perPiece, wastagePct: l.wastagePct, extra: l.extra, supplierName: l.supplierName, imported: l.imported }, ...form.lines.slice(i + 1)] })}><CopyPlus size={15} /></button><button type="button" className="ts-icon" aria-label={`Remove line ${i + 1}`} disabled={hasStock(l)} title={hasStock(l) ? 'Already received' : 'Remove'} onClick={() => set({ lines: form.lines.filter((_, n) => n !== i) })}><Trash2 size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SidePanel>
  );
}
