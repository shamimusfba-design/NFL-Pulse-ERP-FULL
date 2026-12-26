'use client';
import { DateInput } from '../ui/DateInput';
import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmtNum } from '../../lib/format';
import { Alert, Button, useUnsaved } from '../ui';
import { PROCESS, Process, SHIP_MODE, StyleHit, todayDhaka } from './floor';
import { StylePicker } from './StylePicker';

export type LineOption = { id: string; label: string };
const num = (v: string) => Math.max(0, Math.round(Number(v) || 0));

/** One production entry. After saving, the job stays selected so the next colour, hour or challan is quick to type. */
export function EntryPanel({ process, lines, initial, start, party, onClose, onSaved }: { process: Process; lines: LineOption[]; initial?: StyleHit | null; start?: { color?: string; lineId?: string; table?: string }; party?: string; onClose: () => void; onSaved: (text: string) => void }) {
  const def = PROCESS[process];
  const [style, setStyle] = useState<StyleHit | null>(initial || null);
  const [color, setColor] = useState(start?.color || '');
  const [date, setDate] = useState(todayDhaka());
  const [f, setF] = useState({ qty: '', rejectQty: '', table: start?.table || '', fabricKg: '', lineId: start?.lineId || '', hour: '', cartons: '', party: party || '', challanNo: '', poNo: '', shipMode: '', remarks: '' });
  const [sizes, setSizes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const { leave, clean, watch, ask } = useUnsaved(onClose);
  useEffect(() => { setColor(style?.colors.length === 1 ? style.colors[0].color : style && style === initial && start?.color ? start.color : ''); setSizes({}); setF((x) => ({ ...x, poNo: style?.pos?.length === 1 ? style.pos[0] : '' })); }, [style?.styleId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [parties, setParties] = useState<string[]>([]);
  useEffect(() => { if (def.party) api(`/production/parties?process=${process}`).then((r) => Array.isArray(r) && setParties(r)).catch(() => {}); }, [def.party, process]);

  const [tables, setTables] = useState<{ code: string; floor: string }[]>([]);
  useEffect(() => { if (def.table) api('/production/cutting/tables').then((r) => Array.isArray(r) && setTables(r)).catch(() => {}); }, [def.table]);

  const useSizes = Boolean(def.sizes && style?.sizes.length);
  const sizeTotal = useMemo(() => Object.values(sizes).reduce((s, v) => s + num(v), 0), [sizes]);
  const qty = useSizes && sizeTotal ? sizeTotal : num(f.qty);
  const picked = style?.colors.find((c) => c.color === color);
  // Goods come back from a supplier that holds them; with one holder there is nothing to choose.
  const held = picked?.holders, one = held?.length === 1 ? held[0].party : '';
  useEffect(() => { if (one) setF((x) => ({ ...x, party: one })); }, [one]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!style) return setError('Select the job');
    if (!color.trim()) return setError('Select the colour');
    if (picked?.holders?.length && !picked.holders.some((h) => h.party === f.party)) return setError(`Select the ${def.party!.toLowerCase()}`);
    setBusy(true); setError('');
    try {
      const entry = {
        process, date, styleId: style.styleId, color, qty, rejectQty: num(f.rejectQty), lineId: f.lineId || undefined, table: f.table || undefined, fabricKg: f.fabricKg ? Number(f.fabricKg) : undefined, hour: f.hour ? Number(f.hour) : undefined, cartons: def.cartons && num(f.cartons) ? num(f.cartons) : undefined,
        party: f.party || undefined, challanNo: f.challanNo || undefined, poNo: f.poNo || undefined, shipMode: f.shipMode || undefined, remarks: f.remarks || undefined, sizes: useSizes && sizeTotal ? Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, num(v)])) : undefined,
      };
      const res = await api('/production/entries', { method: 'POST', body: JSON.stringify({ entries: [entry] }) });
      onSaved([`${def.label}: ${fmtNum(qty)} pcs saved`, ...(res.warnings || [])].join('. '));
      setF((x) => ({ ...x, qty: '', rejectQty: '', fabricKg: '', cartons: '', remarks: '', hour: x.hour ? String(Math.min(16, Number(x.hour) + 1)) : '' }));
      setSizes({}); clean();
      const fresh = await api(`/production/styles?q=${encodeURIComponent(style.jobNo)}&process=${process}`).catch(() => []);
      const same = Array.isArray(fresh) && fresh.find((s: StyleHit) => s.styleId === style.styleId);
      if (same) setStyle(same);
    } catch (err: any) {
      setError(err.message || 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fl-back" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <form className="fl-panel" onSubmit={save} {...watch} role="dialog" aria-modal="true" aria-label={def.label}>
        <header><h2>{def.label}</h2><Button type="button" variant="quiet" size="sm" aria-label="Close" onClick={leave}>✕</Button></header>
        <div className="body">
          <StylePicker value={style} onChange={setStyle} process={process} />
          {style && <>
            <div className="fl-f fl-wide">Colour
              {style.colors.length > 0 && (
                <div className="fl-chips">
                  {style.colors.map((c) => (
                    <button type="button" key={c.color} aria-pressed={c.color === color} onClick={() => setColor(c.color)}>{c.color}<small>{c.available === null ? (c.qty ? `${fmtNum(c.qty)} ordered` : '') : `${fmtNum(c.available)} available`}</small></button>
                  ))}
                </div>
              )}
              {!style.sizes.length && <input className="fl-input" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Colour" />}
            </div>
            <label className="fl-f">Date<DateInput className="fl-input" max={todayDhaka()} value={date} onChange={(e) => setDate(e.target.value)} required /></label>
            {def.table && <label className="fl-f">Cutting table
              <select className="fl-input" value={f.table} onChange={set('table')}><option value="">Select</option>{tables.map((t) => <option key={t.code} value={t.code}>{t.code} · {t.floor}</option>)}</select>
            </label>}
            {def.line && <label className="fl-f">Line
              <select className="fl-input" value={f.lineId} onChange={set('lineId')} required><option value="">Select</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select>
            </label>}
            {def.hour && <label className="fl-f">Hour
              <select className="fl-input" value={f.hour} onChange={set('hour')}><option value="">Full day</option>{Array.from({ length: 16 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select>
            </label>}
            {useSizes && (
              <div className="fl-f fl-wide">Sizes
                <div className="fl-sizes">{style.sizes.map((s) => <label key={s} className="fl-f">{s}<input className="fl-input fl-num" type="number" min={0} inputMode="numeric" value={sizes[s] || ''} onWheel={(e) => e.currentTarget.blur()} onChange={(e) => setSizes((x) => ({ ...x, [s]: e.target.value }))} /></label>)}</div>
              </div>
            )}
            <label className="fl-f">Quantity (pcs)
              <input className="fl-input fl-num" type="number" min={0} inputMode="numeric" value={useSizes && sizeTotal ? sizeTotal : f.qty} readOnly={useSizes && sizeTotal > 0} onWheel={(e) => e.currentTarget.blur()} onChange={set('qty')} max={picked?.available ?? undefined} />
            </label>
            {def.table && <label className="fl-f">Fabric used (kg)<input className="fl-input fl-num" type="number" min={0} step="any" inputMode="decimal" value={f.fabricKg} onWheel={(e) => e.currentTarget.blur()} onChange={set('fabricKg')} /></label>}
            {def.cartons && <label className="fl-f">Cartons<input className="fl-input fl-num" type="number" min={0} inputMode="numeric" value={f.cartons} onWheel={(e) => e.currentTarget.blur()} onChange={set('cartons')} /></label>}
            {def.reject && <label className="fl-f">Reject (pcs)<input className="fl-input fl-num" type="number" min={0} inputMode="numeric" value={f.rejectQty} onWheel={(e) => e.currentTarget.blur()} onChange={set('rejectQty')} /></label>}
            {picked?.holders && <div className="fl-f fl-wide">{def.party} with these pieces
              {picked.holders.length ? <div className="fl-chips">{picked.holders.map((h) => <button type="button" key={h.party} aria-pressed={f.party === h.party} onClick={() => setF((x) => ({ ...x, party: h.party }))}>{h.party}<small>{fmtNum(h.qty)} pcs</small></button>)}</div> : <b>None</b>}
            </div>}
            {def.party && !picked?.holders?.length && <label className="fl-f">{def.party}<input className="fl-input" value={f.party} onChange={set('party')} required={process !== 'SHIP'} list="fl-parties" /><datalist id="fl-parties">{parties.map((n) => <option key={n} value={n} />)}</datalist></label>}
            {def.challan && <label className="fl-f">{def.challan}<input className="fl-input" value={f.challanNo} onChange={set('challanNo')} required /></label>}
            {process === 'SHIP' && <>
              {!!style.pos?.length && <label className="fl-f">PO<select className="fl-input" value={f.poNo} onChange={set('poNo')}><option value="">By ship date</option>{style.pos.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>}
              <label className="fl-f">Mode<select className="fl-input" value={f.shipMode} onChange={set('shipMode')} required><option value="">Select</option>{SHIP_MODE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            </>}
            <label className="fl-f fl-wide">Remarks<input className="fl-input" value={f.remarks} onChange={set('remarks')} maxLength={300} /></label>
          </>}
          {error && <div className="fl-wide"><Alert tone="danger">{error}</Alert></div>}
        </div>
        <footer>{ask || <><Button type="button" onClick={leave}>Close</Button><Button type="submit" variant="primary" disabled={busy || !style}>{busy ? 'Saving…' : 'Save'}</Button></>}</footer>
      </form>
    </div>
  );
}
