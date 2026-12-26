'use client';
import React, { useMemo, useState } from 'react';
import { DATE_FORMATS, fmtDate, FORMAT, Formats, WEEK_FORMATS } from '../../lib/format';
import { LABEL } from '../../lib/labels';
import { LABEL_LIST } from '../../lib/label-list';
import { keepWords, Words } from '../../lib/settings';
import { todayDhaka } from '../production/floor';
import { Field, Pick, post, Text } from '../fabric/kit';
import { Alert, Button, useToast } from '../ui';

const SHOWN = 60;
/** How dates and weeks are written, and the factory's own names for headings, status words, figures and fields. */
export default function WordCards({ can, onSaved }: { can: boolean; onSaved: () => void }) {
  const { show: toast } = useToast(), [was, setWas] = useState<Words>(() => ({ formats: { ...FORMAT }, labels: { ...LABEL } })), [formats, setFormats] = useState<Formats>(was.formats), [own, setOwn] = useState<Record<string, string>>(was.labels), [group, setGroup] = useState(''), [q, setQ] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const known = useMemo(() => Object.entries(LABEL_LIST).flatMap(([g, l]) => l.map((name): [string, string] => [name, g])), []), names = useMemo(() => new Set(known.map(([n]) => n)), [known]), today = todayDhaka();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), typed = q.trim();
  const found = [...Object.keys(own).filter((n) => !names.has(n)).map((n): [string, string] => [n, 'Added here']), ...known].filter(([n, g]) => (group === 'own' ? own[n] !== undefined : !group || g === group) && words.every((w) => `${n} ${own[n] || ''}`.toLowerCase().includes(w)));
  const list = [...found].sort((a, b) => Number(own[b[0]] !== undefined) - Number(own[a[0]] !== undefined));
  const next = Object.fromEntries(Object.entries(own).filter(([k, v]) => v.trim() && v.trim() !== k).map(([k, v]) => [k, v.trim()])), text = (l: Record<string, string>) => JSON.stringify(Object.entries(l).sort());
  const count = [...new Set([...Object.keys(next), ...Object.keys(was.labels)])].filter((k) => next[k] !== was.labels[k]).length + Number(formats.date !== was.formats.date) + Number(formats.week !== was.formats.week), changed = count > 0 || text(next) !== text(was.labels);
  async function save() {
    setBusy(true); setError('');
    try { const r: Words = await post('/settings/words', { formats, labels: next }, 'PUT'); if (!r?.formats) throw new Error('The ERP server is not connected'); keepWords(r); setWas(r); setOwn(r.labels); toast('Saved. All pages use it.'); onSaved(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  const weekSample: Record<string, string> = { W1: 'W1, W2, W52', W01: 'W01, W02, W52', 'Week 1': 'Week 1, Week 2, Week 52', '1W': '1W, 2W, 52W' };
  return <>
    <div className="st-cards">
      <section className="st-card"><h2>Formats</h2><div className="st-mine">
        <Field label="Date"><Pick disabled={!can} value={formats.date} onText={(date) => setFormats({ ...formats, date: date as Formats['date'] })} options={DATE_FORMATS.map((f): [string, string] => [f, fmtDate(today, f)])} /></Field>
        <Field label="Shipment week"><Pick disabled={!can} value={formats.week} onText={(week) => setFormats({ ...formats, week: week as Formats['week'] })} options={WEEK_FORMATS.map((f): [string, string] => [f, weekSample[f]])} /></Field>
      </div></section>
      <section className="st-card st-words"><h2>Labels</h2>
        <div className="st-find"><Text type="search" aria-label="Search a label" placeholder="Search a label" value={q} onText={setQ} /><Pick aria-label="Kind" value={group} onText={setGroup} empty="All labels" options={[['own', 'Changed'], ...Object.keys(LABEL_LIST).map((g): [string, string] => [g, g])]} /></div>
        {list.slice(0, SHOWN).map(([name, kind]) => (
          <div className={`st-word${own[name] !== undefined ? ' is-own' : ''}`} key={name}>
            <label htmlFor={`word-${name}`}>{name}<small>{kind}</small></label>
            <Text id={`word-${name}`} maxLength={60} disabled={!can} placeholder={name} value={own[name] ?? ''} onText={(v) => setOwn(({ [name]: _was, ...rest }) => (v ? { ...rest, [name]: v } : rest))} />
          </div>))}
        {list.length > SHOWN && <p className="st-more">{SHOWN} of {list.length}. Search to see the others.</p>}
        {!list.length && <p className="st-more">Not in the list.{can && typed && typed.length <= 60 ? <Button size="sm" onClick={() => { setGroup(''); setOwn({ ...own, [typed]: typed }); }}>Add &quot;{typed}&quot;</Button> : null}</p>}
      </section>
    </div>
    {changed && <div className="st-save" role="status">{error ? <Alert tone="danger">{error}</Alert> : <span>{count} changed</span>}<span style={{ flex: 1 }} /><Button onClick={() => { setFormats(was.formats); setOwn(was.labels); setError(''); }}>Undo</Button><Button data-enter="save" variant="primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button></div>}
  </>;
}
