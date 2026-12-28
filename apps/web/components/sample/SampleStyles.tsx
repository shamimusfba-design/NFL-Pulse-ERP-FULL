'use client';
import { ImagePlus, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtNum } from '../../lib/format';
import { shrink, storePictures } from '../../lib/pictures';
import type { Quick } from '../../lib/quick';
import { cutSamples, SampleData, SampleFilter, SampleLine, SHOW_HIT, SHOW_START, StyleLine } from '../../lib/sample-list';
import { LoadError, post, SidePanel, Text } from '../fabric/kit';
import { Badge, Button, DataGrid, GridColumn } from '../ui';
import { Files } from './Files';
import { FILE_KIND, JobFile } from './sample';
import { Words } from './room';
import { StyleForm } from './SamplePanel';
import { byDue, forView, sampleName, SampleFilters, ViewProps } from './SampleTracking';

type Line = StyleLine & { rows: SampleLine[]; now: SampleLine | null; colours: string[]; qty: number };
const patch = (key: string, body: object) => post('/merch/sample-tracking/style', { styleKey: key, ...body }, 'PATCH');
const putPicture = async (key: string, file: File) => { const { front } = await storePictures({ front: await shrink(file) }); await patch(key, { image: front }); };

/** The picture of a style. A click or a dropped file puts it on. */
function Picture({ row, can, big, onSaved }: { row: StyleLine; can: boolean; big?: boolean; onSaved: (t: string) => void }) {
  const [busy, setBusy] = useState(false), take = async (file?: File | null) => { if (!file || !can || busy) return; setBusy(true); try { await putPicture(row.key, file); onSaved(`Picture of ${row.styleNo} saved`); } catch (e: any) { onSaved(e.message || 'The picture could not be saved'); } finally { setBusy(false); } };
  const face = row.image ? <img src={row.image} alt={`Style ${row.styleNo}`} loading="lazy" /> : <span>{busy ? 'Uploading…' : can ? <><ImagePlus size={big ? 22 : 16} aria-hidden />{big && 'Add picture'}</> : '–'}</span>;
  return <div className={`sl-pic${big ? ' is-big' : ''}`} onClick={(e) => e.stopPropagation()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]); }}>
    {can ? <label title={row.image ? 'Change the picture' : 'Add a picture'}><input type="file" accept="image/*" aria-label={`Picture of ${row.styleNo}`} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />{face}</label> : face}
    {big && row.ownImage && can && <button type="button" className="pic-x" aria-label="Remove the picture" onClick={async () => { await patch(row.key, { image: '' }); onSaved('Picture removed'); }}><X size={14} /></button>}
  </div>;
}

/** Every style with its picture, artwork and samples. */
export function SampleStyles({ d, filter, setFilter, onOpen, onOwn, onSaved }: ViewProps & { onOwn: (id: string) => void }) {
  const [adding, setAdding] = useState(false);
  const rows = useMemo((): Line[] => {
    // The styles follow the filter of their samples; the figures on top belong to single samples.
    const by = new Map<string, SampleLine[]>(); for (const r of cutSamples(d.rows, filter, d.today, ['now'])) by.set(r.styleKey, [...(by.get(r.styleKey) || []), r]);
    const alone = (s: StyleLine) => { const q = filter.q.trim().toLowerCase(); return !d.rows.some((r) => r.styleKey === s.key) && (Object.keys(filter) as (keyof SampleFilter)[]).every((k) => !filter[k] || k === 'now' || (k === 'q' ? `${s.styleNo} ${s.styleName} ${s.buyer} ${s.merchandiser}`.toLowerCase().includes(q) : ['buyer', 'brand', 'merchandiser'].includes(k) && s[k as 'buyer'] === filter[k])); };
    return d.styles.filter((s) => by.has(s.key) || alone(s)).map((s) => { const l = [...(by.get(s.key) || [])].sort(byDue), colours = [...new Set(l.flatMap((r) => r.colours.map((c) => c.color)))]; return { ...s, rows: l, now: l[0] || null, colours, qty: l.reduce((n, r) => n + r.qty, 0) }; }).sort((a, b) => Number(!a.now || a.now.ended) - Number(!b.now || b.now.ended) || (a.now?.due || '9').localeCompare(b.now?.due || '9') || a.styleNo.localeCompare(b.styleNo));
  }, [d, filter]);
  const columns: GridColumn<Line>[] = [
    { key: 'buyer', header: 'Buyer', width: 108, value: (r) => r.buyer }, { key: 'styleNo', header: 'Style', width: 176, value: (r) => r.styleNo }, { key: 'picture', header: 'Picture', width: 76, filterable: false, value: (r) => (r.image ? 'Yes' : 'No'), render: (r) => <Picture row={r} can={d.can.picture} onSaved={onSaved} /> }, { key: 'styleName', header: 'Style name', width: 170, value: (r) => r.styleName || '' }, { key: 'brand', header: 'Sub-brand', width: 140, value: (r) => r.brand }, { key: 'merchandiser', header: 'Merchandiser', width: 118, value: (r) => r.merchandiser || '' },
    { key: 'samples', header: 'Samples', width: 140, value: (r) => [...new Set(r.rows.map(sampleName))].join(', ') }, { key: 'colours', header: 'Colours', width: 82, numeric: true, value: (r) => r.colours.length || null, render: (r) => <span title={r.colours.join('\n')}>{r.colours.length ? fmtNum(r.colours.length) : ''}</span> }, { key: 'qty', header: 'Sample qty', width: 92, numeric: true, total: true, unit: 'pcs', value: (r) => r.qty || null },
    { key: 'due', header: 'Due', width: 92, value: (r) => fmtDate(r.now?.due), order: (r) => r.now?.due || '9', render: (r) => <span className={r.now?.delayed ? 'mj-bad' : undefined}>{fmtDate(r.now?.due)}</span> }, { key: 'status', header: 'Present status', width: 146, value: (r) => r.now?.now.join(' + ') || (r.stage === 'DESIGN' ? 'Design' : ''), render: (r) => (r.now ? <Words words={r.now.now} late={r.now.delayed} /> : r.stage === 'DESIGN' ? <Badge tone="mid">Design</Badge> : '') },
    { key: 'artwork', header: 'Artwork', width: 86, numeric: true, value: (r) => r.artwork || null }, { key: 'files', header: 'All files', width: 82, numeric: true, value: (r) => r.files || null }, { key: 'start', header: 'Started as', width: 112, value: (r) => (r.start ? SHOW_START[r.start] : '') }, { key: 'hit', header: 'Order', width: 124, value: (r) => (r.hit ? SHOW_HIT[r.hit] : ''), render: (r) => (r.hit ? <Badge tone={r.hit === 'ORDERED' ? 'done' : r.hit === 'DROPPED' ? 'balance' : 'quiet'}>{SHOW_HIT[r.hit]}</Badge> : '') },
  ];
  const quick: Quick<Line>[] = [{ key: 'nopic', label: 'No picture', tone: 'amber', test: (r) => !r.image }, { key: 'noart', label: 'No artwork', tone: 'amber', test: (r) => !r.artwork }, { key: 'nostart', label: 'Offer or development not set', tone: null, test: (r) => !r.start && r.rows.some((x) => x.group === 'SMS') }, { key: 'yes', label: 'Order confirmed', tone: 'green', test: (r) => r.hit === 'ORDERED' }, { key: 'open', label: 'No order yet', tone: null, test: (r) => r.hit === 'OPEN' }, { key: 'drop', label: 'Dropped', tone: 'red', test: (r) => r.hit === 'DROPPED' }];
  return <>
    <SampleFilters d={d} filter={filter} setFilter={setFilter} />
    <DataGrid storageKey="sample-styles" exportName="sample-styles" rows={rows} columns={forView(d, columns)} rowKey={(r) => r.key} frozenColumns={3} quick={quick} onRowClick={(r) => onOpen(r.key)} emptyText="No style here" toolbarLeft={d.can.merch && <Button variant="primary" onClick={() => setAdding(true)}>+ Tech pack</Button>} />
    {adding && <StyleForm onClose={() => setAdding(false)} onDone={(text, row) => { setAdding(false); onSaved(text); onOwn(row.id); }} />}
  </>;
}

/** One style: picture, artwork and papers, how it began, the buyer's decision and its samples. */
export function StyleCard({ row, d, onClose, onOwn, onSaved }: { row: StyleLine; d: SampleData; onClose: () => void; onOwn: () => void; onSaved: (t: string) => void }) {
  const [files, setFiles] = useState<JobFile[] | null>(null), [error, setError] = useState(''), rows = d.rows.filter((r) => r.styleKey === row.key).sort(byDue), asked = rows.some((r) => r.group === 'SMS' || r.group === 'PP'), [f, setF] = useState({ start: row.start || '', decision: row.decision || '', why: '' });
  const load = useCallback(async () => { try { setFiles((await api(`/merch/sample-tracking/files?scope=${d.view}&style=${encodeURIComponent(row.key)}`)).files); setError(''); } catch (e: any) { setError(e.message); } }, [row.key, d.view]);
  useEffect(() => { load(); }, [load]);
  // The decision on a style that is entered in the ERP is made on its own form, where the next step opens.
  const decides = asked && !row.sampleStyleId && !row.jobs.length, changed = f.start !== (row.start || '') || f.decision !== (row.decision || '');
  const save = async () => { await patch(row.key, { ...(f.start !== (row.start || '') && { start: f.start }), ...(f.decision !== (row.decision || '') && { decision: f.decision, decisionNote: f.why || undefined }) }); onSaved(`${row.styleNo} saved`); onClose(); };
  const chips = (name: string, k: 'start' | 'decision', list: [string, string][]) => <div className="fl-f fl-wide">{name}<div className="fl-chips">{list.map(([v, l]) => <button key={v} type="button" aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: f[k] === v ? '' : v })}>{l}</button>)}</div></div>;
  return (
    <SidePanel title={`${row.buyer} · ${row.styleNo}`} onClose={onClose} onSave={d.can.merch ? save : undefined} disabled={!changed || (f.decision === 'DROP' && row.decision !== 'DROP' && !f.why.trim())} extra={row.sampleStyleId && d.view !== 'team' ? <Button type="button" variant="primary" onClick={onOwn}>Open style</Button> : null}>
      <div className="fl-wide sl-style"><Picture row={row} can={d.can.picture} big onSaved={onSaved} />
        <div><p className="ot-now">{row.styleName || row.styleNo}</p><p className="ot-facts">{[row.brand, row.merchandiser, row.jobs.length ? `Job ${row.jobs.map((j) => displayJobNo(j, row.buyer)).join(', ')}` : ''].filter(Boolean).join(' · ')}</p>{row.hit && <p><Badge tone={row.hit === 'ORDERED' ? 'done' : row.hit === 'DROPPED' ? 'balance' : 'quiet'}>{SHOW_HIT[row.hit]}</Badge></p>}</div></div>
      <LoadError error={error} retry={load} />
      <div className="fl-f fl-wide">Artwork and papers<Files files={files || []} owner={row.sampleStyleId ? { sampleStyleId: row.sampleStyleId } : { styleKey: row.key }} kinds={[...FILE_KIND].sort((a, b) => Number(b[0] === 'ARTWORK') - Number(a[0] === 'ARTWORK'))} readOnly={!d.can.picture} onChange={async () => { await load(); onSaved(`File of ${row.styleNo} saved`); }} /></div>
      {d.can.merch && chips('Started as', 'start', Object.entries(SHOW_START))}
      {d.can.merch && decides && chips("Buyer's decision", 'decision', [['ORDER', 'Order confirmed'], ['DROP', 'Dropped']])}
      {f.decision === 'DROP' && row.decision !== 'DROP' && <label className="fl-f fl-wide">Why<Text required maxLength={300} value={f.why} onText={(why) => setF({ ...f, why })} /></label>}
      {rows.length > 0 && <table className="sl-colours fl-wide"><thead><tr><th>Sample type</th><th>Colours</th><th>Qty</th><th>Due</th><th>Status</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td>{sampleName(r)}</td><td>{r.colours.map((c) => c.color).join(', ')}</td><td>{fmtNum(r.qty)}</td><td>{fmtDate(r.due)}</td><td><Words words={r.now} late={r.delayed} /></td></tr>)}</tbody></table>}
    </SidePanel>
  );
}
