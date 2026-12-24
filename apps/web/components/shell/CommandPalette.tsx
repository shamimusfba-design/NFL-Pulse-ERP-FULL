'use client';

import { CornerDownLeft, FileText, History, Search, Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../lib/api';
import { displayJobNo } from '../../lib/display';
import { fmtNum } from '../../lib/format';
import { ALL_PAGES, sectionOf } from '../../lib/navigation';
import { pinnedPages, recentPages } from './store';

type Hit = { key: string; href: string; name: string; note: string; right?: string; icon: 'job' | 'page' | 'pin' | 'recent' };
const ICON = { job: FileText, page: CornerDownLeft, pin: Star, recent: History };
/** /jobs/[id] exists as a file only for the pages known at build time, so a job opens with a full load. */
const jobHref = (jobNo: string) => `/jobs/${encodeURIComponent(jobNo)}`;

/** Ctrl K: jobs and pages from one box. */
export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState(''), [jobs, setJobs] = useState<Hit[]>([]), [busy, setBusy] = useState(false), [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const text = q.trim().toLowerCase();

  useEffect(() => {
    if (!text) { setJobs([]); setBusy(false); return; }
    let on = true; setBusy(true);
    const timer = setTimeout(() => {
      // The real server answers with a list; without a server the sample search answers with { jobs }.
      api(`/management/search?q=${encodeURIComponent(text)}`)
        .then((r: any) => (Array.isArray(r) ? r : api(`/jobs?q=${encodeURIComponent(text)}`).then((x: any) => x?.jobs)))
        .then((list: any) => { if (on) setJobs((Array.isArray(list) ? list : []).slice(0, 8).map((j: any) => ({ key: `j${j.id || j.jobNo}`, href: jobHref(j.jobNo), name: displayJobNo(j.jobNo, j.buyer), note: [j.buyer, j.styleNo].filter(Boolean).join(' · '), right: j.orderQty ? `${fmtNum(Number(j.orderQty))} pcs` : '', icon: 'job' }))); })
        .catch(() => { if (on) setJobs([]); })
        .finally(() => { if (on) setBusy(false); });
    }, 160);
    return () => { on = false; clearTimeout(timer); };
  }, [text]);

  const groups = useMemo((): [string, Hit[]][] => {
    if (!text) {
      const pins = pinnedPages(), note = (href: string) => (href.startsWith('/jobs/') ? 'Job 360' : sectionOf(href)?.name || '');
      return [['Pinned', pins.map((p) => ({ key: `p${p.href}`, href: p.href, name: p.name, note: note(p.href), icon: 'pin' as const }))],
        ['Recent', recentPages().slice(1).filter((r) => !pins.some((p) => p.href === r.href)).map((p) => ({ key: `r${p.href}`, href: p.href, name: p.name, note: note(p.href), icon: 'recent' as const }))]];
    }
    const words = text.split(/\s+/), pages = ALL_PAGES.filter((p) => { const t = `${p.section} ${p.name}`.toLowerCase(); return words.every((w) => t.includes(w)); });
    return [['Jobs', jobs], ['Pages', pages.slice(0, 8).map((p) => ({ key: `g${p.href}`, href: p.href, name: p.name, note: p.section, icon: 'page' as const }))]];
  }, [text, jobs]);
  const flat = useMemo(() => groups.flatMap(([, hits]) => hits), [groups]);
  useEffect(() => { setAt(0); }, [text]);
  useEffect(() => { box.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [at]);

  const go = (href: string) => { onClose(); if (href.startsWith('/jobs')) window.location.href = href; else router.push(href); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[at]) go(flat[at].href); else if (text) go(`/jobs?q=${encodeURIComponent(q.trim())}`); }
  };
  let n = -1;
  return createPortal(
    <div className="cmd-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cmd" role="dialog" aria-modal="true" aria-label="Search" ref={box} onKeyDown={onKey}>
        <label><Search size={18} aria-hidden /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Job, style, buyer or page" aria-label="Search jobs and pages" role="combobox" aria-expanded aria-controls="cmd-list" /><kbd>Esc</kbd></label>
        <div id="cmd-list" role="listbox" aria-label="Results">
          {groups.map(([name, hits]) => hits.length > 0 && (
            <section key={name}><h2>{name}</h2>
              {hits.map((h) => { const i = (n += 1), Icon = ICON[h.icon]; return <button key={h.key} type="button" role="option" aria-selected={i === at} onMouseMove={() => i !== at && setAt(i)} onClick={() => go(h.href)}><Icon size={16} aria-hidden /><b>{h.name}</b><span>{h.note}</span>{h.right && <em>{h.right}</em>}</button>; })}
            </section>
          ))}
          {text && !flat.length && <p>{busy ? 'Searching…' : `Nothing found for “${q.trim()}”`}</p>}
          {text && <button type="button" className="cmd-all" onClick={() => go(`/jobs?q=${encodeURIComponent(q.trim())}`)}>All jobs with “{q.trim()}”</button>}
        </div>
      </div>
    </div>, document.body);
}
