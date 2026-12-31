'use client';

import { useScreenState } from '../../../lib/screens';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownUp, Boxes, ClipboardCheck, ClipboardList, Download, History, LayoutDashboard, MapPin, Recycle, Search, Shirt, Tv, X } from 'lucide-react';
import { usePageName } from '../../../components/PagePath';
import Shell from '../../../components/Shell';
import { Alert, Button, SkeletonTable, ToastProvider, useToast } from '../../../components/ui';
import Dashboard, { type JobPreset } from '../../../components/trims/Dashboard';
import HistoryView from '../../../components/trims/HistoryView';
import ImportPanel from '../../../components/trims/ImportPanel';
import GoodsView from '../../../components/trims/GoodsView';
import ItemPanel from '../../../components/trims/ItemPanel';
import JobEditor from '../../../components/trims/JobEditor';
import BinCardList from '../../../components/trims/BinCardList';
import BinCards, { type GoodsRef } from '../../../components/trims/BinCard';
import JobStockPrint from '../../../components/trims/JobStockPrint';
import JobPanel from '../../../components/trims/JobPanel';
import NewChecklists from '../../../components/trims/NewChecklists';
import JobsView from '../../../components/trims/JobsView';
import type { TypedLines } from '../../../components/trims/MissingQty';
import LocationView from '../../../components/trims/LocationView';
import ReuseView from '../../../components/trims/ReuseView';
import StockView from '../../../components/trims/StockView';
import TrimsTvBoard from '../../../components/trims/TrimsTvBoard';
import { FilterBar, NO_FILTER, isFiltered } from '../../../components/trims/shared';
import StartStore from '../../../components/trims/StartStore';
import { useOrderFacts } from '../../../components/trims/ChecklistReview';
import { useTrimsStore } from '../../../components/trims/useTrimsStore';
import { fmtNum } from '../../../lib/format';
import { factOf } from '../../../lib/trims-checklist';
import { buildShelfContents, filterJobs, findJob, isNewChecklist, isRequest, localDay, matchesSearch, shownLines, withPresentJobs } from '../../../lib/trims-store';
import SampleTrims from '../../../components/sample/SampleTrims';
import '../../../components/trims/trims.css';

const TABS = [
  { key: 'DASHBOARD', label: 'Dashboard', Icon: LayoutDashboard },
  { key: 'NEW', label: 'New Checklists', Icon: ClipboardCheck },
  { key: 'JOBS', label: 'Jobs', Icon: ClipboardList },
  { key: 'SAMPLE', label: 'Samples', Icon: Shirt },
  { key: 'RECEIVE', label: 'Receive & Issue', Icon: ArrowDownUp },
  { key: 'STOCK', label: 'Stock', Icon: Boxes },
  { key: 'LOCATION', label: 'Locations', Icon: MapPin },
  { key: 'REUSE', label: 'Reuse', Icon: Recycle },
  { key: 'HISTORY', label: 'History', Icon: History },
  { key: 'TV', label: 'TV', Icon: Tv },
] as const;
type Tab = (typeof TABS)[number]['key'];
/** Tab names used by links from the previous release. */
const OLD_TABS: Record<string, Tab> = { CHECKLIST: 'JOBS', DELIVERY: 'RECEIVE', ISSUE: 'RECEIVE' };

type Panel = { kind: 'job'; jobId: string } | { kind: 'item'; jobId: string; itemId: string } | { kind: 'edit'; jobId: string | null } | { kind: 'import' } | null;

export default function TrimsStorePage() {
  return (
    <Shell title="Trims & Accessories Store">
      <ToastProvider><TrimsStoreScreen /></ToastProvider>
    </Shell>
  );
}

function TrimsStoreScreen() {
  const toast = useToast();
  const { data: stored, state, staleSince, canWrite, update } = useTrimsStore((message) => toast.show(message, 'err'));
  const data = useMemo(() => stored && withPresentJobs(stored), [stored]);
  const [tab, setTab] = useState<Tab>('DASHBOARD');
  usePageName(TABS.find((t) => t.key === tab)!.label);
  const [search, setSearch] = useScreenState('Trims.TrimsStoreScreen.search', '');
  const [filter, setFilter] = useScreenState('Trims.TrimsStoreScreen.filter', NO_FILTER);
  const [preset, setPreset] = useScreenState<JobPreset>('Trims.TrimsStoreScreen.preset', 'ALL');
  const [typed, setTyped] = useState<TypedLines>({});
  const [loans, setLoans] = useState(false);
  const [askFacts, setAskFacts] = useState(false);
  const facts = useOrderFacts(askFacts);
  const shippedOf = useCallback((j: { jobNo: string }) => factOf(facts, j)?.shipped, [facts]);
  const [goodsJob, setGoodsJob] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [printing, setPrinting] = useState<{ goods: GoodsRef[]; none?: boolean } | { stockOf: string } | null>(null);
  const [today, setToday] = useState(() => localDay());

  useEffect(() => {
    const tabOfAddress = (): Tab | undefined => { const wanted = new URLSearchParams(window.location.search).get('tab') ?? ''; return OLD_TABS[wanted] ?? TABS.find((t) => t.key === wanted)?.key; };
    const known = tabOfAddress();
    if (known) setTab(known);
    if (new URLSearchParams(window.location.search).has('import')) setPanel({ kind: 'import' }); // from the Excel Import page
    const back = () => setTab((now) => { const next = tabOfAddress() ?? 'DASHBOARD'; if (next !== now) setPanel(null); return next; });
    window.addEventListener('popstate', back);
    const t = setInterval(() => setToday(localDay()), 60000); // the TV stays open past midnight
    return () => { clearInterval(t); window.removeEventListener('popstate', back); };
  }, []);
  useEffect(() => { if (tab === 'JOBS' || panel?.kind === 'job') setAskFacts(true); }, [tab, panel]); // asked once
  const go = (next: Tab) => {
    setTab(next);
    setPanel(null);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', next);
    if (url.href !== window.location.href) window.history.pushState({}, '', url);
  };

  const all = data?.jobs;
  const taken = useMemo(() => (all ?? []).filter((j) => !isRequest(j)), [all]), arrived = useMemo(() => (all ?? []).filter(isNewChecklist), [all]), waiting = arrived.filter((j) => j.checklistStatus === 'PENDING_REVIEW').length;
  // A closed job needs no more work, but what is left of it still lies on a rack and its history stays.
  const open = useMemo(() => taken.filter((j) => !j.closedAt), [taken]), pool = tab === 'NEW' ? arrived : tab === 'DASHBOARD' || tab === 'RECEIVE' || tab === 'TV' ? open : taken;
  const filtered = useMemo(() => filterJobs(pool, filter), [pool, filter]);
  const jobs = useMemo(() => filtered.filter((j) => matchesSearch(j, search)), [filtered, search]);
  const shows = useMemo(() => shownLines(jobs, Boolean(filter.item)), [jobs, filter.item]);
  const contents = useMemo(() => buildShelfContents(all ?? []), [all]);

  const nav = (
    <nav className="ts-tabs" aria-label="Trims Store">
      {TABS.filter((t) => canWrite || t.key !== 'RECEIVE').map(({ key, label, Icon }) => (
        <button key={key} type="button" className={tab === key ? 'is-on' : ''} aria-current={tab === key ? 'page' : undefined} onClick={() => go(key)}><Icon size={16} />{label}{key === 'NEW' && waiting > 0 && <em>{fmtNum(waiting)}</em>}</button>
      ))}
    </nav>
  );
  if (tab === 'SAMPLE') return <div className="ts" data-nos>{nav}<SampleTrims /></div>;
  if (state === 'EMPTY') return <StartStore canWrite={canWrite} update={update} />;
  if (!data && state === 'OFFLINE') return <Alert tone="danger" action={<Button size="sm" onClick={() => window.location.reload()}>Reload</Button>}>The ERP server is not connected.</Alert>;
  if (!data && state === 'BROWSER_FULL') return <Alert tone="danger" action={<Button size="sm" onClick={() => window.location.reload()}>Reload</Button>}>The store data could not be loaded.</Alert>;
  if (!data) return <SkeletonTable rows={10} cols={6} />;

  const openJob = (jobId: string) => setPanel({ kind: 'job', jobId });
  const openItem = (jobId: string, itemId: string) => setPanel({ kind: 'item', jobId, itemId });
  const printBin = (goods: GoodsRef[], none?: boolean) => setPrinting({ goods, none });
  const stockOf = printing && 'stockOf' in printing ? data.jobs.find((j) => j.id === printing.stockOf) : undefined;
  const view = { data, jobs, shows, today, update, canWrite, openJob, printBin, notify: toast.show };
  const job = panel && 'jobId' in panel ? data.jobs.find((j) => j.id === panel.jobId) ?? null : null;
  const item = panel?.kind === 'item' ? job?.items.find((it) => it.id === panel.itemId) : undefined;
  const narrowed = Boolean(search) || isFiltered(filter);
  // Enter (also sent by a barcode scanner) opens the job straight away, for the work of the current tab.
  const openFound = () => {
    const found = findJob(data.jobs, search) ?? (jobs.length === 1 ? jobs[0] : null);
    if (!found) return;
    if (tab === 'RECEIVE' && !found.closedAt) setGoodsJob(found.id);
    else if (tab !== 'LOCATION') openJob(found.id);
  };
  const showJobs = (p: JobPreset) => { setPreset(p); go('JOBS'); };

  const backup = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(stored)], { type: 'application/json' }));
    a.download = `trims-store-${today}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="ts" data-nos>
      {nav}
      {state === 'OFFLINE' && tab !== 'TV' && <Alert tone="danger">Server not connected. Data of {staleSince?.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}. Nothing can be saved now.</Alert>}
      {state === 'BROWSER_FULL' && <Alert tone="danger" action={<Button size="sm" onClick={backup}>Download data</Button>}>Not saved. This browser cannot store the data.</Alert>}
      {tab !== 'TV' && !(tab === 'RECEIVE' && goodsJob) && (
        <div className="ts-bar">
          <label className="ts-search"><Search size={16} aria-hidden /><input type="text" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') openFound(); }} placeholder="Job, buyer, style, item, supplier" aria-label="Search the store" />{search && <button type="button" className="ts-link" aria-label="Clear search" onClick={() => setSearch('')}><X size={15} /></button>}</label>
          <FilterBar jobs={pool} filter={filter} setFilter={setFilter} />
          {narrowed && <Button variant="quiet" onClick={() => { setSearch(''); setFilter(NO_FILTER); }}>Clear</Button>}
          {tab !== 'NEW' && <><span className="ts-count">{fmtNum(jobs.length)} of {fmtNum(pool.length)} jobs</span>
          <span className="spacer" />
          <Button variant="quiet" onClick={backup}><Download size={15} />Backup</Button></>}
        </div>
      )}

      {tab === 'DASHBOARD' && <Dashboard {...view} showJobs={showJobs} showTab={go} setBuyer={(buyer) => setFilter({ ...filter, buyer })} setMerchandiser={(merchandiser) => setFilter({ ...filter, merchandiser })} />}
      {tab === 'NEW' && <NewChecklists {...view} />}
      {tab === 'JOBS' && <JobsView {...view} preset={preset} setPreset={setPreset} typed={typed} setTyped={setTyped} shippedOf={shippedOf} newJob={() => setPanel({ kind: 'edit', jobId: null })} importFile={() => setPanel({ kind: 'import' })} />}
      {tab === 'RECEIVE' && canWrite && <GoodsView {...view} jobId={goodsJob} setJobId={setGoodsJob} />}
      {tab === 'STOCK' && <StockView {...view} openItem={openItem} />}
      {tab === 'LOCATION' && <LocationView {...view} filtered={narrowed} openItem={openItem} />}
      {tab === 'REUSE' && <ReuseView {...view} loans={loans} setLoans={setLoans} />}
      {tab === 'HISTORY' && <HistoryView {...view} />}
      {tab === 'TV' && <TrimsTvBoard allJobs={open} jobs={filtered} filter={filter} setFilter={setFilter} racks={data.racks} contents={contents} gatePasses={data.gatePasses} staleSince={state === 'OFFLINE' ? staleSince : null} />}

      {panel?.kind === 'job' && job && (
        <JobPanel key={job.id} onPrint={() => setPrinting({ stockOf: job.id })} onBinCards={(items) => printBin(items.map((it) => ({ jobId: job.id, itemId: it.id })))} job={job} shipped={shippedOf(job)} openJob={openJob} data={data} today={today} update={update} canWrite={canWrite} notify={toast.show} onClose={() => setPanel(null)} onEdit={() => setPanel({ kind: 'edit', jobId: job.id })} onGoods={() => { setGoodsJob(job.id); go('RECEIVE'); }} onItem={(it) => openItem(job.id, it.id)} />
      )}
      {panel?.kind === 'item' && job && item && <ItemPanel key={item.id} onPrint={() => printBin([{ jobId: job.id, itemId: item.id }])} job={job} item={item} data={data} today={today} update={update} canWrite={canWrite} notify={toast.show} onClose={() => setPanel(null)} onJob={() => openJob(job.id)} />}
      {panel?.kind === 'edit' && <JobEditor key={panel.jobId ?? 'new'} job={job} data={data} today={today} update={update} notify={toast.show} onClose={() => setPanel(null)} onSaved={openJob} />}
      {printing && 'goods' in printing && (printing.goods.length > 1 ? <BinCardList goods={printing.goods} none={printing.none} data={data} onClose={() => setPrinting(null)} /> : <BinCards goods={printing.goods} data={data} onClose={() => setPrinting(null)} />)}
      {stockOf && <JobStockPrint job={stockOf} data={data} onClose={() => setPrinting(null)} />}
      {panel?.kind === 'import' && canWrite && <ImportPanel data={data} today={today} update={update} notify={toast.show} onClose={() => setPanel(null)} />}
    </div>
  );
}
