'use client';
import React, { useMemo, useState } from 'react';
import { ClipboardPaste, Plus, Trash2 } from 'lucide-react';
import { Alert, Button } from '../ui';
import { allocateJobs, emptyLine, formFromJob, jobFromForm, linesFromPaste, validateJobForm, type JobForm, type JobFormLine, type StoreData, type TrimsJob } from '../../lib/trims-store';
import { normalizeTrimsUnit, type TrimsUnit } from '../../lib/trims-workbook-parser';
import { SidePanel, type ViewProps } from './shared';

const UNITS: TrimsUnit[] = ['PCS', 'METER', 'YARDS', 'CM', 'CONES', 'GROSS', 'ROLL'];

const uniq = (values: string[]) => [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort();

export default function JobEditor({ job, data, today, update, notify, onClose, onSaved }: { job: TrimsJob | null; data: StoreData; today: string; update: ViewProps['update']; notify: ViewProps['notify']; onClose: () => void; onSaved: (id: string) => void }) {
  const [form, setForm] = useState<JobForm>(() => formFromJob(job));
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const lists = useMemo(() => {
    const items = data.jobs.flatMap((j) => j.items);
    return {
      buyer: uniq(data.jobs.map((j) => j.buyer)),
      merchandiser: uniq(data.jobs.map((j) => j.merchandiser)),
      item: uniq(items.map((it) => it.baseName ?? it.itemName)),
      supplier: uniq(items.map((it) => it.supplierName)),
    };
  }, [data.jobs]);

  const set = (patch: Partial<JobForm>) => { setForm((f) => ({ ...f, ...patch })); setDirty(true); };
  const setLine = (i: number, patch: Partial<JobFormLine>) => set({ lines: form.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const hasStock = (l: JobFormLine) => (job?.items.find((it) => it.id === l.id)?.receivedQty ?? 0) > 0;

  // A block copied from Excel fills whole rows from the pasted cell's row down.
  const paste = (text: string, at: number) => {
    const pasted = linesFromPaste(text, normalizeTrimsUnit);
    if (pasted.length === 0) return;
    const before = form.lines.slice(0, at);
    const after = form.lines.slice(at).filter((l) => l.id || l.baseName.trim());
    set({ lines: [...before, ...pasted, ...after] });
  };
  const pasteButton = async () => {
    try {
      const text = await navigator.clipboard.readText();
      paste(text, form.lines.findIndex((l) => !l.id && !l.baseName.trim()) === -1 ? form.lines.length : form.lines.findIndex((l) => !l.id && !l.baseName.trim()));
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
      const next = jobFromForm(form, old, today);
      savedId = next.id;
      return { ...d, jobs: allocateJobs(old ? d.jobs.map((j) => (j.id === old.id ? next : j)) : [next, ...d.jobs], d.racks) };
    });
    setSaving(false);
    if (ok) { notify(`Job ${form.jobNo.trim()} saved`); onSaved(savedId); }
  };
  const close = () => { if (dirty && !leaving) setLeaving(true); else onClose(); };

  const text = (label: string, key: 'jobNo' | 'buyer' | 'styleNo' | 'itemDescription' | 'orderQty' | 'merchandiser' | 'sewingLine' | 'shipmentDate' | 'ccd', over: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="ts-field"><span>{label}</span><input type="text" value={form[key]} onChange={(e) => set({ [key]: e.target.value })} {...over} /></label>
  );

  return (
    <SidePanel
      wide
      title={job ? `Edit job ${job.jobNo}` : 'New job'}
      onClose={close}
      footer={<><label className="ts-check"><input type="checkbox" checked={form.checklistReceived} onChange={(e) => set({ checklistReceived: e.target.checked })} />Checklist received</label><span className="spacer" /><Button onClick={close}>Cancel</Button><Button variant="primary" disabled={saving} onClick={save}>Save</Button></>}
    >
      {leaving && <Alert tone="warn" action={<><Button size="sm" onClick={() => setLeaving(false)}>Keep editing</Button><Button size="sm" variant="danger" onClick={onClose}>Discard</Button></>}>Changes are not saved.</Alert>}
      {errors.length > 0 && <div className="ts-errors" role="alert">{errors.slice(0, 5).map((e) => <p key={e}>{e}</p>)}</div>}
      <div className="ts-form">
        {text('Job No *', 'jobNo', { autoFocus: !job })}
        {text('Buyer *', 'buyer', { list: 'ts-buyers' })}
        {text('Style', 'styleNo')}
        {text('Order pcs', 'orderQty', { inputMode: 'numeric' })}
        {text('Merchandiser', 'merchandiser', { list: 'ts-merch' })}
        {text('Ship date', 'shipmentDate', { type: 'date' })}
        {text('CCD', 'ccd', { type: 'date' })}
        {text('Line', 'sewingLine')}
        {text('Description', 'itemDescription')}
      </div>
      <datalist id="ts-buyers">{lists.buyer.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ts-merch">{lists.merchandiser.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ts-items">{lists.item.map((v) => <option key={v} value={v} />)}</datalist>
      <datalist id="ts-suppliers">{lists.supplier.map((v) => <option key={v} value={v} />)}</datalist>
      <div className="ts-bar">
        <h3>Items</h3>
        <Button size="sm" onClick={pasteButton}><ClipboardPaste size={14} />Paste from Excel</Button>
        <Button size="sm" onClick={() => set({ lines: [...form.lines, emptyLine()] })}><Plus size={14} />Add item</Button>
      </div>
      <div className="ts-scroll">
        <table className="ts-table ts-entry" data-no-export="true">
          <thead><tr><th>Item</th><th>Colour</th><th>Size</th><th>Unit</th><th>Required</th><th>Extra %</th><th>Supplier</th><th aria-label="Remove" /></tr></thead>
          <tbody
            onPaste={(e) => {
              const t = e.clipboardData.getData('text');
              if (!/[\t\n]/.test(t.trim())) return;
              e.preventDefault();
              const row = (e.target as HTMLElement).closest('tr');
              paste(t, row ? row.sectionRowIndex : form.lines.length);
            }}
          >
            {form.lines.map((l, i) => {
              const cell = (key: 'baseName' | 'colour' | 'size' | 'requiredQty' | 'wastagePct' | 'supplierName', label: string, over: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
                <td><input type="text" aria-label={`${label}, line ${i + 1}`} value={l[key]} onChange={(e) => setLine(i, { [key]: e.target.value })} {...over} /></td>
              );
              return (
                <tr key={l.id ?? `new-${i}`}>
                  {cell('baseName', 'Item', { list: 'ts-items' })}
                  {cell('colour', 'Colour')}
                  {cell('size', 'Size')}
                  <td><select aria-label={`Unit, line ${i + 1}`} value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value as TrimsUnit })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></td>
                  {cell('requiredQty', 'Required', { inputMode: 'decimal' })}
                  {cell('wastagePct', 'Extra %', { inputMode: 'decimal' })}
                  {cell('supplierName', 'Supplier', { list: 'ts-suppliers' })}
                  <td><button type="button" className="ts-icon" aria-label={`Remove line ${i + 1}`} disabled={hasStock(l)} title={hasStock(l) ? 'Already received' : 'Remove'} onClick={() => set({ lines: form.lines.filter((_, n) => n !== i) })}><Trash2 size={15} /></button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SidePanel>
  );
}
