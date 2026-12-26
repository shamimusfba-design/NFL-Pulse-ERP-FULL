'use client';
import { Plus, X } from 'lucide-react';
import React, { useState } from 'react';
import { NO_PICTURE, Pictures as Value, Side, shrink } from '../../lib/pictures';
import './merch.css';

const NAME: Record<Side, string> = { front: 'Front', back: 'Back' };
/** Front and back of a garment: choose, take with the phone, or drop. The back is asked for only when it has a print. */
export default function Pictures({ value, onChange, title, disabled }: { value: Value; onChange: (v: Value) => void; title?: string; disabled?: boolean }) {
  const [error, setError] = useState('');
  const take = async (side: Side, file?: File | null) => { if (!file || disabled) return; try { const picture = await shrink(file); setError(''); onChange({ ...value, [side]: picture, ...(side === 'front' ? { fromFile: false } : {}) }); } catch (e: any) { setError(e.message || NO_PICTURE); } };
  const slot = (side: Side) => {
    const src = value[side], due = !src && (side === 'front' || !!value.backPrint), name = `${NAME[side]}${title ? ` of ${title}` : ''}`;
    return (
      <div className={`pic${due ? ' is-due' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(side, e.dataTransfer.files[0]); }}>
        {disabled ? (src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={name} /></a> : <span className="pic-none">{NAME[side]}</span>)
          : <label title={src ? 'Change' : undefined}><input type="file" accept="image/*" aria-label={`${name}, picture`} onChange={(e) => { take(side, e.target.files?.[0]); e.target.value = ''; }} />{src ? <img src={src} alt={name} /> : <span className="pic-none"><Plus size={18} aria-hidden />{NAME[side]}</span>}</label>}
        {src && !disabled && <button type="button" className="pic-x" aria-label={`Remove ${name}`} onClick={() => onChange({ ...value, [side]: undefined, ...(side === 'front' ? { fromFile: false } : {}) })}><X size={14} /></button>}
        <small>{due ? `${NAME[side]} due` : src ? side === 'front' && value.fromFile ? 'From the file' : NAME[side] : 'Not needed'}</small>
      </div>
    );
  };
  return (
    <div className="pics">
      {title && <b className="pics-t">{title}</b>}
      <div className="pics-row">{slot('front')}{slot('back')}
      <label className="pics-print"><input type="checkbox" disabled={disabled} checked={!!value.backPrint} onChange={(e) => onChange({ ...value, backPrint: e.target.checked })} /> Print on back</label></div>
      {error && <p className="mj-bad" role="alert">{error}</p>}
    </div>
  );
}
