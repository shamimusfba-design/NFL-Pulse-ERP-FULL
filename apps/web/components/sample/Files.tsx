'use client';
import React, { useState } from 'react';
import { api, getToken } from '../../lib/api';
import { Button } from '../ui';
import { Pick } from '../fabric/kit';
import { APPROVED_KIND, FILE_KIND, JobFile, REPORT_KIND } from './sample';
import './sample.css';

export const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.docx,.doc,.ai,.eps,.zip,.dxf,.plt,.mrk';
/** One paper of a style to the server. */
export function sendFile(kind: string, owner: Record<string, string | undefined>, file: File) {
  const body = new FormData(); body.append('kind', kind); Object.entries(owner).forEach(([k, v]) => v && body.append(k, v)); body.append('file', file);
  return api('/merch/files', { method: 'POST', body });
}
/** Saves a paper on the device under its own name. */
export async function openFile(f: { id: string; name: string }) {
  const r = await fetch(`/api/merch/files/${f.id}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.message || 'Could not open the file');
  const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
export const fileKindName = (kind: string) => Object.fromEntries([...APPROVED_KIND, ...REPORT_KIND, ...FILE_KIND])[kind] || kind;
/** Papers of a style: open, add. owner: the sample style or the job's style. */
export function Files({ files, owner, kinds = FILE_KIND, readOnly, onChange }: { files: JobFile[]; owner: { sampleStyleId?: string; styleId?: string; styleKey?: string }; kinds?: [string, string][]; readOnly?: boolean; onChange: () => unknown }) {
  const [kind, setKind] = useState(kinds[0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (f: () => Promise<unknown>) => { setBusy(true); setError(''); try { await f(); } catch (e: any) { setError(e.message || 'Could not open the file'); } finally { setBusy(false); } };
  const open = (f: JobFile) => run(() => openFile(f));
  const add = (input: HTMLInputElement) => { const file = input.files?.[0]; if (!file) return; run(async () => {
    await sendFile(kind, owner, file); await onChange();
  }).finally(() => { input.value = ''; }); };
  return (
    <div className="sm-files fl-wide">
      {files.map((f) => <Button key={f.id} type="button" size="sm" disabled={busy} title={f.name} onClick={() => open(f)}><b>{fileKindName(f.kind)}</b>&nbsp;{f.name}</Button>)}
      {readOnly ? !files.length && <span className="sm-none">No files</span> : <div className="sm-add"><Pick aria-label="File type" value={kind} onText={setKind} options={kinds} /><label className="nos-btn nos-btn-secondary nos-btn-sm">{busy ? 'Uploading…' : '+ File'}<input type="file" hidden disabled={busy} accept={FILE_TYPES} onChange={(e) => add(e.currentTarget)} /></label></div>}
      {error && <span className="sm-err">{error}</span>}
    </div>
  );
}
