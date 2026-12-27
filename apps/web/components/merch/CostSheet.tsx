'use client';
import React, { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { Field, N, Num, post, Text } from '../fabric/kit';
import { Badge, Button } from '../ui';

type Yarn = { c: string; p: string; pc: string };
type Fab = { d: string; cons: string; cw: string; yarns: Yarn[]; knit: string; yd: string; dye: string; aop: string; brush: string; wp: string };
type Sheet = { fabs: Fab[] } & Record<string, any>;
const OTHER: [string, string][] = [['collar', 'Collar and cuff'], ['cm', 'CM'], ['sp', 'Screen print'], ['pearl', 'Pearl'], ['emb', 'Embroidery'], ['wash', 'Garment wash'], ['sms', 'SMS']];
const ACC: [string, string][] = [['ml', 'Main label'], ['cl', 'Care label'], ['ht', 'Hang tag'], ['pt', 'Price tag'], ['bp', 'Blister poly'], ['st', 'Sewing thread'], ['ct', 'Carton'], ['el', 'Eyelet / lace'], ['ds', 'Doisting'], ['bl', 'Badge label']];
const RATE: [string, string][] = [['rate', 'Tk per $'], ['ex', 'Accessories excess %'], ['com', 'Commercial %'], ['profit', 'Profit %'], ['buy', 'Buying %'], ['chem', 'Chemical test $/pc']];
const FABRIC: [keyof Fab, string][] = [['cons', 'Kg per dozen'], ['cw', 'Cutting waste %'], ['knit', 'Knitting Tk/kg'], ['yd', 'Yarn dyeing Tk/kg'], ['dye', 'Dyeing Tk/kg'], ['aop', 'AOP $/kg'], ['brush', 'Brush $/kg'], ['wp', 'Process loss %']];
const usd = (v: unknown, d = 2) => `$${N(v).toFixed(d)}`;
const fab = (cw = '', wp = ''): Fab => ({ d: '', cons: '', cw, yarns: [{ c: '', p: '', pc: '100' }], knit: '', yd: '', dye: '', aop: '', brush: '', wp });

/** Cost sheet in the company format. The server calculates every figure, so the screen and the saved sheet always agree. */
export function useCostSheet(styleId: string, start: { d: string; cons: string }[], /** SAMPLE_STYLE: a style that has no job yet */ entity: 'STYLE' | 'SAMPLE_STYLE' = 'STYLE') {
  const [v, setV] = useState<Sheet | null>(null), [result, setResult] = useState<any>(null), [status, setStatus] = useState('');
  useEffect(() => {
    let live = true;
    Promise.all([api(`/merch/cost/sheets/${entity}/${styleId}`), api('/merch/cost/rates')]).then(([saved, rates]) => {
      if (!live) return;
      const p = rates?.params || {}, s = (x: unknown) => (x === undefined || x === null ? '' : String(x));
      setStatus(saved?.status || '');
      setV(saved?.data ? { ...saved.data, fabs: (saved.data.fabs || []).map((f: any) => ({ ...fab(), ...f })) } : { rate: s(p.rate), ex: s(p.ex), com: s(p.com), profit: s(p.profit), buy: s(p.buy), fabs: (start.length ? start : [{ d: '', cons: '' }]).map((x) => ({ ...fab(s(p.cw), s(p.wp)), ...x })) });
    }).catch(() => live && setV({ fabs: [fab()] }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleId, entity]);
  useEffect(() => { if (!v) return; const t = setTimeout(() => post('/merch/cost/calculate', { data: v }).then(setResult).catch(() => {}), 250); return () => clearTimeout(t); }, [v]);
  const save = async (submit: boolean) => { const r = await post(`/merch/cost/sheets/${entity}/${styleId}`, { data: v, submit }, 'PUT'); setStatus(r.status); return r; };
  return { v, setV, result, status, save };
}

export function CostSheetForm({ sheet, can }: { sheet: ReturnType<typeof useCostSheet>; can: boolean }) {
  const { v, setV, result: r, status } = sheet;
  if (!v) return null;
  const set = (k: string) => (x: string) => setV({ ...v, [k]: x });
  const setFab = (i: number, change: Partial<Fab>) => setV({ ...v, fabs: v.fabs.map((f, j) => (j === i ? { ...f, ...change } : f)) });
  const group = (rows: [string, string][]) => <div className="mj-grid">{rows.map(([k, label]) => <Field key={k} label={label}><Num value={v[k] ?? ''} disabled={!can} onText={set(k)} /></Field>)}</div>;
  return (
    <div className="fl-wide mj-wide" style={{ display: 'grid', gap: 12 }}>
      {r && <div className="mj-sums">
        <div><small>Fabric / dz</small><b>{usd(r.fabTotal)}</b></div><div><small>Accessories / dz</small><b>{usd(r.acc)}</b></div><div><small>Cost / dz</small><b>{usd(r.dozen)}</b></div><div><small>Cost / pc</small><b>{usd(r.prod)}</b></div><div><small>Profit / pc</small><b>{usd(r.profit)}</b></div><div className="on"><small>FOB / pc</small><b>{usd(r.fob)}</b></div>
        <div><small>Status</small>{status === 'DONE' ? <Badge tone="done">Submitted</Badge> : <Badge tone={status ? 'mid' : 'quiet'}>{status ? 'Draft' : 'New'}</Badge>}</div>
      </div>}
      {v.fabs.map((f, i) => (
        <section key={i} style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--nos-line)', paddingTop: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'end' }}><div style={{ flex: 1 }}><Field label={`Fabric ${i + 1}`}><Text maxLength={200} value={f.d} disabled={!can} onText={(d) => setFab(i, { d })} /></Field></div>{can && v.fabs.length > 1 && <Button type="button" onClick={() => setV({ ...v, fabs: v.fabs.filter((_, j) => j !== i) })}>Remove</Button>}</div>
          <table className="mj-table"><thead><tr><th>Yarn</th><th>$/kg</th><th>Share %</th><th /></tr></thead><tbody>{f.yarns.map((y, k) => {
            const setYarn = (c: Partial<Yarn>) => setFab(i, { yarns: f.yarns.map((x, j) => (j === k ? { ...x, ...c } : x)) });
            return <tr key={k}><td><Text aria-label="Yarn" value={y.c} disabled={!can} onText={(c) => setYarn({ c })} /></td><td><Num aria-label="Yarn price" value={y.p} disabled={!can} onText={(p) => setYarn({ p })} /></td><td><Num aria-label="Yarn share" value={y.pc} disabled={!can} onText={(pc) => setYarn({ pc })} /></td><td>{can && f.yarns.length > 1 && <Button type="button" size="sm" variant="quiet" aria-label="Remove yarn" onClick={() => setFab(i, { yarns: f.yarns.filter((_, j) => j !== k) })}>✕</Button>}</td></tr>;
          })}</tbody></table>
          {f.yarns.some((y) => N(y.p)) && Math.abs(f.yarns.reduce((a, y) => a + N(y.pc), 0) - 100) > 0.01 && <span className="mj-bad">Yarn share is {f.yarns.reduce((a, y) => a + N(y.pc), 0)}%</span>}
          {can && <div><Button type="button" size="sm" onClick={() => setFab(i, { yarns: [...f.yarns, { c: '', p: '', pc: '' }] })}>+ Yarn</Button></div>}
          <div className="mj-grid">{FABRIC.map(([k, label]) => <Field key={k} label={label}><Num value={f[k] as string} disabled={!can} onText={(x) => setFab(i, { [k]: x })} /></Field>)}</div>
          {r?.fabs?.[i] && <small>{usd(r.fabs[i].perKg)} per kg · {usd(r.fabs[i].perDz)} per dozen</small>}
        </section>
      ))}
      {can && <div><Button type="button" size="sm" onClick={() => setV({ ...v, fabs: [...v.fabs, fab(v.fabs[0]?.cw, v.fabs[0]?.wp)] })}>+ Fabric</Button></div>}
      <h3 className="fb-h">Other costs, $ per dozen</h3>{group(OTHER)}
      <h3 className="fb-h">Accessories, $ per dozen</h3>{group(ACC)}
      <h3 className="fb-h">Rates</h3>{group(RATE)}
    </div>
  );
}
