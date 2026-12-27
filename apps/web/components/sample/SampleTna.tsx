'use client';
import { Check, Undo2 } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { displayJobNo } from '../../lib/display';
import { fmtDate, fmtDay, fmtNum } from '../../lib/format';
import type { Quick } from '../../lib/quick';
import { cutSamples, Lead, SampleData, SampleLine, statusTone, TnaState } from '../../lib/sample-list';
import { LoadError, post, SidePanel, Text } from '../fabric/kit';
import { QuotaCheck } from '../quota/QuotaCheck';
import { Badge, Button, DataGrid, GridColumn, Info } from '../ui';
import { byDue, Colours, forView, sampleColumns, sampleName, SampleFilters, TYPE_QUICK, ViewProps } from './SampleTracking';

const STATE: Record<Exclude<TnaState, ''>, [string, 'mid' | 'balance' | 'info' | 'done', string]> = { TO_APPROVE: ['To approve', 'mid', 'fl-amber'], RETURNED: ['Returned by a section', 'balance', 'fl-red'], WITH_SECTIONS: ['With sections', 'info', 'fl-blue'], ACCEPTED: ['Accepted', 'done', 'fl-green'] };
const GROUP: Record<string, string> = { SMS: 'SMS', PP: 'PP', DEV: 'Offer / Development', OTHER: 'Others' };
/** Sections of this user that have not answered. */
const toAnswer = (r: SampleLine, mine: string[]) => (['WITH_SECTIONS', 'RETURNED'].includes(r.tnaState) ? mine.filter((s) => r.tna?.[s] && !r.answers[s]) : []);

/** The T&A of every sample: made by itself from the days of each section, approved by Planning, accepted by the sections. */
export function SampleTna({ d, filter, setFilter, onOpen, onSaved }: ViewProps) {
  const [state, setState] = useState(''), [leads, setLeads] = useState(false), [busy, setBusy] = useState(false), { today } = d, mine = d.can.answer, open = useMemo(() => cutSamples(d.rows, { ...filter, now: '' }, today).filter((r) => r.tnaState).sort(byDue), [d.rows, filter, today]), rows = state ? open.filter((r) => r.tnaState === state) : open;
  const columns = useMemo((): GridColumn<SampleLine>[] => { const c = sampleColumns(today); return [
    c.buyer, c.styleNo, c.kind, c.due, { key: 'tnaState', header: 'T&A', width: 158, value: (r) => (r.tnaState ? STATE[r.tnaState][0] : ''), render: (r) => (r.tnaState ? <Badge tone={STATE[r.tnaState][1]}>{STATE[r.tnaState][0]}</Badge> : '') },
    ...d.lead.sections.map((s): GridColumn<SampleLine> => ({ key: s, header: s, band: 'Section finishes on', width: 96, value: (r) => (r.tna?.[s] ? fmtDate(r.tna[s]!.e) : ''), order: (r) => r.tna?.[s]?.e || '9', render: (r) => { const x = r.tna?.[s], a = r.answers[s]; if (!x) return <span className="ot-plan">–</span>; return <span className={`sl-day${r.tnaState === 'TO_APPROVE' ? ' is-auto' : ''}`} title={`${fmtDate(x.s)} to ${fmtDate(x.e)}${a ? `, ${a.status === 'ACCEPTED' ? 'accepted' : 'returned'}${a.by ? ` by ${a.by}` : ''}${a.note ? `: ${a.note}` : ''}` : ''}`}>{fmtDay(x.e)}{a?.status === 'ACCEPTED' ? <Check size={14} className="ot-done" aria-label="Accepted" /> : a ? <Undo2 size={14} className="mj-bad" aria-label="Returned" /> : null}</span>; } })),
    { key: 'missing', header: 'Days short', width: 92, numeric: true, value: (r) => r.missing || null, render: (r) => (r.missing ? <span className="mj-bad">{fmtNum(r.missing)}</span> : '') }, c.received, c.colours, c.qty, c.status, c.merchandiser, { ...c.brand, hiddenByDefault: true }, { ...c.jobNo, hiddenByDefault: true },
  ]; }, [today, d.lead.sections]);
  const quick: Quick<SampleLine>[] = [...(mine.length ? [{ key: 'mine', label: 'To accept', tone: 'blue' as const, test: (r: SampleLine) => !!toAnswer(r, mine).length }] : []), { key: 'short', label: 'Short of days', tone: 'red', test: (r) => r.missing > 0 && r.tnaState === 'TO_APPROVE' }, ...TYPE_QUICK.filter((q) => open.some(q.test))];
  const send = async (path: string, body: object, done: (r: any) => string) => { setBusy(true); try { onSaved(done(await post(`/merch/sample-tracking/${path}`, body))); } catch (e: any) { onSaved(e.message); } finally { setBusy(false); } };
  const approve = (l: SampleLine[]) => send('tna', { ids: l.map((r) => r.id) }, (r) => `${fmtNum(r.done)} approved${r.refused.length ? `, ${fmtNum(r.refused.length)} not: ${r.refused[0].styleNo} ${r.refused[0].why}` : ''}`), accept = (l: SampleLine[]) => send('answer', { ids: l.map((r) => r.id), ok: true }, (r) => `${fmtNum(r.done)} work orders accepted`);
  return <>
    <div className="fl-kpis sl-now" role="group" aria-label="T&A">{(Object.keys(STATE) as (keyof typeof STATE)[]).map((k) => { const l = open.filter((r) => r.tnaState === k); return <button key={k} type="button" className={`fl-kpi ${STATE[k][2]}`} aria-pressed={state === k} onClick={() => setState(state === k ? '' : k)}><span>{STATE[k][0]}</span><strong data-fx-count>{fmtNum(l.length)}</strong><small>samples</small></button>; })}</div>
    <SampleFilters d={d} filter={filter} setFilter={setFilter} />
    <DataGrid storageKey="sample-tna" exportName="sample-tna" rows={rows} columns={forView(d, columns)} rowKey={(r) => r.id} frozenColumns={2} quick={quick} onRowClick={(r) => onOpen(r.id)} emptyText="No sample here" selectable={d.can.plan || mine.length > 0}
      bulkActions={(list) => { const plan = list.filter((r) => r.tnaState === 'TO_APPROVE'), ours = list.filter((r) => toAnswer(r, mine).length); return <>{d.can.plan && <Button size="sm" variant="primary" disabled={busy || !plan.length} onClick={() => approve(plan)}>Approve T&A ({fmtNum(plan.length)})</Button>}{mine.length > 0 && <Button size="sm" variant={d.can.plan ? 'secondary' : 'primary'} disabled={busy || !ours.length} onClick={() => accept(ours)}>Accept ({fmtNum(ours.length)})</Button>}</>; }}
      toolbarLeft={<Button onClick={() => setLeads(true)}>Lead times</Button>} />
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

/** The T&A of one sample. Planning sees the automatic days, changes what must move and approves; a section reads its work order and accepts it or sends it back. */
export function TnaPanel({ row, d, onClose, onSaved }: { row: SampleLine; d: SampleData; onClose: () => void; onSaved: (t: string) => void }) {
  const [days, setDays] = useState<Record<string, { s: string; e: string }>>(() => Object.fromEntries(d.lead.sections.map((s) => [s, { s: row.tna?.[s]?.s || '', e: row.tna?.[s]?.e || '' }]))), [due, setDue] = useState(row.due || ''), [change, setChange] = useState(false), [back, setBack] = useState(''), [note, setNote] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [why, setWhy] = useState(''), [quotaOk, setQuotaOk] = useState(row.from === 'REPORT' || row.tnaState !== 'TO_APPROVE');
  const planning = d.can.plan && !!row.tnaState && (['TO_APPROVE', 'RETURNED'].includes(row.tnaState) || change), sections = d.lead.sections.filter((s) => planning || row.tna?.[s]);
  const approve = async () => { const activities = Object.fromEntries(Object.entries(days).filter(([, x]) => x.s || x.e)); await post('/merch/sample-tracking/tna', { ids: [row.id], activities, plannedDelivery: due, quotaReason: why || undefined }); onSaved(`T&A of ${row.styleNo} approved`); onClose(); };
  const answer = async (section: string, ok: boolean) => { setBusy(true); setError(''); try { await post('/merch/sample-tracking/answer', { ids: [row.id], section, ok, note: note || undefined }); setBack(''); setNote(''); onSaved(`${section}: ${ok ? 'accepted' : 'returned to Planning'}`); } catch (e: any) { setError(e.message); } finally { setBusy(false); } };
  const set = (s: string, k: 's' | 'e') => (v: string) => setDays({ ...days, [s]: { ...days[s], [k]: v } });
  return (
    <SidePanel title={`${row.styleNo} · ${sampleName(row)} sample`} onClose={onClose} onSave={planning ? approve : undefined} saveLabel="Approve T&A" disabled={!quotaOk || !due} extra={d.can.plan && !planning && row.tnaState ? <Button type="button" onClick={() => setChange(true)}>Change days</Button> : null}>
      <div className="fl-wide ot-job">
        <p className="ot-now">{row.tnaState && <Badge tone={STATE[row.tnaState][1]}>{STATE[row.tnaState][0]}</Badge>} <Badge tone={statusTone(row)}>{row.status}</Badge>{row.missing > 0 && row.tnaState === 'TO_APPROVE' && <> <Badge tone="balance">{fmtNum(row.missing)} days short</Badge></>}</p>
        <p className="ot-facts">{[row.buyer, row.brand, row.jobNo ? displayJobNo(row.jobNo, row.buyer) : '', row.styleName, row.merchandiser, row.received ? `Ordered ${fmtDate(row.received)}` : '', row.finish, row.sheetNo].filter(Boolean).join(' · ')}</p>
        {error && <LoadError error={error} retry={() => setError('')} />}
        <Colours row={row} />
        {!!row.fabric?.length && <table className="sl-colours"><thead><tr><th>Part</th><th>Fabric</th><th>Knit kg</th><th>Dye kg</th></tr></thead><tbody>{row.fabric.map((x, i) => <tr key={i}>{[0, 1, 2, 3].map((k) => <td key={k}>{x[k]}</td>)}</tr>)}</tbody></table>}
        {row.instructions && <p className="ot-facts">{row.instructions}</p>}
        <table className="sl-colours sl-lead"><thead><tr><th>Section</th><th>Start</th><th>Finish</th>{!planning && <th>Work order</th>}</tr></thead><tbody>
          {sections.map((s) => { const a = row.answers[s], ours = d.can.answer.includes(s) && ['WITH_SECTIONS', 'RETURNED'].includes(row.tnaState) && a?.status !== 'ACCEPTED'; return <tr key={s}><th scope="row">{s}</th>
            {planning ? (['s', 'e'] as const).map((k) => <td key={k}><Text type="date" aria-label={`${s} ${k === 's' ? 'start' : 'finish'}`} value={days[s].s || days[s].e ? days[s][k] : ''} onText={set(s, k)} /></td>) : <><td>{fmtDate(row.tna![s]!.s)}</td><td>{fmtDate(row.tna![s]!.e)}</td></>}
            {!planning && <td>{ours && back !== s ? <span className="sl-ask"><Button type="button" size="sm" variant="primary" disabled={busy} onClick={() => answer(s, true)}>Accept</Button><Button type="button" size="sm" disabled={busy} onClick={() => { setBack(s); setNote(''); }}>Return</Button></span> : a ? <span title={a.note}><Badge tone={a.status === 'ACCEPTED' ? 'done' : 'balance'}>{a.status === 'ACCEPTED' ? 'Accepted' : 'Returned'}</Badge> <small>{[a.by, a.note].filter(Boolean).join(': ')}</small></span> : row.tnaState === 'WITH_SECTIONS' ? 'Pending' : ''}</td>}</tr>; })}
          <tr className="is-sum"><th scope="row">Delivery</th><td />{planning ? <td><Text type="date" required aria-label="Delivery date" value={due} onText={setDue} /></td> : <td>{fmtDate(row.due)}</td>}{!planning && <td />}</tr>
        </tbody></table>
        {planning && Object.entries(row.answers).filter(([, a]) => a?.status === 'RETURNED').map(([s, a]) => <p key={s} className="ot-facts"><Badge tone="balance">{s} returned</Badge> {[a!.by, a!.note].filter(Boolean).join(': ')}</p>)}
        {back && <div className="sl-back"><Text autoFocus aria-label="Why it is returned" placeholder={`Why ${back} returns it`} maxLength={300} value={note} onText={setNote} /><Button type="button" size="sm" variant="danger" disabled={busy || !note.trim()} onClick={() => answer(back, false)}>Return to Planning</Button><Button type="button" size="sm" onClick={() => setBack('')}>Cancel</Button></div>}
        {planning && row.sheetId && row.tnaState === 'TO_APPROVE' && <QuotaCheck of="sheet" id={row.sheetId} reason={why} onReason={setWhy} onState={setQuotaOk} />}
      </div>
    </SidePanel>
  );
}
