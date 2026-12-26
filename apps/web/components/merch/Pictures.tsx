'use client';
import { Plus, X } from 'lucide-react';
import React, { useState } from 'react';
import { NO_PICTURE, picturesDue, Pictures as Value, setTicked, Side, sideName, shrink } from '../../lib/pictures';
import './merch.css';

/** Front and back of a garment: choose, take with the phone, or drop. Only what is needed has a box: the back with a print on it, the bottom in a top and bottom set. */
export default function Pictures({ value, onChange, styles = [], disabled }: { value: Value; onChange: (v: Value) => void; /** the styles of the job, where a bottom may be found */ styles?: { pictures?: Value }[]; disabled?: boolean }) {
  const [error, setError] = useState('');
  const take = async (side: Side, file?: File | null) => { if (!file || disabled) return; try { const picture = await shrink(file); setError(''); onChange({ ...value, [side]: picture, ...(side === 'front' ? { fromFile: false } : {}) }); } catch (e: any) { setError(e.message || NO_PICTURE); } };
  const slot = (side: Side) => {
    const src = value[side], due = picturesDue(value).includes(side), name = sideName(side, value.set);
    return (
      <div className={`pic${due ? ' is-due' : ''}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(side, e.dataTransfer.files[0]); }}>
        {disabled ? (src ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={name} /></a> : <span className="pic-none">{name}</span>)
          : <label title={src ? 'Change' : undefined}><input type="file" accept="image/*" aria-label={`${name}, picture`} onChange={(e) => { take(side, e.target.files?.[0]); e.target.value = ''; }} />{src ? <img src={src} alt={name} /> : <span className="pic-none"><Plus size={18} aria-hidden />{name}</span>}</label>}
        {src && !disabled && <button type="button" className="pic-x" aria-label={`Remove ${name}`} onClick={() => onChange({ ...value, [side]: undefined, ...(side === 'front' ? { fromFile: false } : {}) })}><X size={14} /></button>}
        <small>{due ? `${name} due` : src && side === 'front' && value.fromFile ? 'From the file' : name}</small>
      </div>
    );
  };
  const tick = (k: 'backPrint' | 'bottomBackPrint', name: string) => <label className="pics-print"><input type="checkbox" aria-label={value.set ? `${name} of the ${k === 'backPrint' ? 'top' : 'bottom'}` : undefined} disabled={disabled} checked={!!value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} /> {name}</label>;
  return (
    <div className="pics">
      <label className="pics-print pics-set"><input type="checkbox" disabled={disabled} checked={!!value.set} onChange={(e) => onChange(setTicked(value, e.target.checked, styles))} /> Top and bottom set</label>
      <div className="pics-row">
        <div className="pics-part"><div className="pics-row">{slot('front')}{(value.backPrint || value.back) && slot('back')}</div>{tick('backPrint', 'Print on back')}</div>
        {value.set && <div className="pics-part"><div className="pics-row">{slot('bottom')}{(value.bottomBackPrint || value.bottomBack) && slot('bottomBack')}</div>{tick('bottomBackPrint', 'Print on back')}</div>}
      </div>
      {error && <p className="mj-bad" role="alert">{error}</p>}
    </div>
  );
}
