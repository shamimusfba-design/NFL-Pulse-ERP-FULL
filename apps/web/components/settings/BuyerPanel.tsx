'use client';
import React, { useState } from 'react';
import { Field, Pick, post, SidePanel, Text } from '../fabric/kit';

export type Buyer = { id: string; code: string; name: string; active: boolean; jobs: number };
export const OnOff = ({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) => <Field label="Status"><Pick value={value ? '1' : ''} onText={(v) => onChange(!!v)} options={[['1', 'Active'], ['', 'Off']]} /></Field>;

/** A new buyer, or the name, code and state of one. Two names of the same buyer are joined here. */
export default function BuyerPanel({ row, buyers = [], name = '', onClose, onSaved }: { row: Buyer | null; buyers?: Buyer[]; name?: string; onClose: () => void; onSaved: (text: string, id: string) => void }) {
  const [f, setF] = useState({ code: row?.code || '', name: row?.name || name, active: row?.active ?? true }), [into, setInto] = useState('');
  return (
    <SidePanel title={row ? row.name : 'New buyer'} onClose={onClose} saveLabel={into ? 'Merge' : 'Save'} tone={into ? 'danger' : 'primary'}
      onSave={async () => {
        if (into) { const r = await post(`/masters/buyers/${row!.id}/merge`, { intoId: into }); onSaved(`${r.jobs} jobs moved`, into); return; }
        const r = await post(`/masters/buyers${row ? `/${row.id}` : ''}`, f, row ? 'PUT' : 'POST'); if (!r?.id) throw new Error('The ERP server is not connected'); onSaved('Buyer saved', r.id);
      }}>
      <Field label="Buyer" wide><Text required maxLength={120} value={f.name} disabled={!!into} onText={(v) => setF({ ...f, name: v })} /></Field>
      <Field label="Code"><Text required={!!row} maxLength={30} value={f.code} disabled={!!into} placeholder={row ? '' : f.name.trim().toUpperCase().slice(0, 30)} onText={(code) => setF({ ...f, code })} /></Field>
      {row && <OnOff value={f.active} onChange={(active) => setF({ ...f, active })} />}
      {row && <Field label={`Same buyer as (moves ${row.jobs} jobs)`} wide><Pick value={into} onText={setInto} empty="—" options={buyers.filter((b) => b.active && b.id !== row.id).map((b): [string, string] => [b.id, `${b.name} · ${b.code} · ${b.jobs} jobs`])} /></Field>}
    </SidePanel>
  );
}
