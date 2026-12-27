'use client';
import { Ruler, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { CadPart, CadState, Colour, EMPTY, grossOf, isUsed, kgOf, Line, netOf, toLine, toPart } from '../../lib/cad';
import { cadParts } from '../../lib/cad';
import { cadLines, SheetFabric } from '../../lib/po-sheet';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { sum } from '../../lib/yarn';
import { Facts, Field, LoadError, Num, Pick, post, SidePanel, Text } from '../fabric/kit';
import '../merch/merch.css';
import { Files } from '../sample/Files';
import type { JobFile } from '../sample/sample';
import { Alert, Badge, Button } from '../ui';
import './cad.css';

type Version = { version: number; qty: number; kgDz: number; finishKg: number; parts: CadPart[]; reason: string | null; remarks: string | null; by: string | null; at: string };
type Job = { can: boolean; canFile: boolean; orderId: string; imageUrl: string | null; backImageUrl?: string | null; bottomImageUrl?: string | null; bottomBackImageUrl?: string | null; jobNo: string; buyer: string; styleNo: string; item: string | null; qty: number; shipDate: string | null; state: CadState; note: string | null; colours: Colour[]; parts: CadPart[]; /** fabrics that the buyer's PO sheet names */ sheetFabrics?: SheetFabric[]; remarks: string; /** the merchandiser says the garment has lace */ hasLace?: boolean; lace?: { name: string; metersPerPc: number }[]; finishKg: number | null; sheet: string | null; sheetKg: number | null; files: JobFile[]; versions: Version[]; like: { styleId: string; jobNo: string; buyer: string; styleNo: string; parts: CadPart[] }[] };
const KINDS: [string, string][] = [['MARKER', 'Marker'], ['PATTERN', 'Pattern'], ['MEASUREMENT', 'Measurement sheet'], ['OTHER', 'Other']];
const NO_LACE = { name: '', m: '' };
const d2 = (v: number) => (v ? fmtNum(v, 3) : '');

/** Consumption of one style: a line per part, by kg per dozen or from the marker. The kg of the order is worked out while typing. */
export function CadPanel({ styleId, fabrics = [], onClose, onSaved }: { styleId: string; /** fabric names already used */ fabrics?: string[]; onClose: () => void; onSaved: (text: string) => void }) {
  const [j, setJ] = useState<Job | null>(null), [lines, setLines] = useState<Line[]>([{ ...EMPTY, part: 'Body' }]), [first, setFirst] = useState(''), [remarks, setRemarks] = useState(''), [lace, setLace] = useState<{ name: string; m: string }[]>([NO_LACE]), [reason, setReason] = useState(''), [error, setError] = useState('');
  const load = useCallback(async (keep = false) => {
    try {
      const x: Job = await api(`/cad/jobs/${styleId}`); if (!Array.isArray(x?.versions)) throw new Error('The ERP server is not connected'); setJ(x); setError(''); if (keep) return;
      const from = x.parts.length ? x.parts : cadLines(x.sheetFabrics), l = from.length ? from.map((p) => toLine(p, x.colours)) : [{ ...EMPTY, part: 'Body' }]; setLines(l); setLace(x.lace?.length ? x.lace.map((z) => ({ name: z.name, m: String(z.metersPerPc) })) : [NO_LACE]); setRemarks(x.remarks); setFirst(JSON.stringify(l.map(toPart)));
    } catch (e: any) { setError(e.message); }
  }, [styleId]);
  useEffect(() => { load(); }, [load]);
  const used = lines.filter(isUsed), total = useMemo(() => (j ? sum(used, (l) => kgOf(l, j.colours, j.qty)) : 0), [used, j]);
  if (!j) return <SidePanel title="Consumption" onClose={onClose}><div className="fl-wide"><LoadError error={error} retry={() => load()} /></div></SidePanel>;
  const set = (i: number, x: Partial<Line>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l))), done = j.state === 'DONE' || j.state === 'RECHECK', changed = JSON.stringify(used.map(toPart)) !== first;
  const laces = lace.filter((l) => l.name.trim() || l.m), laceOk = !j.hasLace || (laces.length > 0 && laces.every((l) => l.name.trim() && Number(l.m) > 0)), setLaceAt = (i: number, x: Partial<{ name: string; m: string }>) => setLace(lace.map((l, k) => (k === i ? { ...l, ...x } : l)));
  const copy = (id: string) => { const from = id.startsWith('v') ? j.versions.find((v) => `v${v.version}` === id)?.parts : j.like.find((x) => x.styleId === id)?.parts; if (from) setLines(from.map((p) => toLine(p, j.colours))); };
  const sources: [string, string][] = [...j.versions.slice(1).map((v) => [`v${v.version}`, `Version ${v.version}, ${fmtDate(v.at)}`] as [string, string]), ...j.like.map((x) => [x.styleId, `${displayJobNo(x.jobNo, x.buyer)} · ${x.styleNo}`] as [string, string])];
  const save = async () => { const r = await post(`/cad/jobs/${styleId}`, { parts: used.map(toPart), ...(j.hasLace ? { lace: laces.map((l) => ({ name: l.name.trim(), metersPerPc: Number(l.m) })) } : {}), remarks, ...(done && changed ? { reason } : {}) }, 'PUT'); onSaved(`${displayJobNo(j.jobNo, j.buyer)}: ${fmtNum(r.finishKg)} kg confirmed${r.sheetOutdated ? '. The fabric order sheet has the old kg' : ''}`); };
  const head: [string, React.ReactNode][] = [['Item', j.item], ['Order', `${fmtNum(j.qty)} pcs`], ['Ship date', fmtDate(j.shipDate)], ['Colours', j.colours.map((c) => `${c.colour} ${fmtNum(c.qty)}`).join(', ')], ['PO sheet', j.sheetFabrics?.map((f) => f.note).filter(Boolean).join(', ')]];
  return (
    <SidePanel title={`${displayJobNo(j.jobNo, j.buyer)} · ${j.styleNo}`} onClose={onClose} onSave={j.can ? save : undefined} saveLabel={j.state === 'RECHECK' && !changed ? 'Confirm again' : 'Confirm'} disabled={!used.length || !laceOk || (done && changed && !reason.trim())}
      extra={done ? <Button type="button" onClick={() => window.open(`/print/fabric-order-sheet/${j.orderId}`, '_blank')}>Print</Button> : null}>
      <div className="fl-wide mj-wide cd-form">
        <LoadError error={error} retry={() => load(true)} />
        <div className="cd-pics">{j.imageUrl && <img className="cd-pic" src={j.imageUrl} alt={j.styleNo} />}{([[j.backImageUrl, 'back'], [j.bottomImageUrl, 'bottom'], [j.bottomBackImageUrl, 'bottom back']] as const).map(([src, name]) => src && <img key={name} className="cd-pic" src={src} alt={`${j.styleNo}, ${name}`} />)}</div>
        <Facts rows={head} />
        {j.state === 'RECHECK' && <Alert tone="warn">{!laceOk ? 'Lace consumption pending' : j.note ? `Quantity changed: ${j.note} pcs` : 'Check the consumption again'}</Alert>}
        {j.sheetKg && j.finishKg && Math.abs(j.finishKg - j.sheetKg) > Math.max(1, j.sheetKg * 0.01) && (j.sheet === 'SENT' || j.sheet === 'DONE') ? <Alert tone="danger">{`The fabric order sheet was made with ${fmtNum(j.sheetKg)} kg`}</Alert> : null}
        {j.can && sources.length > 0 && <Field label="Copy from"><Pick value="" onText={copy} empty="Select" options={sources} /></Field>}
        <datalist id="cd-parts">{cadParts(j.item).map((p) => <option key={p} value={p} />)}</datalist><datalist id="cd-fabrics">{fabrics.map((p) => <option key={p} value={p} />)}</datalist>
        <fieldset disabled={!j.can}>
          {lines.map((l, i) => <section key={i} className="cd-part" aria-label={`Part ${i + 1}`}>
            <div className="cd-row">
              <Field label="Part"><Text list="cd-parts" value={l.part} onText={(part) => set(i, { part })} /></Field><Field label="Fabric"><Text list="cd-fabrics" value={l.fabric} onText={(fabric) => set(i, { fabric })} /></Field><Field label="Composition"><Text value={l.comp} onText={(comp) => set(i, { comp })} /></Field>
              <Field label="GSM"><Num value={l.gsm} onText={(gsm) => set(i, { gsm })} /></Field><Field label="Dia"><Text value={l.dia} onText={(dia) => set(i, { dia })} /></Field>
            </div>
            <div className="cd-row cd-kg">
              {l.byMarker ? <><Field label="Marker length, m"><Num value={l.lengthM} onText={(lengthM) => set(i, { lengthM })} /></Field><Field label="Fabric width, inch"><Num value={l.widthIn} onText={(widthIn) => set(i, { widthIn })} /></Field><Field label="Garments in marker"><Num step={1} value={l.pcs} onText={(pcs) => set(i, { pcs })} /></Field><Field label="Kg / dozen"><Text readOnly value={d2(netOf(l))} onText={() => null} /></Field></>
                : <Field label="Kg / dozen"><Num value={l.net} onText={(net) => set(i, { net })} /></Field>}
              <Field label="Wastage %"><Num value={l.waste} onText={(waste) => set(i, { waste })} /></Field>
              <output><b>{fmtNum(kgOf(l, j.colours, j.qty))} kg</b><span>{d2(grossOf(l)) || '0'} kg / dozen</span></output>
              {j.can && <span className="cd-act"><Button type="button" size="sm" aria-pressed={l.byMarker} onClick={() => set(i, l.byMarker ? { byMarker: false, net: String(netOf(l) || '') } : { byMarker: true })}><Ruler size={14} aria-hidden />&nbsp;Marker</Button>{lines.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label={`Remove ${l.part || 'part'}`} onClick={() => setLines(lines.filter((_, k) => k !== i))}><X size={14} /></Button>}</span>}
            </div>
            {j.colours.length > 1 && <div className="fl-chips" role="group" aria-label="Colours that use this part"><button type="button" aria-pressed={!l.colors.length} onClick={() => set(i, { colors: [] })}>All colours</button>{j.colours.map((c) => <button type="button" key={c.colour} aria-pressed={l.colors.includes(c.colour)} onClick={() => set(i, { colors: l.colors.includes(c.colour) ? l.colors.filter((x) => x !== c.colour) : [...l.colors, c.colour] })}>{c.colour}</button>)}</div>}
          </section>)}
        </fieldset>
        <div className="cd-total">{j.can && <Button type="button" size="sm" onClick={() => setLines([...lines, EMPTY])}>+ Part</Button>}<span /><strong>{fmtNum(total)} kg</strong><span>{j.qty ? `${d2((total * 12) / j.qty) || '0'} kg / dozen` : ''}</span></div>
        {j.hasLace && <fieldset disabled={!j.can}><section className="cd-part" aria-label="Lace"><h3 className="fb-h">Lace <Badge tone={laceOk ? 'done' : 'balance'}>{laceOk ? 'Entered' : 'Pending'}</Badge></h3>
          {lace.map((l, i) => <div key={i} className="cd-row"><Field label="Lace"><Text maxLength={120} value={l.name} onText={(name) => setLaceAt(i, { name })} /></Field><Field label="Metres / pc"><Num value={l.m} onText={(m) => setLaceAt(i, { m })} /></Field></div>)}
          {j.can && <Button type="button" size="sm" style={{ justifySelf: 'start' }} onClick={() => setLace([...lace, NO_LACE])}>+ Lace</Button>}</section></fieldset>}
        {done && changed && j.can && <Field label="Why it changes" wide><Text required maxLength={300} value={reason} onText={setReason} /></Field>}
        <Field label="Remarks" wide><Text maxLength={500} readOnly={!j.can} value={remarks} onText={setRemarks} /></Field>
        <Files files={j.files} owner={{ styleId }} kinds={KINDS} readOnly={!j.canFile} onChange={() => load(true)} />
        {j.versions.length > 0 && <table className="mj-table" aria-label="Versions"><thead><tr><th>Version</th><th className="n">Order</th><th className="n">Kg / dozen</th><th className="n">Kg</th><th>By</th><th>Reason</th></tr></thead><tbody>{j.versions.map((v) => <tr key={v.version}><td>{v.version} · {fmtDate(v.at)}</td><td className="n">{fmtNum(v.qty)}</td><td className="n">{fmtNum(v.kgDz, 3)}</td><td className="n">{fmtNum(v.finishKg)}</td><td>{v.by}</td><td>{v.reason}</td></tr>)}</tbody></table>}
      </div>
    </SidePanel>
  );
}
