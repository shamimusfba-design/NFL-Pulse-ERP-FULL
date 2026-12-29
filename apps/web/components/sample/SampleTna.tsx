'use client';
import { Check, Undo2, Printer } from 'lucide-react';
import Link from 'next/link';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, Lead, SampleData, SampleLine, TnaState } from '../../lib/sample-list';
import { LoadError, post, SidePanel, Text } from '../fabric/kit';
import { leftOf } from '../../lib/quota';
import { QuotaBadge, QuotaCheck, quotaState } from '../quota/QuotaCheck';
import { Badge, Button, DataGrid, GridColumn, Info } from '../ui';
import { Words } from './room';
import { byDue, Colours, forView, sampleColumns, sampleName, SampleFilters, TYPE_QUICK, ViewProps } from './SampleTracking';

const STATE: Record<Exclude<TnaState, ''> | 'BACK', [string, 'mid' | 'balance' | 'info' | 'done', string]> = { TO_APPROVE: ['To approve', 'mid', 'fl-amber'], RETURNED: ['Returned by a section', 'balance', 'fl-red'], BACK: ['Returned by Planning', 'balance', 'fl-red'], WITH_SECTIONS: ['With sections', 'info', 'fl-blue'], ACCEPTED: ['Accepted', 'done', 'fl-green'] };
const GROUP: Record<string, string> = { SMS: 'SMS', PP: 'PP', DEV: 'Offer / Development', OTHER: 'Others' };
/** Where the work order is. One that Planning sent back waits for its merchandiser. */
const stateOf = (r: SampleLine): keyof typeof STATE | '' => r.tnaState || (r.now[0] === 'Returned by Planning' ? 'BACK' : '');
const waitsFor = (r: SampleLine) => (r.tnaState === 'WITH_SECTIONS' ? Object.keys(r.tna || {}).filter((s) => r.tna![s] && r.answers[s]?.status !== 'ACCEPTED') : []);
/** Days since the work order came to those who have to answer. After one day it is red. */
const waited = (r: SampleLine) => (['TO_APPROVE', 'WITH_SECTIONS'].includes(r.tnaState) && r.askedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(r.askedAt)) / 864e5)) : null);
/** Styles the sub-brand may still order when this one is approved: the tightest of its sample types. */
const quotaLeft = (r: SampleLine) => (r.quota?.limits || []).map((l) => leftOf(l.after, l.quota)).filter((n): n is number => n !== null).sort((a, b) => a - b)[0] ?? null;
/** Sections of this user that have not answered. */
const toAnswer = (r: SampleLine, mine: string[]) => (['WITH_SECTIONS', 'RETURNED'].includes(r.tnaState) ? mine.filter((s) => r.tna?.[s] && !r.answers[s]) : []);

/** The T&A of every sample: made by itself from the days of each section, approved by Planning, accepted by the sections. */
export function SampleTna({ d, filter, setFilter, onOpen, onSaved, left, start = '' }: ViewProps & { left?: React.ReactNode; /** the requests that are shown first */ start?: string }) {
  const [state, setState] = useState(start), [paper, setPaper] = useState(false), [leads, setLeads] = useState(false), [busy, setBusy] = useState(false), { today } = d, mine = d.can.answer, open = useMemo(() => cutSamples(d.rows, { ...filter, now: '' }, today).filter(stateOf).sort(byDue), [d.rows, filter, today]), rows = state ? open.filter((r) => stateOf(r) === state) : open;
  const columns = useMemo((): GridColumn<SampleLine>[] => { const c = sampleColumns(today); return [
    c.buyer, c.styleNo, c.picture, c.kind, ...(d.rows.some((r) => r.quota) ? [{ key: 'quota', header: 'Quota', width: 126, value: (r: SampleLine) => quotaState(r.quota), render: (r: SampleLine) => <QuotaBadge check={r.quota} /> }, { key: 'quotaLeft', header: 'Quota left', width: 88, numeric: true, value: quotaLeft, render: (r: SampleLine) => { const n = quotaLeft(r); return n === null ? '' : <span className={n < 0 ? 'mj-bad' : undefined}>{n < 0 ? `${fmtNum(-n)} over` : fmtNum(n)}</span>; } }] : []),
    { key: 'order', header: 'Work order', width: 160, value: (r) => r.workOrderNo || r.sheetNo || '', render: (r) => { const no = r.workOrderNo || r.sheetNo; return no ? <a className="sl-print" href={`/print/sample-order/${encodeURIComponent(no)}`} target="_blank" rel="noreferrer" title={`Print ${no}`} onClick={(e) => e.stopPropagation()}><Printer size={14} aria-hidden />{no}</a> : ''; } }, c.due, { key: 'tnaState', header: 'Request', width: 158, value: (r) => { const k = stateOf(r); return k ? STATE[k][0] : ''; }, render: (r) => { const k = stateOf(r); return k ? <Badge tone={STATE[k][1]}>{STATE[k][0]}</Badge> : ''; } },
    { key: 'wait', header: 'Days waiting', width: 88, numeric: true, value: waited, render: (r) => { const n = waited(r); return n === null ? '' : <span className={n >= 1 ? 'mj-bad' : undefined} title={waitsFor(r).join(', ')}>{fmtNum(n)}</span>; } },
    ...d.lead.sections.map((s): GridColumn<SampleLine> => ({ key: s, header: s, band: 'Section finishes on', width: 96, value: (r) => (r.tna?.[s] ? fmtDate(r.tna[s]!.e) : ''), order: (r) => r.tna?.[s]?.e || '9', render: (r) => { const x = r.tna?.[s], a = r.answers[s]; if (!x) return <span className="ot-plan">–</span>; return <span className={`sl-day${r.tnaState === 'TO_APPROVE' ? ' is-auto' : ''}`} title={`${fmtDate(x.s)} to ${fmtDate(x.e)}${a ? `, ${a.status === 'ACCEPTED' ? 'accepted' : 'returned'}${a.by ? ` by ${a.by}` : ''}${a.note ? `: ${a.note}` : ''}` : ''}`}>{fmtDay(x.e)}{a?.status === 'ACCEPTED' ? <Check size={14} className="ot-done" aria-label="Accepted" /> : a ? <Undo2 size={14} className="mj-bad" aria-label="Returned" /> : null}</span>; } })),
    { key: 'missing', header: 'Days short', width: 92, numeric: true, value: (r) => r.missing || null, render: (r) => (r.missing ? <span className="mj-bad">{fmtNum(r.missing)}</span> : '') }, c.received, c.colours, c.qty, c.status, { key: 'waits', header: 'Not accepted by', width: 190, value: (r) => (r.tnaState === 'TO_APPROVE' ? 'Planning' : waitsFor(r).join(', ')) }, c.merchandiser, { ...c.brand, hiddenByDefault: true }, { ...c.jobNo, hiddenByDefault: true },
  ]; }, [today, d.lead.sections, d.rows]);
  const quick: Quick<SampleLine>[] = [...(mine.length ? [{ key: 'mine', label: 'To accept', tone: 'blue' as const, test: (r: SampleLine) => !!toAnswer(r, mine).length }] : []), { key: 'old', label: 'Waiting over 1 day', tone: 'red', test: (r) => (waited(r) ?? 0) >= 1 }, { key: 'short', label: 'Short of days', tone: 'red', test: (r) => r.missing > 0 && r.tnaState === 'TO_APPROVE' }, ...TYPE_QUICK.filter((q) => open.some(q.test))];
  const send = async (path: string, body: object, done: (r: any) => string) => { setBusy(true); try { onSaved(done(await post(`/merch/sample-tracking/${path}`, body))); } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } };
  const approve = (l: SampleLine[]) => send('tna', { ids: l.map((r) => r.id), paper }, (r) => `${fmtNum(r.done)} approved${r.refused.length ? `, ${fmtNum(r.refused.length)} not: ${r.refused[0].styleNo} ${r.refused[0].why}` : ''}`), accept = (l: SampleLine[]) => send('answer', { ids: l.map((r) => r.id), ok: true }, () => `${fmtNum(l.length)} accepted`);
  return <>
    <div className="fl-kpis sl-now" role="group" aria-label="T&A">{(Object.keys(STATE) as (keyof typeof STATE)[]).map((k) => { const l = open.filter((r) => stateOf(r) === k); if (k === 'BACK' && !l.length) return null; return <button key={k} type="button" className={`fl-kpi ${STATE[k][2]}`} aria-pressed={state === k} onClick={() => setState(state === k ? '' : k)}><span>{STATE[k][0]}</span><strong data-fx-count>{fmtNum(l.length)}</strong><small>samples</small></button>; })}</div>
    <SampleFilters d={d} filter={filter} setFilter={setFilter} />
    <DataGrid storageKey="sample-requests" exportName="sample-work-orders" rows={rows} columns={forView(d, columns)} rowKey={(r) => r.id} frozenColumns={3} quick={quick} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here" selectable={d.can.plan || mine.length > 0}
      bulkActions={(list) => { const plan = list.filter((r) => r.tnaState === 'TO_APPROVE'), ours = list.filter((r) => toAnswer(r, mine).length); const papers = plan.some((r) => r.sheetId); return <>{d.can.plan && papers && <label className="fl-check"><input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} /> Signed work orders received</label>}{d.can.plan && <Button size="sm" variant="primary" disabled={busy || !plan.length || (papers && !paper)} onClick={() => approve(plan)}>Approve T&A ({fmtNum(plan.length)})</Button>}{mine.length > 0 && <Button size="sm" variant={d.can.plan ? 'secondary' : 'primary'} disabled={busy || !ours.length} onClick={() => accept(ours)}>Accept ({fmtNum(ours.length)})</Button>}</>; }}
      toolbarLeft={<>{left}{d.can.merch && <Link href="/modules/sample-orders/new" className="nos-btn nos-btn-primary">Create work order</Link>}<Button onClick={() => setLeads(true)}>Lead times</Button></>} />
    {leads && <LeadPanel d={d} onClose={() => setLeads(false)} onSaved={onSaved} />}
  </>;
}

/** Days of every section for each kind of sample. */
function LeadPanel({ d, onClose, onSaved }: { d: SampleData; onClose: () => void; onSaved: (t: string) => void }) {
  const [t, setT] = useState<Lead>(() => structuredClone(d.lead.table)), can = d.can.plan, sum = (g: string) => d.lead.sections.reduce((n, s) => n + (s === 'AOP' ? 0 : t[g][s] || 0), 0);
  return <SidePanel title="Sample lead times, days" onClose={onClose} onSave={can ? async () => { await post('/merch/sample-tracking/lead', { table: t }, 'PUT'); onSaved('Lead times saved'); onClose(); } : undefined} disabled={JSON.stringify(t) === JSON.stringify(d.lead.table)} extra={can && JSON.stringify(t) !== JSON.stringify(d.lead.first) ? <Button type="button" onClick={() => setT(structuredClone(d.lead.first))}>Report averages</Button> : null}>
    <table className="sl-colours sl-lead fl-wide"><thead><tr><th>Section <Info side="right" text="Averages (medians) of the sample section's monthly reports, October 2026 and January 2027. The reports give knitting and dyeing as one figure, split in half here. AOP counts only for AOP fabric, print only for printed styles." /></th>{d.lead.groups.map((g) => <th key={g}>{GROUP[g]}</th>)}</tr></thead><tbody>
      {d.lead.sections.map((s) => <tr key={s}><th scope="row">{s}</th>{d.lead.groups.map((g) => <td key={g}><Text type="number" min={0} max={90} step={1} disabled={!can} aria-label={`${s}, ${GROUP[g]}, days`} value={Number.isNaN(t[g][s]) ? '' : t[g][s]} onText={(v) => setT({ ...t, [g]: { ...t[g], [s]: v === '' ? NaN : Number(v) } })} /></td>)}</tr>)}
      <tr className="is-sum"><th scope="row">Total without AOP</th>{d.lead.groups.map((g) => <td key={g}>{fmtNum(sum(g) || 0)}</td>)}</tr>
    </tbody></table>
    {d.lead.changed && <p className="ot-facts fl-wide">Changed by {d.lead.changed.by || 'Planning'}, {fmtDate(d.lead.changed.at)}</p>}
  </SidePanel>;
}

const PLANNING = 'Planning';
/** The T&A of one sample. Planning sees the automatic days, changes what must move and approves; a section reads its work order and accepts it or sends it back. */
export function TnaPanel({ row, d, onClose, onSaved }: { row: SampleLine; d: SampleData; onClose: () => void; onSaved: (t: string) => void }) {
  const [days, setDays] = useState<Record<string, { s: string; e: string }>>(() => Object.fromEntries(d.lead.sections.map((s) => [s, { s: row.tna?.[s]?.s || '', e: row.tna?.[s]?.e || '' }]))), [due, setDue] = useState(row.due || ''), [change, setChange] = useState(false), [back, setBack] = useState(''), [note, setNote] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [why, setWhy] = useState(''), [paper, setPaper] = useState(false), asks = !!row.sheetId && row.tnaState === 'TO_APPROVE', [quotaOk, setQuotaOk] = useState(row.from === 'REPORT' || row.tnaState !== 'TO_APPROVE');
  const planning = (d.can.plan || (change && d.can.room)) && !!row.tnaState && (['TO_APPROVE', 'RETURNED'].includes(row.tnaState) || change), room = change && !d.can.plan, sections = d.lead.sections.filter((s) => planning || row.tna?.[s]);
  const approve = async () => { const activities = Object.fromEntries(Object.entries(days).filter(([, x]) => x.s || x.e)); await post('/merch/sample-tracking/tna', { ids: [row.id], activities, plannedDelivery: due, quotaReason: why || undefined, paper: paper || undefined }); onSaved(`T&A of ${row.styleNo} ${room ? 'saved' : 'approved'}`); onClose(); };
  const answer = async (section: string, ok: boolean) => { setBusy(true); setError(''); try { await post('/merch/sample-tracking/answer', { ids: [row.id], section, ok, note: note || undefined }); setBack(''); setNote(''); onSaved(`${section}: ${ok ? 'accepted' : 'returned to Planning'}`); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const sendBack = async () => { setBusy(true); setError(''); try { await post(`/merch/sample/sheets/${row.sheetId}/return`, { reason: note }); onSaved(`${row.styleNo} returned to the merchandiser`); onClose(); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const set = (s: string, k: 's' | 'e') => (v: string) => setDays({ ...days, [s]: { ...days[s], [k]: v } });
  return (
    <SidePanel title={`${row.styleNo} · ${sampleName(row)} sample`} onClose={onClose} onSave={planning ? approve : undefined} saveLabel={room ? 'Save days' : 'Approve T&A'} disabled={!quotaOk || !due || (asks && !paper)} extra={<>{row.sheetId && <a className="nos-btn nos-btn-secondary" href={`/print/sample-order/${encodeURIComponent(row.workOrderNo || row.sheetNo || row.sheetId)}`} target="_blank" rel="noreferrer">Print</a>}{(d.can.plan || (d.can.room && row.tnaState !== 'TO_APPROVE')) && !planning && !change && row.tnaState ? <Button type="button" onClick={() => setChange(true)}>Change days</Button> : null}{d.can.plan && row.sheetId && row.tnaState === 'TO_APPROVE' && back !== PLANNING && <Button type="button" onClick={() => { setBack(PLANNING); setNote(''); }}>Return</Button>}{stateOf(row) === 'BACK' && d.can.merch && <Link className="nos-btn nos-btn-primary" href={`/modules/sample-orders/new?sheet=${row.sheetId}`}>Correct and send again</Link>}</>}>
      <div className="fl-wide ot-job">
        <p className="ot-now">{row.tnaState && <Badge tone={STATE[row.tnaState][1]}>{STATE[row.tnaState][0]}</Badge>} <Words words={row.now} late={row.delayed} />{row.missing > 0 && row.tnaState === 'TO_APPROVE' && <> <Badge tone="balance">{fmtNum(row.missing)} days short</Badge></>}</p>
        <p className="ot-facts">{[row.buyer, row.brand, row.jobNo ? displayJobNo(row.jobNo, row.buyer) : '', row.styleName, row.merchandiser, row.received ? `Ordered ${fmtDate(row.received)}` : '', row.finish, row.sheetNo].filter(Boolean).join(' · ')}</p>
        {error && <LoadError error={error} retry={() => setError('')} />}
        {planning && asks && <QuotaCheck of="sheet" id={row.sheetId!} reason={why} onReason={setWhy} onState={setQuotaOk} />}
        <Colours row={row} />
        {!!row.fabric?.length && <table className="sl-colours"><thead><tr><th>Part</th><th>Fabric</th><th>GSM</th><th>Composition</th><th>Finish</th><th>Qty</th></tr></thead><tbody>{row.fabric.map((x, i) => <tr key={i}>{[0, 1, 4, 5, 6].map((k) => <td key={k}>{x[k]}</td>)}<td>{x[3] || x[2] ? `${x[3] || x[2]} ${x[7] || 'kg'}` : ''}</td></tr>)}</tbody></table>}
        {row.details && <p className="ot-facts">{([['Item', row.details.item], ['Body type', row.details.bodyType], ['Print / emb', row.details.place], ['Buyer order', row.details.buyerOrderNo], ['Season', row.details.season], ['Trims', row.details.trims]] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p>}
        {row.instructions && <p className="ot-facts">{row.instructions}</p>}
        {row.returnReason && <p className="ot-facts"><Badge tone="balance">Returned by Planning</Badge> {row.returnReason}</p>}
        <table className="sl-colours sl-lead"><thead><tr><th>Section</th><th>Start</th><th>Finish</th>{!planning && <th>Work order</th>}</tr></thead><tbody>
          {sections.map((s) => { const a = row.answers[s], ours = d.can.answer.includes(s) && ['WITH_SECTIONS', 'RETURNED'].includes(row.tnaState) && a?.status !== 'ACCEPTED'; return <tr key={s}><th scope="row">{s}</th>
            {planning ? (['s', 'e'] as const).map((k) => <td key={k}><Text type="date" disabled={room && !['Cutting', 'Sewing'].includes(s)} aria-label={`${s} ${k === 's' ? 'start' : 'finish'}`} value={days[s].s || days[s].e ? days[s][k] : ''} onText={set(s, k)} /></td>) : <><td>{fmtDate(row.tna![s]!.s)}</td><td>{fmtDate(row.tna![s]!.e)}</td></>}
            {!planning && <td>{ours && back !== s ? <span className="sl-ask"><Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => answer(s, true)}>Accept</Button><Button type="button" size="sm" disabled={busy} onClick={() => { setBack(s); setNote(''); }}>Return</Button></span> : a ? <span title={a.note}><Badge tone={a.status === 'ACCEPTED' ? 'done' : 'balance'}>{a.status === 'ACCEPTED' ? 'Accepted' : 'Returned'}</Badge> <small>{[a.by, a.note].filter(Boolean).join(': ')}</small></span> : row.tnaState === 'WITH_SECTIONS' ? 'Pending' : ''}</td>}</tr>; })}
          <tr className="is-sum"><th scope="row">Expected delivery</th><td />{planning ? <td><Text type="date" required disabled={room} aria-label="Delivery date" value={due} onText={setDue} /></td> : <td>{fmtDate(row.due)}</td>}{!planning && <td />}</tr>
        </tbody></table>
        {planning && Object.entries(row.answers).filter(([, a]) => a?.status === 'RETURNED').map(([s, a]) => <p key={s} className="ot-facts"><Badge tone="balance">{s} returned</Badge> {[a!.by, a!.note].filter(Boolean).join(': ')}</p>)}
        {back && <div className="sl-back" data-enter-area><Text autoFocus aria-label="Why it is returned" placeholder={back === PLANNING ? 'Why it goes back to the merchandiser' : `Why ${back} returns it`} maxLength={300} value={note} onText={setNote} /><Button type="button" size="sm" variant="danger" data-enter="save" disabled={busy || !note.trim()} onClick={() => (back === PLANNING ? sendBack() : answer(back, false))}>{back === PLANNING ? 'Return to merchandiser' : 'Return to Planning'}</Button><Button type="button" size="sm" onClick={() => setBack('')}>Cancel</Button></div>}
        {planning && asks && <label className="fl-check"><input type="checkbox" checked={paper} onChange={(e) => setPaper(e.target.checked)} /> Signed work order received</label>}
      </div>
    </SidePanel>
  );
}
