'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import Link from 'next/link';
import Shell from '../../../components/Shell';
import trimsConsolidatedDefault from '../../../data/trims-consolidated-default.json';
import {
  TOTAL_MASTER_RACKS,
  TOTAL_MASTER_SHELVES,
  getMasterRackBuyerColor,
  inferCategoryFromShelfItems,
} from '../../../data/trims-master-racks';
import TrimsTvBoard from '../../../components/trims/TrimsTvBoard';
import {
  EMPTY_SHELF,
  allocateJobs,
  applyDelivery,
  applyReceive,
  buildShelfContents,
  computeJobStatus,
  defaultRacks,
  findJob,
  inStockQty,
  issuableQty,
  itemLocation,
  localDay,
  mergeJobs,
  migrateV13Jobs,
  migrateV13Racks,
  moveSurplus,
  shelfKey,
  surplusLines,
  type GatePass,
  type ReceiveEntry,
  type ShelfLine,
  type StoreRack,
  type StoreShelf,
  type SurplusLine,
  type TrimsJob as TrimsChecklistRecord,
} from '../../../lib/trims-store';
import { Badge, DataGrid, GridColumn, RecordPanel, DrillPopup, DrillTarget } from '../../../components/ui';
import { fmtDate, fmtNum } from '../../../lib/format';
import {
  parseTrimsFile,
  type ChecklistStatus,
  type QualityStatus,
  type TrimsCategory,
  type TrimsWorkbookParseResult,
} from '../../../lib/trims-workbook-parser';
import {
  Package,
  Layers,
  Truck,
  MapPin,
  RotateCcw,
  Tv,
  Search,
  Filter,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowRight,
  Clock,
  Maximize2,
  Minimize2,
  Printer,
  Download,
  Plus,
  Save,
  ShieldAlert,
  Boxes,
  FileCheck,
  CheckSquare,
  Sparkles,
  RefreshCw,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Eye,
  Info,
  SlidersHorizontal,
  Tag,
  Warehouse,
  Edit3,
  Sliders,
  History,
  Upload,
  FileSpreadsheet,
  Trash2,
  X
} from 'lucide-react';

const INITIAL_CHECKLISTS = trimsConsolidatedDefault.jobs as TrimsChecklistRecord[];
const STORE_KEYS = {
  jobs: 'nfl_trims_checklists_v14',
  racks: 'nfl_trims_racks_v14',
  gatePasses: 'nfl_trims_gate_passes_v14',
};

function readSaved<T>(key: string): T[] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export default function TrimsStorePage() {
  // Navigation Tabs:
  // CHECKLIST | RECEIVE | STOCK | DELIVERY | LOCATION | REUSE | TV
  const [activeTab, setActiveTab] = useState<'CHECKLIST' | 'RECEIVE' | 'STOCK' | 'DELIVERY' | 'LOCATION' | 'REUSE' | 'TV'>('CHECKLIST');
  const [recordJob, setRecordJob] = useState<TrimsChecklistRecord | null>(null);
  const [drillTarget, setDrillTarget] = useState<DrillTarget | null>(null);

  // Jobs and the rack layout are stored; what lies on each shelf is always worked out from the jobs.
  const [checklists, setChecklists] = useState<TrimsChecklistRecord[]>(INITIAL_CHECKLISTS);
  const [racks, setRacks] = useState<StoreRack[]>(defaultRacks);
  const [gatePasses, setGatePasses] = useState<GatePass[]>([]);
  const [loaded, setLoaded] = useState(false);

  // Saved data is read after the first render so the page matches the prerendered HTML.
  useEffect(() => {
    const oldRacks = readSaved<Parameters<typeof migrateV13Racks>[0][number]>('nfl_trims_racks_v13');
    const nextRacks = readSaved<StoreRack>(STORE_KEYS.racks) ?? (oldRacks ? migrateV13Racks(oldRacks) : defaultRacks());
    const oldJobs = readSaved<TrimsChecklistRecord>('nfl_trims_checklists_v13');
    const nextJobs = readSaved<TrimsChecklistRecord>(STORE_KEYS.jobs)
      ?? (oldJobs ? allocateJobs(migrateV13Jobs(oldJobs, INITIAL_CHECKLISTS), nextRacks) : null);
    setRacks(nextRacks);
    if (nextJobs) setChecklists(nextJobs);
    setGatePasses(readSaved<GatePass>(STORE_KEYS.gatePasses) ?? []);
    setLoaded(true);
  }, []);

  const shelfContents = useMemo(() => buildShelfContents(checklists), [checklists]);
  const surplusTrims = useMemo(() => surplusLines(checklists), [checklists]);
  const unassigned = useMemo(
    () => checklists.flatMap((job) => job.items
      .filter((item) => !item.rackNo && (inStockQty(item) > 0 || item.receivedQty <= 0))
      .map((item): ShelfLine => ({ jobId: job.id, jobNo: job.jobNo, buyer: job.buyer, item, inStock: inStockQty(item) }))),
    [checklists]
  );

  // Workbook / CSV Import Modal State
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importDragging, setImportDragging] = useState(false);
  const [importMode, setImportMode] = useState<'MERGE' | 'REPLACE'>('MERGE');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<{ fileName: string; result: TrimsWorkbookParseResult; finalJobsCount: number } | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleWorkbookFile = async (file: File | null | undefined) => {
    if (!file) return;
    setImportError(null);
    setImportSummary(null);
    setIsImporting(true);
    try {
      const result = await parseTrimsFile(file);
      if (result.jobs.length === 0) {
        setImportError(
          'No valid records found in the file. Please ensure it contains Job No and Item / Name of Item rows (supports .xlsx, .xls, and .csv).'
        );
        return;
      }

      const nextChecklists = allocateJobs(mergeJobs(importMode === 'REPLACE' ? [] : checklists, result.jobs), racks);
      setChecklists(nextChecklists);
      if (nextChecklists.length > 0) {
        addRecentSearch(nextChecklists[0].jobNo);
      }
      setImportSummary({ fileName: file.name, result, finalJobsCount: nextChecklists.length });
      showNotification(
        'success',
        `Imported ${result.jobs.length} jobs with ${result.totalItems.toLocaleString()} items from ${file.name}.`
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to read file.';
      setImportError(`Import failed: ${message}`);
    } finally {
      setIsImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetToDemoData = () => {
    setChecklists(INITIAL_CHECKLISTS);
    setRacks(defaultRacks());
    setGatePasses([]);
    setImportSummary(null);
    setImportError(null);
    showNotification('info', 'Reset Trims Store to consolidated workbook data & master rack layout.');
  };

  // Recent Searches state
  const [recentSearches, setRecentSearches] = useState<string[]>(['47528', '48314', '48519', '48248', '47597']);
  useEffect(() => {
    const saved = readSaved<string>('nfl_trims_recent_searches_v4');
    if (saved) setRecentSearches(saved);
  }, []);

  const addRecentSearch = (jobNo: string) => {
    const clean = jobNo.replace(/#/g, '').trim();
    if (!clean) return;
    setRecentSearches(prev => {
      const next = [clean, ...prev.filter(j => j !== clean)].slice(0, 5);
      if (typeof window !== 'undefined') {
        localStorage.setItem('nfl_trims_recent_searches_v4', JSON.stringify(next));
      }
      return next;
    });
  };

  const removeRecentSearch = (jobNo: string) => {
    setRecentSearches(prev => {
      const next = prev.filter(j => j !== jobNo);
      if (typeof window !== 'undefined') {
        localStorage.setItem('nfl_trims_recent_searches_v4', JSON.stringify(next));
      }
      return next;
    });
  };

  // Save changes; a browser that refuses to store them must never look like a successful save.
  const save = (key: string, value: unknown) => {
    if (!loaded) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      showNotification('danger', 'NOT SAVED: this browser has no storage space left. Do not close this page.');
    }
  };
  useEffect(() => save(STORE_KEYS.jobs, checklists), [checklists, loaded]);
  useEffect(() => save(STORE_KEYS.racks, racks), [racks, loaded]);
  useEffect(() => save(STORE_KEYS.gatePasses, gatePasses), [gatePasses, loaded]);

  // Read URL search param for tab synchronization
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      if (tabParam && ['CHECKLIST', 'RECEIVE', 'STOCK', 'DELIVERY', 'LOCATION', 'REUSE', 'TV'].includes(tabParam)) {
        setActiveTab(tabParam as any);
      }
    }
  }, []);

  // Update URL on tab change without full reload and CLEAR POPUP
  const handleTabChange = (t: typeof activeTab) => {
    setActiveTab(t);
    setDetailModalJob(null); // Never show popups when switching tabs!
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', t);
      window.history.replaceState({}, '', url.toString());
    }
  };

  // Toast / Banner alert notification
  const [notification, setNotification] = useState<{ type: 'success' | 'danger' | 'info'; message: string } | null>(null);

  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const showNotification = (type: 'success' | 'danger' | 'info', message: string) => {
    clearTimeout(noticeTimer.current);
    setNotification({ type, message });
    noticeTimer.current = setTimeout(() => setNotification(null), 5000);
  };

  // ==========================================================================
  // TAB 1: CHECKLIST REQUESTS STATE & ACTIONS (WITH INLINE ACCORDION UNFOLD)
  // ==========================================================================
  const [checklistFilter, setChecklistFilter] = useState<'ALL' | 'PENDING' | 'ACCEPTED' | 'REVIEW_REQUESTED'>('ALL');
  const [unfoldedJobIds, setUnfoldedJobIds] = useState<Record<string, boolean>>({});
  const [reviewModalJob, setReviewModalJob] = useState<TrimsChecklistRecord | null>(null);
  const [reviewNoteInput, setReviewNoteInput] = useState('');

  const toggleUnfoldJob = (jobId: string) => {
    setUnfoldedJobIds(prev => ({
      ...prev,
      [jobId]: !prev[jobId]
    }));
  };

  const filteredChecklistRequests = useMemo(() => {
    return checklists.filter(c => {
      if (checklistFilter === 'PENDING') return c.checklistStatus === 'PENDING_REVIEW';
      if (checklistFilter === 'ACCEPTED') return c.checklistStatus === 'ACCEPTED';
      if (checklistFilter === 'REVIEW_REQUESTED') return c.checklistStatus === 'REVIEW_REQUESTED';
      return true;
    });
  }, [checklists, checklistFilter]);

  const handleAcceptChecklist = (jobId: string) => {
    setChecklists(prev => prev.map(c => {
      if (c.id === jobId) {
        const updated = {
          ...c,
          checklistStatus: 'ACCEPTED' as ChecklistStatus,
          acceptedAt: localDay(),
          acceptedBy: 'Trims Store In-charge'
        };
        return {
          ...updated,
          presentStatus: computeJobStatus(updated)
        };
      }
      return c;
    }));
    const found = checklists.find(c => c.id === jobId);
    if (found) addRecentSearch(found.jobNo);
    showNotification('success', `Checklist for Job ${found?.jobNo} accepted. Ready for physical order receiving.`);
  };

  const handleSendReviewRequest = () => {
    if (!reviewModalJob || !reviewNoteInput.trim()) return;
    setChecklists(prev => prev.map(c => {
      if (c.id === reviewModalJob.id) {
        const updated = {
          ...c,
          checklistStatus: 'REVIEW_REQUESTED' as ChecklistStatus,
          storeReviewNote: reviewNoteInput.trim(),
          reviewRequestedAt: localDay()
        };
        return {
          ...updated,
          presentStatus: computeJobStatus(updated)
        };
      }
      return c;
    }));
    showNotification('danger', `Job ${reviewModalJob.jobNo} marked Review Requested. Please inform ${reviewModalJob.merchandiser}.`);
    setReviewModalJob(null);
    setReviewNoteInput('');
  };

  // ==========================================================================
  // TAB 2: ORDER RECEIVE STATE & ACTIONS
  // ==========================================================================
  const [receiveSearchJob, setReceiveSearchJob] = useState('');
  const selectedReceiveJob = useMemo(() => {
    return findJob(checklists, receiveSearchJob);
  }, [checklists, receiveSearchJob]);

  const [receiveFormState, setReceiveFormState] = useState<Record<string, ReceiveEntry>>({});

  useEffect(() => {
    if (selectedReceiveJob) {
      addRecentSearch(selectedReceiveJob.jobNo);
      const initialMap: Record<string, ReceiveEntry> = {};
      selectedReceiveJob.items.forEach(it => {
        initialMap[it.id] = {
          receiveQty: 0,
          qualityStatus: it.qualityStatus,
          rackNo: it.rackNo,
          shelfNo: it.shelfNo
        };
      });
      setReceiveFormState(initialMap);
    } else {
      setReceiveFormState({});
    }
  }, [selectedReceiveJob]);

  const handleFillBalance = () => {
    if (!selectedReceiveJob) return;
    setReceiveFormState(prev => Object.fromEntries(
      selectedReceiveJob.items.map(it => [it.id, { ...prev[it.id], receiveQty: it.balanceQty }])
    ));
  };

  const handlePassAllReceive = () => {
    if (!selectedReceiveJob) return;
    setReceiveFormState(prev => {
      const next = { ...prev };
      selectedReceiveJob.items.forEach(it => {
        // Goods that have not arrived cannot pass inspection.
        if (next[it.id] && (it.receivedQty > 0 || next[it.id].receiveQty > 0)) {
          next[it.id] = { ...next[it.id], qualityStatus: 'PASS' };
        }
      });
      return next;
    });
    showNotification('success', 'All received items set to PASS. Press Save Receive to record it.');
  };

  const handleSaveReceive = () => {
    if (!selectedReceiveJob) return;
    const { job, receivedLines, failed } = applyReceive(selectedReceiveJob, receiveFormState, localDay());
    if (job.items.every((it, i) => it === selectedReceiveJob.items[i])) {
      showNotification('info', 'Nothing to save. Enter a receive quantity, a new place or a quality result first.');
      return;
    }
    setChecklists(prev => prev.map(c => (c.id === job.id ? job : c)));
    if (failed.length > 0) {
      showNotification('danger', `Saved. Inspection FAIL for: ${failed.join(', ')}. These cannot be issued. Please inform ${job.merchandiser}.`);
    } else {
      showNotification('success', receivedLines > 0 ? `${receivedLines} item(s) received for Job ${job.jobNo}.` : `Changes saved for Job ${job.jobNo}.`);
    }
  };

  // ==========================================================================
  // TAB 3: PRESENT STOCK STATE, KPI CARD FILTERS & QUALITY INSPECTION MODAL
  // ==========================================================================
  const [stockBuyerFilter, setStockBuyerFilter] = useState('ALL');
  const [stockMerchFilter, setStockMerchFilter] = useState('ALL');
  const [stockTnaSlotFilter, setStockTnaSlotFilter] = useState('ALL');
  const [stockSewingFilter, setStockSewingFilter] = useState('ALL');
  const [stockStatusFilter, setStockStatusFilter] = useState<string>('ALL');
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  
  // Interactive KPI Card Filter State
  const [kpiCardFilter, setKpiCardFilter] = useState<
    'ALL' | 'HIGH_ORDER' | 'RECEIVED' | 'QUALITY_PASS' | 'QUALITY_FAIL' | 'DELIVERED' | 'PARTIAL' | 'CHECKLIST_PENDING'
  >('ALL');

  const [detailModalJob, setDetailModalJob] = useState<TrimsChecklistRecord | null>(null);
  const [detailModalFullscreen, setDetailModalFullscreen] = useState(false);
  const [modalQualityMode, setModalQualityMode] = useState(false);
  const [modalQualityDraft, setModalQualityDraft] = useState<Record<string, { status: QualityStatus; remarks: string }>>({});

  useEffect(() => {
    if (detailModalJob) {
      const draft: Record<string, { status: QualityStatus; remarks: string }> = {};
      detailModalJob.items.forEach(it => {
        draft[it.id] = {
          status: it.qualityStatus || 'PENDING',
          remarks: it.failRemarks || ''
        };
      });
      setModalQualityDraft(draft);
    } else {
      setModalQualityDraft({});
      setModalQualityMode(false);
    }
  }, [detailModalJob]);

  const stockKpis = useMemo(() => {
    const totalJobs = checklists.length;
    const totalOrderQty = checklists.reduce((acc, j) => acc + j.orderQty, 0);

    let totalRequiredItems = 0;
    let totalReceivedItems = 0;
    let totalInspectionPass = 0;
    let totalInspectionFail = 0;
    let totalDeliveredUnits = 0;
    let partialReceivedJobsCount = 0;

    checklists.forEach(j => {
      const status = computeJobStatus(j);
      if (status === 'Partial Received Due') partialReceivedJobsCount++;
      j.items.forEach(it => {
        totalRequiredItems += it.totalOrderQty;
        totalReceivedItems += it.receivedQty;
        totalDeliveredUnits += it.deliveredQty;
        if (it.qualityStatus === 'PASS' && it.receivedQty > 0) totalInspectionPass++;
        if (it.qualityStatus === 'FAIL') totalInspectionFail++;
      });
    });

    const acceptedChecklistsCount = checklists.filter(j => j.checklistStatus === 'ACCEPTED').length;

    return {
      totalJobs,
      totalOrderQty,
      totalReceivedItems,
      totalInspectionPass,
      totalInspectionFail,
      totalDeliveredUnits,
      partialReceivedJobsCount,
      acceptedChecklistsCount
    };
  }, [checklists]);

  const openTrimsPendingDrill = (ev: React.MouseEvent, mode: 'CHECKLIST_PENDING' | 'PARTIAL' | 'FAIL' = 'CHECKLIST_PENDING') => {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const targetJobs = checklists.filter((j) => {
      if (mode === 'CHECKLIST_PENDING') return j.checklistStatus !== 'ACCEPTED';
      if (mode === 'PARTIAL') return computeJobStatus(j) === 'Partial Received Due';
      return j.items.some((it) => it.qualityStatus === 'FAIL');
    });

    const buyerMap = new Map<string, { value: number; jobs: Set<string> }>();
    const itemMap = new Map<string, { value: number; jobs: Set<string> }>();

    targetJobs.forEach((j) => {
      const relevantItems = j.items.filter((it) =>
        mode === 'FAIL'
          ? it.qualityStatus === 'FAIL'
          : mode === 'PARTIAL'
          ? it.balanceQty > 0
          : true
      );
      const b = buyerMap.get(j.buyer) || { value: 0, jobs: new Set<string>() };
      b.value += relevantItems.length;
      b.jobs.add(j.jobNo);
      buyerMap.set(j.buyer, b);

      relevantItems.forEach((it) => {
        const key = `${it.category}: ${it.itemName}`;
        const m = itemMap.get(key) || { value: 0, jobs: new Set<string>() };
        m.value += mode === 'PARTIAL' ? it.balanceQty : it.totalOrderQty;
        m.jobs.add(j.jobNo);
        itemMap.set(key, m);
      });
    });

    const tone: 'balance' | 'mid' = mode === 'FAIL' ? 'balance' : 'mid';
    const byBuyer = Array.from(buyerMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([key, v]) => ({
        key,
        label: key,
        value: v.value,
        jobs: v.jobs.size,
        tone,
        filter: { key: 'buyer', label: 'Buyer', value: key },
      }));

    const byReason = Array.from(itemMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .slice(0, 12)
      .map(([key, v]) => ({
        key,
        label: key,
        value: v.value,
        jobs: v.jobs.size,
        tone,
        filter: { key: 'item', label: 'Item', value: key },
      }));

    const jobs = targetJobs.map((j) => ({
      jobNo: j.jobNo,
      buyer: j.buyer,
      style: j.styleNo,
      qty: j.items.length,
      unit: 'pcs' as const,
      status: j.checklistStatus === 'ACCEPTED' ? computeJobStatus(j) : j.checklistStatus,
    }));

    setDrillTarget({
      title:
        mode === 'CHECKLIST_PENDING'
          ? 'Pending Trims Checklists — By Buyer & Item'
          : mode === 'PARTIAL'
          ? 'Partial Received Trims — Balance by Buyer & Item'
          : 'Quality Failed Trims — By Buyer & Item',
      subtitle: 'Double-click breakdown (Buyer / Item / Jobs)',
      anchorRect: rect,
      total: targetJobs.reduce((s, j) => s + j.items.length, 0),
      unit: 'pcs',
      totalJobs: targetJobs.length,
      tone,
      byBuyer,
      byReason,
      jobs,
    });
  };

  const filteredStockJobs = useMemo(() => {
    return checklists.filter(j => {
      if (kpiCardFilter === 'HIGH_ORDER' && j.orderQty < 4000) return false;
      if (kpiCardFilter === 'RECEIVED') {
        const hasRecv = j.items.some(it => it.receivedQty > 0);
        if (!hasRecv) return false;
      }
      if (kpiCardFilter === 'QUALITY_PASS') {
        const received = j.items.filter(it => it.receivedQty > 0);
        if (received.length === 0 || received.some(it => it.qualityStatus !== 'PASS')) return false;
      }
      if (kpiCardFilter === 'QUALITY_FAIL') {
        const hasFail = j.items.some(it => it.qualityStatus === 'FAIL');
        if (!hasFail) return false;
      }
      if (kpiCardFilter === 'DELIVERED') {
        const hasDeliv = j.items.some(it => it.deliveredQty > 0);
        if (!hasDeliv) return false;
      }
      if (kpiCardFilter === 'PARTIAL') {
        const st = computeJobStatus(j);
        if (st !== 'Partial Received Due') return false;
      }
      if (kpiCardFilter === 'CHECKLIST_PENDING') {
        if (j.checklistStatus === 'ACCEPTED') return false;
      }

      if (stockBuyerFilter !== 'ALL' && j.buyer !== stockBuyerFilter) return false;
      if (stockMerchFilter !== 'ALL' && j.merchandiser !== stockMerchFilter) return false;
      if (stockTnaSlotFilter !== 'ALL' && j.tnaSlot !== stockTnaSlotFilter) return false;
      if (stockSewingFilter !== 'ALL' && !j.sewingLine.includes(stockSewingFilter)) return false;
      
      const dynStatus = computeJobStatus(j);
      if (stockStatusFilter !== 'ALL' && dynStatus !== stockStatusFilter) return false;

      if (stockSearchQuery.trim()) {
        const q = stockSearchQuery.replace(/#/g, '').toLowerCase();
        return j.jobNo.toLowerCase().includes(q) ||
               j.styleNo.toLowerCase().includes(q) ||
               j.buyer.toLowerCase().includes(q) ||
               j.merchandiser.toLowerCase().includes(q);
      }
      return true;
    });
  }, [checklists, kpiCardFilter, stockBuyerFilter, stockMerchFilter, stockTnaSlotFilter, stockSewingFilter, stockStatusFilter, stockSearchQuery]);

  const handleSaveModalQuality = () => {
    if (!detailModalJob) return;

    const items = detailModalJob.items.map(it => {
      const entry = modalQualityDraft[it.id];
      return entry ? { ...it, qualityStatus: entry.status, failRemarks: entry.remarks || undefined } : it;
    });
    const updatedJob: TrimsChecklistRecord = {
      ...detailModalJob,
      items,
      presentStatus: computeJobStatus({ ...detailModalJob, items })
    };
    setChecklists(prev => prev.map(c => (c.id === updatedJob.id ? updatedJob : c)));
    setDetailModalJob(updatedJob);
    setModalQualityMode(false);

    const failed = items.filter(it => it.qualityStatus === 'FAIL').map(it => it.itemName);
    if (failed.length > 0) {
      showNotification('danger', `Saved. Quality FAIL for Job ${updatedJob.jobNo}: ${failed.join(', ')}. These cannot be issued.`);
    } else {
      showNotification('success', `Quality status saved for Job ${updatedJob.jobNo}.`);
    }
  };

  // ==========================================================================
  // TAB 4: ORDER DELIVERY STATE & ACTIONS
  // ==========================================================================
  const [deliverySearchJob, setDeliverySearchJob] = useState('');
  const selectedDeliveryJob = useMemo(() => {
    return findJob(checklists, deliverySearchJob);
  }, [checklists, deliverySearchJob]);

  const [deliveryCheckedMap, setDeliveryCheckedMap] = useState<Record<string, boolean>>({});
  const [deliveryQtyMap, setDeliveryQtyMap] = useState<Record<string, number>>({});
  const [deliveryGatePassIssued, setDeliveryGatePassIssued] = useState<GatePass | null>(null);
  const [printPass, setPrintPass] = useState<GatePass | null>(null);
  useEffect(() => {
    if (!printPass) return;
    window.print();
    setPrintPass(null);
  }, [printPass]);
  // The gate pass stays on screen after saving; it clears only when another job is opened.
  useEffect(() => setDeliveryGatePassIssued(null), [selectedDeliveryJob?.id]);

  useEffect(() => {
    if (selectedDeliveryJob) {
      addRecentSearch(selectedDeliveryJob.jobNo);
      const checked: Record<string, boolean> = {};
      const qtys: Record<string, number> = {};
      selectedDeliveryJob.items.forEach(it => {
        checked[it.id] = false;
        qtys[it.id] = issuableQty(it);
      });
      setDeliveryCheckedMap(checked);
      setDeliveryQtyMap(qtys);
    } else {
      setDeliveryCheckedMap({});
      setDeliveryQtyMap({});
    }
  }, [selectedDeliveryJob]);

  const handleDeliverAllClick = () => {
    if (!selectedDeliveryJob) return;
    const nextQtys: Record<string, number> = {};
    const nextChecked: Record<string, boolean> = {};
    selectedDeliveryJob.items.forEach(it => {
      const remainingInStore = issuableQty(it);
      nextQtys[it.id] = remainingInStore;
      nextChecked[it.id] = remainingInStore > 0;
    });
    setDeliveryQtyMap(nextQtys);
    setDeliveryCheckedMap(nextChecked);
    showNotification('info', 'All issuable stock selected. Press Issue Floor Gate Pass to record it.');
  };

  const handleConfirmDelivery = () => {
    if (!selectedDeliveryJob) return;

    const wanted = Object.fromEntries(
      selectedDeliveryJob.items.filter(it => deliveryCheckedMap[it.id]).map(it => [it.id, deliveryQtyMap[it.id] ?? 0])
    );
    const { job, lines } = applyDelivery(selectedDeliveryJob, wanted);
    if (lines.length === 0) {
      showNotification('danger', 'No gate pass issued. Tick at least one item with stock and a quantity.');
      return;
    }
    const now = new Date();
    const pass: GatePass = {
      no: `GP-TRIM-${job.jobNo.replace(/\s+/g, '-')}-${localDay(now).slice(2).replace(/-/g, '')}-${[now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join('')}`,
      jobNo: job.jobNo,
      buyer: job.buyer,
      styleNo: job.styleNo,
      sewingLine: job.sewingLine,
      issuedAt: now.toISOString(),
      lines
    };
    setChecklists(prev => prev.map(c => (c.id === job.id ? job : c)));
    setGatePasses(prev => [pass, ...prev]);
    setDeliveryGatePassIssued(pass);
    showNotification('success', `Gate Pass ${pass.no}: ${lines.length} item(s) issued for Job ${job.jobNo}.`);
  };

  // ==========================================================================
  // TAB 5: LOCATION TRACKING STATE (3 SUB-TABS: LAYOUT, JOB_SEARCH, CUSTOMIZE)
  // ==========================================================================
  const [locationSubTab, setLocationSubTab] = useState<'LAYOUT' | 'JOB_SEARCH' | 'CUSTOMIZE'>('LAYOUT');
  const [selectedRackId, setSelectedRackId] = useState<string>('RACK-01A');
  const [rackSideFilter, setRackSideFilter] = useState<'ALL' | 'A' | 'B'>('ALL');
  const [locationJobQuery, setLocationJobQuery] = useState('47528');

  const visibleRacks = useMemo(() => {
    if (rackSideFilter === 'ALL') return racks;
    return racks.filter(r => r.side === rackSideFilter);
  }, [racks, rackSideFilter]);

  const activeRack = useMemo(() => {
    return racks.find(r => r.rackId === selectedRackId) || racks[0];
  }, [racks, selectedRackId]);

  const searchedJobLocations = useMemo(() => findJob(checklists, locationJobQuery), [checklists, locationJobQuery]);
  const [openShelves, setOpenShelves] = useState<Record<string, boolean>>({});
  const [showUnassigned, setShowUnassigned] = useState(false);

  const rackTotals = useMemo(() => new Map(racks.map((r) => {
    const shelves = r.shelves.map((s) => shelfContents.get(shelfKey(r.rackId, s.shelfNo)) ?? EMPTY_SHELF);
    return [r.rackId, {
      stored: shelves.reduce((n, c) => n + c.stored.length, 0),
      due: shelves.reduce((n, c) => n + c.due.length, 0),
      usedShelves: shelves.filter((c) => c.stored.length > 0).length,
    }];
  })), [racks, shelfContents]);

  const [customRackBuyer, setCustomRackBuyer] = useState<string>(activeRack.dedicatedBuyer);
  const [customShelvesState, setCustomShelvesState] = useState<StoreShelf[]>(activeRack.shelves);

  useEffect(() => {
    setCustomRackBuyer(activeRack.dedicatedBuyer);
    setCustomShelvesState(activeRack.shelves);
  }, [activeRack]);

  // Items the layout no longer allows on their shelf move to one that fits; places chosen by hand stay.
  const saveRack = (rack: StoreRack) => {
    const nextRacks = racks.map(r => (r.rackId === rack.rackId ? rack : r));
    setRacks(nextRacks);
    setChecklists(allocateJobs(checklists, nextRacks));
  };

  const handleSaveRackLayout = () => {
    saveRack({
      ...activeRack,
      dedicatedBuyer: customRackBuyer,
      shelves: customShelvesState.map(s => ({ ...s, plannedItems: s.plannedItems.map(x => x.trim()).filter(Boolean) }))
    });
    showNotification('success', `${activeRack.rackId} saved for ${customRackBuyer}. Item places follow the new layout.`);
  };

  const handleResetRackToDefault = () => {
    const match = defaultRacks().find(d => d.rackId === activeRack.rackId);
    if (match) {
      saveRack(match);
      showNotification('info', `Reset ${activeRack.rackId} to default layout.`);
    }
  };

  // ==========================================================================
  // TAB 6: SURPLUS TRIMS FOR REUSE ACTIONS
  // ==========================================================================
  const [reuseCategoryFilter, setReuseCategoryFilter] = useState('ALL');
  const [allocateModalItem, setAllocateModalItem] = useState<SurplusLine | null>(null);
  const [allocateTargetJob, setAllocateTargetJob] = useState('');
  const [allocateQty, setAllocateQty] = useState<number>(0);

  const filteredSurplusTrims = useMemo(() => {
    return surplusTrims.filter(s => {
      if (reuseCategoryFilter !== 'ALL' && s.item.category !== reuseCategoryFilter) return false;
      return true;
    });
  }, [surplusTrims, reuseCategoryFilter]);

  const handleConfirmAllocation = () => {
    if (!allocateModalItem) return;
    const target = findJob(checklists, allocateTargetJob);
    if (!target || target.id === allocateModalItem.jobId) {
      showNotification('danger', target ? 'Choose a different job from the origin job.' : `Job ${allocateTargetJob.trim() || '(blank)'} is not in the trims store.`);
      return;
    }
    if (!(allocateQty > 0) || allocateQty > allocateModalItem.availableQty) {
      showNotification('danger', `Quantity must be between 1 and ${fmtNum(allocateModalItem.availableQty)}.`);
      return;
    }
    setChecklists(moveSurplus(checklists, allocateModalItem, target.id, allocateQty, localDay()));
    showNotification('success', `${fmtNum(allocateQty)} ${allocateModalItem.item.unit} of ${allocateModalItem.item.itemName} moved to Job ${target.jobNo}.`);
    setAllocateModalItem(null);
    setAllocateTargetJob('');
    setAllocateQty(0);
  };

  const uniqueBuyers = useMemo(() => Array.from(new Set(checklists.map(c => c.buyer))), [checklists]);
  const uniqueMerchandisers = useMemo(() => Array.from(new Set(checklists.map(c => c.merchandiser))), [checklists]);
  const uniqueTnaSlots = useMemo(() => Array.from(new Set(checklists.map(c => c.tnaSlot))), [checklists]);

  return (
    <Shell
      title="Trims & Accessories Store"
      eyebrow="Centralized Trims Receiving, Inspection, Storage Layout, Location & Floor Delivery"
    >
      {/* Toast Notification Banner */}
      {notification && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '24px',
            zIndex: 9999,
            padding: '12px 20px',
            borderRadius: '8px',
            boxShadow: '0 10px 25px -5px rgba(0,0,0,0.25)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            fontWeight: 650,
            background: notification.type === 'success' ? '#065F46' : notification.type === 'danger' ? '#991B1B' : '#1E40AF',
            color: '#FFFFFF',
            border: '1px solid rgba(255,255,255,0.2)'
          }}
        >
          {notification.type === 'success' && <CheckCircle2 size={18} />}
          {notification.type === 'danger' && <AlertTriangle size={18} />}
          {notification.type === 'info' && <Info size={18} />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Main Sub-Navigation Bar (Numbered Buttons) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '6px',
          padding: '8px 12px',
          background: 'var(--card-bg, #ffffff)',
          borderBottom: '1px solid var(--border, #e2e8f0)',
          marginBottom: '16px',
          borderRadius: '8px'
        }}
      >
        <button
          type="button"
          onClick={() => handleTabChange('CHECKLIST')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'CHECKLIST' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'CHECKLIST' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'CHECKLIST' ? '#FFFFFF' : '#475569'
          }}
        >
          <CheckSquare size={16} color={activeTab === 'CHECKLIST' ? '#38BDF8' : '#64748B'} />
          <span>1. Checklist Requests</span>
          <span style={{ fontSize: '11px', background: activeTab === 'CHECKLIST' ? '#38BDF8' : '#E2E8F0', color: activeTab === 'CHECKLIST' ? '#0F274E' : '#475569', padding: '1px 6px', borderRadius: '10px', fontWeight: 700 }}>
            {checklists.filter(c => c.checklistStatus === 'PENDING_REVIEW').length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('RECEIVE')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'RECEIVE' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'RECEIVE' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'RECEIVE' ? '#FFFFFF' : '#475569'
          }}
        >
          <Package size={16} color={activeTab === 'RECEIVE' ? '#38BDF8' : '#64748B'} />
          <span>2. Order Receive</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('STOCK')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'STOCK' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'STOCK' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'STOCK' ? '#FFFFFF' : '#475569'
          }}
        >
          <Boxes size={16} color={activeTab === 'STOCK' ? '#38BDF8' : '#64748B'} />
          <span>3. Present Stock</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('DELIVERY')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'DELIVERY' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'DELIVERY' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'DELIVERY' ? '#FFFFFF' : '#475569'
          }}
        >
          <Truck size={16} color={activeTab === 'DELIVERY' ? '#38BDF8' : '#64748B'} />
          <span>4. Order Delivery</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('LOCATION')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'LOCATION' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'LOCATION' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'LOCATION' ? '#FFFFFF' : '#475569'
          }}
        >
          <MapPin size={16} color={activeTab === 'LOCATION' ? '#38BDF8' : '#64748B'} />
          <span>5. Location Tracking ({TOTAL_MASTER_RACKS} Racks)</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('REUSE')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            padding: '7px 14px',
            borderRadius: '6px',
            fontSize: '13px',
            fontWeight: 650,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
            border: activeTab === 'REUSE' ? '1px solid #0F274E' : '1px solid #E2E8F0',
            background: activeTab === 'REUSE' ? '#0F274E' : '#F8FAFC',
            color: activeTab === 'REUSE' ? '#FFFFFF' : '#475569'
          }}
        >
          <RotateCcw size={16} color={activeTab === 'REUSE' ? '#38BDF8' : '#64748B'} />
          <span>6. Stock for Reuse</span>
          <span style={{ fontSize: '11px', background: '#D97706', color: '#FFFFFF', padding: '1px 6px', borderRadius: '10px', fontWeight: 700 }}>
            {surplusTrims.length}
          </span>
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportSummary(null);
              setImportModalOpen(true);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: 650,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              border: '1px solid #065F46',
              background: '#065F46',
              color: '#FFFFFF'
            }}
          >
            <Upload size={16} color="#FFFFFF" />
            <span>Import Workbook / CSV</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('TV')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '7px',
              padding: '7px 14px',
              borderRadius: '6px',
              fontSize: '13px',
              fontWeight: 650,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              border: activeTab === 'TV' ? '1px solid #A4D92C' : '1px solid #0284C7',
              background: activeTab === 'TV' ? '#A4D92C' : '#0284C7',
              color: activeTab === 'TV' ? '#071F42' : '#FFFFFF'
            }}
          >
            <Tv size={16} color={activeTab === 'TV' ? '#071F42' : '#FFFFFF'} />
            <span>Store TV Display</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: CHECKLIST REQUESTS WITH INLINE ACCORDION UNFOLD               */}
      {/* ==================================================================== */}
      {activeTab === 'CHECKLIST' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Header Info Banner */}
          <div
            onDoubleClick={(ev) => openTrimsPendingDrill(ev, 'CHECKLIST_PENDING')}
            title="Double-click to drill down pending checklists by Buyer and Item"
            style={{
              background: 'linear-gradient(135deg, #0F274E 0%, #1E3A8A 100%)',
              color: '#FFFFFF',
              borderRadius: '8px',
              padding: '16px 20px',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px',
              cursor: 'pointer'
            }}
          >
            <div>
              <div style={{ fontSize: '12px', color: '#93C5FD', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Merchandising Handover Verification
              </div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '4px 0', color: '#FFFFFF' }}>
                Trims Checklist Requests & Physical Matching
              </h2>
              <p style={{ fontSize: '13px', color: '#CBD5E1', margin: 0 }}>
                Store personnel inspects requirements against physical samples. Requirement numbers are read-only.
                Click <strong>View Items</strong> to unfold trims specification, then click <strong>Accept</strong> or request <strong>Need Review</strong>.
              </p>
            </div>

            <div style={{ display: 'flex', gap: '8px' }}>
              {(['ALL', 'PENDING', 'ACCEPTED', 'REVIEW_REQUESTED'] as const).map(tabKey => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setChecklistFilter(tabKey)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: checklistFilter === tabKey ? '1px solid #38BDF8' : '1px solid rgba(255,255,255,0.2)',
                    background: checklistFilter === tabKey ? '#38BDF8' : 'rgba(255,255,255,0.1)',
                    color: checklistFilter === tabKey ? '#0F274E' : '#FFFFFF'
                  }}
                >
                  {tabKey === 'ALL' && 'All Checklists'}
                  {tabKey === 'PENDING' && 'Pending Review'}
                  {tabKey === 'ACCEPTED' && 'Accepted'}
                  {tabKey === 'REVIEW_REQUESTED' && 'Review Requested'}
                </button>
              ))}
            </div>
          </div>

          {/* Checklist Requests Master Table */}
          <div
            style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border, #E2E8F0)',
              borderRadius: '8px',
              overflowX: 'auto',
              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
            }}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: '#0F274E', color: '#FFFFFF', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 14px' }}>Job No</th>
                  <th style={{ padding: '10px 10px' }}>Buyer</th>
                  <th style={{ padding: '10px 10px' }}>Style No</th>
                  <th style={{ padding: '10px 10px' }}>Item Description</th>
                  <th style={{ padding: '10px 10px' }}>Order Qty</th>
                  <th style={{ padding: '10px 10px' }}>Merchandiser</th>
                  <th style={{ padding: '10px 10px' }}>T&A Slot</th>
                  <th style={{ padding: '10px 10px' }}>Items Count</th>
                  <th style={{ padding: '10px 10px' }}>Checklist Status</th>
                  <th style={{ padding: '10px 14px', textAlign: 'center' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredChecklistRequests.map((job) => {
                  const isUnfolded = !!unfoldedJobIds[job.id];

                  return (
                    <React.Fragment key={job.id}>
                      <tr
                        style={{
                          borderBottom: isUnfolded ? 'none' : '1px solid #F1F5F9',
                          background: isUnfolded ? '#F0F9FF' : 'transparent',
                          transition: 'background 0.15s ease'
                        }}
                      >
                        <td style={{ padding: '10px 14px', fontWeight: 800, color: '#0F274E' }}>
                          {job.jobNo}
                        </td>
                        <td style={{ padding: '10px 10px', fontWeight: 650, color: '#0284C7' }}>{job.buyer}</td>
                        <td style={{ padding: '10px 10px', color: '#334155' }}>{job.styleNo}</td>
                        <td style={{ padding: '10px 10px', color: '#475569', maxWidth: '240px' }}>{job.itemDescription}</td>
                        <td style={{ padding: '10px 10px', fontWeight: 700 }}>{job.orderQty.toLocaleString()} pcs</td>
                        <td style={{ padding: '10px 10px', color: '#475569' }}>{job.merchandiser}</td>
                        <td style={{ padding: '10px 10px', fontWeight: 600, color: '#0284C7' }}>{job.tnaSlot}</td>
                        <td style={{ padding: '10px 10px' }}>
                          <span style={{ background: '#F1F5F9', padding: '2px 8px', borderRadius: '10px', fontWeight: 700, fontSize: '11px' }}>
                            {job.items.length} Trims
                          </span>
                        </td>
                        <td style={{ padding: '10px 10px' }}>
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: '12px',
                              background:
                                job.checklistStatus === 'ACCEPTED' ? '#ECFDF5' :
                                job.checklistStatus === 'REVIEW_REQUESTED' ? '#FEF2F2' : '#FFFBEB',
                              color:
                                job.checklistStatus === 'ACCEPTED' ? '#047857' :
                                job.checklistStatus === 'REVIEW_REQUESTED' ? '#B91C1C' : '#B45309'
                            }}
                          >
                            {job.checklistStatus === 'ACCEPTED' ? '✓ Accepted' :
                             job.checklistStatus === 'REVIEW_REQUESTED' ? '⚠️ Review Needed' : '⏳ Pending Review'}
                          </span>
                        </td>
                        <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center' }}>
                            {/* UNFOLD TOGGLE BUTTON */}
                            <button
                              type="button"
                              onClick={() => toggleUnfoldJob(job.id)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 10px',
                                borderRadius: '4px',
                                background: isUnfolded ? '#0F274E' : '#F1F5F9',
                                color: isUnfolded ? '#FFFFFF' : '#0F274E',
                                border: '1px solid #CBD5E1',
                                fontSize: '11px',
                                fontWeight: 750,
                                cursor: 'pointer',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {isUnfolded ? (
                                <>
                                  <span>Hide Items</span>
                                  <ChevronUp size={13} />
                                </>
                              ) : (
                                <>
                                  <span>View Items</span>
                                  <ChevronDown size={13} />
                                </>
                              )}
                            </button>

                            {job.checklistStatus !== 'ACCEPTED' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewModalJob(job);
                                    setReviewNoteInput(job.storeReviewNote || '');
                                  }}
                                  style={{
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    background: '#FEF2F2',
                                    border: '1px solid #FECACA',
                                    color: '#DC2626',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                >
                                  Need Review
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleAcceptChecklist(job.id)}
                                  style={{
                                    padding: '4px 10px',
                                    borderRadius: '4px',
                                    background: '#059669',
                                    border: 'none',
                                    color: '#FFFFFF',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                  }}
                                >
                                  Accept
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {/* INLINE ACCORDION UNFOLD SECTION */}
                      {isUnfolded && (
                        <tr style={{ background: '#F8FAFC', borderBottom: '2px solid #BAE6FD' }}>
                          <td colSpan={10} style={{ padding: '16px 20px' }}>
                            <div
                              style={{
                                background: '#FFFFFF',
                                border: '1.5px solid #BAE6FD',
                                borderRadius: '8px',
                                padding: '16px',
                                boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)'
                              }}
                            >
                              {/* Unfold Header Strip */}
                              <div
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  borderBottom: '1px solid #E2E8F0',
                                  paddingBottom: '12px',
                                  marginBottom: '12px'
                                }}
                              >
                                <div>
<div style={{ fontSize: '16px', fontWeight: 800, color: '#0F274E', marginTop: '2px' }}>
                                    Job {job.jobNo} ({job.buyer} - {job.styleNo}) • {job.items.length} Items Listed
                                  </div>
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                  {job.checklistStatus === 'ACCEPTED' ? (
                                    <span style={{ fontSize: '12px', background: '#ECFDF5', color: '#047857', padding: '4px 12px', borderRadius: '12px', fontWeight: 750 }}>
                                      ✓ Checklist Accepted on {job.acceptedAt} by {job.acceptedBy}
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setReviewModalJob(job);
                                          setReviewNoteInput(job.storeReviewNote || '');
                                        }}
                                        style={{
                                          padding: '6px 14px',
                                          borderRadius: '6px',
                                          background: '#FEF2F2',
                                          border: '1px solid #DC2626',
                                          color: '#DC2626',
                                          fontSize: '12px',
                                          fontWeight: 700,
                                          cursor: 'pointer'
                                        }}
                                      >
                                        Need Review by Merchandiser
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => handleAcceptChecklist(job.id)}
                                        style={{
                                          padding: '6px 18px',
                                          borderRadius: '6px',
                                          background: '#059669',
                                          border: 'none',
                                          color: '#FFFFFF',
                                          fontSize: '12px',
                                          fontWeight: 750,
                                          cursor: 'pointer',
                                          boxShadow: '0 2px 4px rgba(5,150,105,0.3)'
                                        }}
                                      >
                                        Accept Checklist
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Unfolded Items Table */}
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
                                <thead>
                                  <tr style={{ background: '#F1F5F9', color: '#334155', fontSize: '11px', textTransform: 'uppercase', borderBottom: '1.5px solid #CBD5E1' }}>
                                    <th style={{ padding: '8px 10px' }}>Trims Item</th>
                                    <th style={{ padding: '8px 8px' }}>Category</th>
                                    <th style={{ padding: '8px 8px' }}>Unit</th>
                                    <th style={{ padding: '8px 8px' }}>Consumption</th>
                                    <th style={{ padding: '8px 8px' }}>Source</th>
                                    <th style={{ padding: '8px 8px' }}>Required Qty</th>
                                    <th style={{ padding: '8px 8px' }}>Extra %</th>
                                    <th style={{ padding: '8px 8px' }}>Total Order Qty</th>
                                    <th style={{ padding: '8px 8px' }}>Assigned Storage</th>
                                    <th style={{ padding: '8px 10px' }}>Supplier</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {job.items.map((it) => (
                                    <tr key={it.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                                      <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F274E' }}>{it.itemName}</td>
                                      <td style={{ padding: '8px 8px' }}>
                                        <span style={{ fontSize: '10.5px', background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px', fontWeight: 650 }}>
                                          {it.category}
                                        </span>
                                      </td>
                                      <td style={{ padding: '8px 8px', fontWeight: 650, color: '#0284C7' }}>{it.unit}</td>
                                      <td style={{ padding: '8px 8px' }}>
                                        <strong>{it.consumption}</strong> <span style={{ color: '#64748B', fontSize: '11px' }}>{it.consumptionUnit}</span>
                                      </td>
                                      <td style={{ padding: '8px 8px', fontSize: '11px', color: '#64748B' }}>
                                        {it.consumptionSource === 'SAMPLE_IE' ? 'IE Team' : it.consumptionSource === 'TECHNICAL' ? 'Technical' : 'Merchandiser'}
                                      </td>
                                      <td style={{ padding: '8px 8px', color: '#475569' }}>{it.requiredQty.toLocaleString()}</td>
                                      <td style={{ padding: '8px 8px', color: '#059669', fontWeight: 600 }}>+{it.wastagePct}%</td>
                                      <td style={{ padding: '8px 8px', fontWeight: 750, color: '#0F274E' }}>{it.totalOrderQty.toLocaleString()}</td>
                                      <td style={{ padding: '8px 8px' }}>
                                        <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '11px' }}>
                                          {itemLocation(it)}
                                        </span>
                                      </td>
                                      <td style={{ padding: '8px 10px', color: '#475569' }}>{it.supplierName}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Review Request Modal */}
          {reviewModalJob && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10000,
                padding: '16px'
              }}
            >
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '10px',
                  width: '100%',
                  maxWidth: '520px',
                  padding: '24px',
                  boxShadow: '0 20px 25px -5px rgba(0,0,0,0.3)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#DC2626', marginBottom: '8px' }}>
                  <ShieldAlert size={22} />
                  <h3 style={{ fontSize: '17px', fontWeight: 800, margin: 0 }}>
                    Request Merchandiser Review (Job {reviewModalJob.jobNo})
                  </h3>
                </div>
<div style={{ marginBottom: '16px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700, color: '#0F274E', display: 'block', marginBottom: '6px' }}>
                    Discrepancy / Sample Mismatch Remark:
                  </label>
                  <textarea
                    rows={4}
                    value={reviewNoteInput}
                    onChange={e => setReviewNoteInput(e.target.value)}
                    placeholder="e.g. Approved spec sheet calls for Antique Brass metal zipper, but supplier sample has Silver shiny teeth. Please re-check with buyer."
                    style={{
                      width: '100%',
                      padding: '10px',
                      borderRadius: '6px',
                      border: '1.5px solid #CBD5E1',
                      fontSize: '13px',
                      outline: 'none'
                    }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setReviewModalJob(null)}
                    style={{ padding: '8px 14px', borderRadius: '6px', background: '#F1F5F9', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSendReviewRequest}
                    style={{ padding: '8px 16px', borderRadius: '6px', background: '#DC2626', color: '#FFFFFF', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Save Review Request
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 2: ORDER RECEIVE                                                 */}
      {/* ==================================================================== */}
      {activeTab === 'RECEIVE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Job Search Bar with Recent Searches */}
          <div
            style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border, #E2E8F0)',
              borderRadius: '8px',
              padding: '16px 20px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
            }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '280px' }}>
                <Search size={20} color="#0284C7" />
                <input
                  type="text"
                  placeholder="Enter Job No to Receive (e.g. 47528, 48314)..."
                  value={receiveSearchJob}
                  onChange={e => setReceiveSearchJob(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1.5px solid #0284C7',
                    fontSize: '14px',
                    fontWeight: 700,
                    outline: 'none'
                  }}
                />
              </div>

              {/* Recent Searches */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <History size={13} />
                  <span>Recent:</span>
                </span>
                {recentSearches.map(jobNo => (
                  <div
                    key={jobNo}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: receiveSearchJob.replace(/#/g, '').trim() === jobNo ? '#0F274E' : '#F1F5F9',
                      color: receiveSearchJob.replace(/#/g, '').trim() === jobNo ? '#FFFFFF' : '#334155',
                      borderRadius: '4px',
                      padding: '2px 6px',
                      fontSize: '11.5px',
                      fontWeight: 700
                    }}
                  >
                    <span
                      onClick={() => setReceiveSearchJob(jobNo)}
                      style={{ cursor: 'pointer', marginRight: '4px' }}
                    >
                      {jobNo}
                    </span>
                    <X
                      size={11}
                      onClick={() => removeRecentSearch(jobNo)}
                      style={{ cursor: 'pointer', opacity: 0.7 }}
                    />
                  </div>
                ))}
              </div>

              {selectedReceiveJob && (
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={handleFillBalance}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '6px',
                      background: '#ECFDF5',
                      border: '1.5px solid #059669',
                      color: '#065F46',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <Package size={16} />
                    <span>Fill Balance Qty</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePassAllReceive}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '6px',
                      background: '#ECFDF5',
                      border: '1.5px solid #059669',
                      color: '#065F46',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                  >
                    <CheckCircle2 size={16} />
                    <span>Pass All Items</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveReceive}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 18px',
                      borderRadius: '6px',
                      background: '#059669',
                      color: '#FFFFFF',
                      border: 'none',
                      fontSize: '13px',
                      fontWeight: 750,
                      cursor: 'pointer',
                      boxShadow: '0 2px 4px rgba(5,150,105,0.3)'
                    }}
                  >
                    <Save size={16} />
                    <span>Save Receive</span>
                  </button>
                </div>
              )}
            </div>

            {/* Selected Job Metadata Strip */}
            {selectedReceiveJob ? (
              <div
                style={{
                  marginTop: '14px',
                  paddingTop: '12px',
                  borderTop: '1px solid #E2E8F0',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                  gap: '10px',
                  fontSize: '12px'
                }}
              >
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Job No:</span>
                  <strong style={{ color: '#0F274E', fontSize: '14px' }}>{selectedReceiveJob.jobNo}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Buyer:</span>
                  <strong style={{ color: '#0284C7' }}>{selectedReceiveJob.buyer}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Style No:</span>
                  <strong>{selectedReceiveJob.styleNo}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Merchandiser:</span>
                  <strong>{selectedReceiveJob.merchandiser}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Order Qty:</span>
                  <strong>{selectedReceiveJob.orderQty.toLocaleString()} pcs</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>T&A Slot:</span>
                  <strong style={{ color: '#059669' }}>{selectedReceiveJob.tnaSlot}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Shipment Date:</span>
                  <strong>{selectedReceiveJob.shipmentDate}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748B', display: 'block' }}>Present Status:</span>
                  <span style={{ fontWeight: 700, color: '#0284C7' }}>{computeJobStatus(selectedReceiveJob)}</span>
                </div>
              </div>
            ) : (
              <div style={{ marginTop: '14px', color: '#64748B', fontSize: '13px', fontStyle: 'italic' }}>
                Please enter a Job No above to populate trims order sheet.
              </div>
            )}
          </div>

          {/* Trims Receiving Table */}
          {selectedReceiveJob ? (
            <div
              style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border, #E2E8F0)',
                borderRadius: '8px',
                overflowX: 'auto',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#0F274E', color: '#FFFFFF', fontSize: '11px', textTransform: 'uppercase' }}>
                    <th style={{ padding: '10px 12px' }}>Trims / Accessories Item</th>
                    <th style={{ padding: '10px 8px' }}>Category</th>
                    <th style={{ padding: '10px 8px' }}>Unit</th>
                    <th style={{ padding: '10px 8px' }}>Consumption</th>
                    <th style={{ padding: '10px 8px' }}>Source</th>
                    <th style={{ padding: '10px 8px' }}>Required</th>
                    <th style={{ padding: '10px 8px' }}>Extra %</th>
                    <th style={{ padding: '10px 8px' }}>Total Order</th>
                    <th style={{ padding: '10px 8px' }}>Received</th>
                    <th style={{ padding: '10px 8px', background: '#0284C7' }}>Receive Qty (Now)</th>
                    <th style={{ padding: '10px 8px' }}>Balance Qty</th>
                    <th style={{ padding: '10px 8px' }}>Storage Rack</th>
                    <th style={{ padding: '10px 8px' }}>Storage Shelf</th>
                    <th style={{ padding: '10px 10px', textAlign: 'center' }}>Quality Status</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedReceiveJob.items.map(it => {
                    const formEntry = receiveFormState[it.id] || { receiveQty: 0, qualityStatus: it.qualityStatus, rackNo: it.rackNo, shelfNo: it.shelfNo };
                    const addedNow = Number(formEntry.receiveQty) || 0;
                    const calculatedBalance = Math.max(0, it.totalOrderQty - (it.receivedQty + addedNow));

                    return (
                      <tr key={it.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '9px 12px', fontWeight: 700, color: '#0F274E' }}>{it.itemName}</td>
                        <td style={{ padding: '9px 8px' }}>
                          <span style={{ fontSize: '10.5px', background: '#F1F5F9', color: '#475569', padding: '2px 6px', borderRadius: '4px', fontWeight: 700 }}>
                            {it.category}
                          </span>
                        </td>
                        <td style={{ padding: '9px 8px', fontWeight: 650, color: '#0284C7' }}>{it.unit}</td>
                        <td style={{ padding: '9px 8px' }}>
                          <strong>{it.consumption}</strong> <span style={{ color: '#64748B', fontSize: '11px' }}>{it.consumptionUnit}</span>
                        </td>
                        <td style={{ padding: '9px 8px', fontSize: '10.5px', color: '#64748B', fontWeight: 600 }}>
                          {it.consumptionSource === 'SAMPLE_IE' ? 'IE Team' : it.consumptionSource === 'TECHNICAL' ? 'Technical' : 'Merchandiser'}
                        </td>
                        <td style={{ padding: '9px 8px', color: '#475569' }}>{it.requiredQty.toLocaleString()}</td>
                        <td style={{ padding: '9px 8px', color: '#059669', fontWeight: 600 }}>+{it.wastagePct}%</td>
                        <td style={{ padding: '9px 8px', fontWeight: 700, color: '#0F274E' }}>{it.totalOrderQty.toLocaleString()}</td>

                        <td style={{ padding: '9px 8px', fontWeight: 700, color: '#059669' }}>{it.receivedQty.toLocaleString()}</td>

                        {/* Editable Receive Qty */}
                        <td style={{ padding: '9px 8px', background: '#F0F9FF' }}>
                          <input
                            type="number"
                            min="0"
                            value={formEntry.receiveQty}
                            onChange={e => {
                              const val = Math.max(0, Number(e.target.value));
                              setReceiveFormState(prev => ({
                                ...prev,
                                [it.id]: { ...prev[it.id], receiveQty: val }
                              }));
                            }}
                            style={{
                              width: '90px',
                              padding: '5px 8px',
                              borderRadius: '4px',
                              border: '1.5px solid #0284C7',
                              fontWeight: 750,
                              fontSize: '13px',
                              textAlign: 'right',
                              background: '#FFFFFF'
                            }}
                          />
                        </td>

                        {/* Balance Qty */}
                        <td style={{ padding: '9px 8px', fontWeight: 700, color: calculatedBalance === 0 ? '#059669' : '#D97706' }}>
                          {calculatedBalance.toLocaleString()}
                        </td>

                        {/* Rack Selector */}
                        <td style={{ padding: '9px 8px' }}>
                          <select
                            value={formEntry.rackNo}
                            onChange={e => {
                              const val = e.target.value;
                              setReceiveFormState(prev => ({
                                ...prev,
                                [it.id]: { ...prev[it.id], rackNo: val }
                              }));
                            }}
                            style={{ padding: '4px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px', fontWeight: 700 }}
                          >
                            <option value="">Not assigned</option>
                            {racks.map(r => (
                              <option key={r.rackId} value={r.rackId}>{r.rackId} ({r.dedicatedBuyer})</option>
                            ))}
                          </select>
                        </td>

                        {/* Shelf Selector */}
                        <td style={{ padding: '9px 8px' }}>
                          <select
                            value={formEntry.shelfNo}
                            onChange={e => {
                              const val = e.target.value;
                              setReceiveFormState(prev => ({
                                ...prev,
                                [it.id]: { ...prev[it.id], shelfNo: val }
                              }));
                            }}
                            style={{ padding: '4px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px', fontWeight: 700 }}
                          >
                            <option value="">Not assigned</option>
                            {(racks.find(r => r.rackId === formEntry.rackNo)?.shelves ?? []).map(s => {
                              const no = s.shelfNo.toString().padStart(2, '0');
                              return <option key={no} value={`S-${no}`}>Shelf {no} ({s.plannedItems.join(', ')})</option>;
                            })}
                          </select>
                        </td>

                        {/* Quality Status Dropdown */}
                        <td style={{ padding: '9px 10px', textAlign: 'center' }}>
                          <select
                            value={formEntry.qualityStatus}
                            onChange={e => {
                              const val = e.target.value as QualityStatus;
                              setReceiveFormState(prev => ({
                                ...prev,
                                [it.id]: { ...prev[it.id], qualityStatus: val }
                              }));
                            }}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '4px',
                              fontWeight: 750,
                              fontSize: '11.5px',
                              border: formEntry.qualityStatus === 'PASS' ? '1.5px solid #059669' : '1.5px solid #DC2626',
                              background: formEntry.qualityStatus === 'PASS' ? '#ECFDF5' : '#FEF2F2',
                              color: formEntry.qualityStatus === 'PASS' ? '#065F46' : '#991B1B'
                            }}
                          >
                            <option value="PASS">PASS</option>
                            <option value="FAIL">FAIL (Reject)</option>
                            <option value="PENDING">PENDING</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px dashed var(--border, #CBD5E1)',
                borderRadius: '8px',
                padding: '48px 20px',
                textAlign: 'center',
                color: '#64748B'
              }}
            >
              <Package size={48} color="#94A3B8" style={{ margin: '0 auto 12px' }} />
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#1E293B' }}>No Job Selected for Receiving</div>
</div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 3: PRESENT STOCK (DASHBOARD & MASTER TABLE)                      */}
      {/* ==================================================================== */}
      {activeTab === 'STOCK' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Top KPI Cards Grid - All 8 Cards are Fully Interactive Filters */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '10px'
            }}
          >
            {/* Card 1: Total Jobs Tracked */}
            <div
              onClick={() => setKpiCardFilter('ALL')}
              style={{
                background: kpiCardFilter === 'ALL' ? '#F0F9FF' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'ALL' ? '2px solid #0284C7' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to view all jobs"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Total Jobs Tracked</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#0F274E', margin: '2px 0' }}>{stockKpis.totalJobs} Jobs</div>
              <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 600 }}>Active production runway</div>
            </div>

            {/* Card 2: Garments Order Qty */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'HIGH_ORDER' ? 'ALL' : 'HIGH_ORDER')}
              style={{
                background: kpiCardFilter === 'HIGH_ORDER' ? '#F0F9FF' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'HIGH_ORDER' ? '2px solid #0284C7' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter high-volume orders (>4,000 pcs)"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Garments Order Qty</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#0F274E', margin: '2px 0' }}>{stockKpis.totalOrderQty.toLocaleString()} pcs</div>
              <div style={{ fontSize: '11.5px', color: '#64748B' }}>Confirmed orders</div>
            </div>

            {/* Card 3: Total Received Trims */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'RECEIVED' ? 'ALL' : 'RECEIVED')}
              style={{
                background: kpiCardFilter === 'RECEIVED' ? '#ECFDF5' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'RECEIVED' ? '2px solid #059669' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter jobs with received inventory"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Total Received Trims</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#059669', margin: '2px 0' }}>{stockKpis.totalReceivedItems.toLocaleString()}</div>
              <div style={{ fontSize: '11.5px', color: '#059669', fontWeight: 600 }}>In warehouse inventory</div>
            </div>

            {/* Card 4: Quality Pass Items */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'QUALITY_PASS' ? 'ALL' : 'QUALITY_PASS')}
              style={{
                background: kpiCardFilter === 'QUALITY_PASS' ? '#ECFDF5' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'QUALITY_PASS' ? '2px solid #047857' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter jobs with 100% quality passed trims"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Quality Pass Items</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#047857', margin: '2px 0' }}>{stockKpis.totalInspectionPass} Items</div>
              <div style={{ fontSize: '11.5px', color: '#047857' }}>Ready for floor issue</div>
            </div>

            {/* Card 5: Quality Fail (Clickable filter) */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'QUALITY_FAIL' ? 'ALL' : 'QUALITY_FAIL')}
              onDoubleClick={(ev) => openTrimsPendingDrill(ev, 'FAIL')}
              style={{
                background: kpiCardFilter === 'QUALITY_FAIL' ? '#FEF2F2' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'QUALITY_FAIL' ? '2px solid #DC2626' : '1px solid #FECACA',
                cursor: 'pointer',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
              }}
              title="Click to filter · Double-click to drill down by Buyer and Item"
            >
              <div style={{ fontSize: '11px', color: '#DC2626', fontWeight: 700, textTransform: 'uppercase' }}>Quality Fail (Click Filter)</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#DC2626', margin: '2px 0' }}>{stockKpis.totalInspectionFail} Items</div>
              <div style={{ fontSize: '11.5px', color: '#991B1B', fontWeight: 600 }}>Supplier reject follow-up</div>
            </div>

            {/* Card 6: Total Delivered to Sewing */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'DELIVERED' ? 'ALL' : 'DELIVERED')}
              style={{
                background: kpiCardFilter === 'DELIVERED' ? '#EFF6FF' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'DELIVERED' ? '2px solid #0284C7' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter jobs with floor deliveries"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Total Delivered</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#0284C7', margin: '2px 0' }}>{stockKpis.totalDeliveredUnits.toLocaleString()}</div>
              <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 600 }}>Dispatched to floor</div>
            </div>

            {/* Card 7: Partial Received */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'PARTIAL' ? 'ALL' : 'PARTIAL')}
              onDoubleClick={(ev) => openTrimsPendingDrill(ev, 'PARTIAL')}
              style={{
                background: kpiCardFilter === 'PARTIAL' ? '#FFFBEB' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'PARTIAL' ? '2px solid #D97706' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter · Double-click to drill down by Buyer and Item"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Partial Received</div>
              <div style={{ fontSize: '22px', fontWeight: 900, color: '#D97706', margin: '2px 0' }}>{stockKpis.partialReceivedJobsCount} Jobs</div>
              <div style={{ fontSize: '11.5px', color: '#D97706', fontWeight: 600 }}>Supplier delivery pending</div>
            </div>

            {/* Card 8: Order Confirmed vs Checklist Received */}
            <div
              onClick={() => setKpiCardFilter(prev => prev === 'CHECKLIST_PENDING' ? 'ALL' : 'CHECKLIST_PENDING')}
              onDoubleClick={(ev) => openTrimsPendingDrill(ev, 'CHECKLIST_PENDING')}
              style={{
                background: kpiCardFilter === 'CHECKLIST_PENDING' ? '#F0FDF4' : '#FFFFFF',
                padding: '12px 14px',
                borderRadius: '8px',
                border: kpiCardFilter === 'CHECKLIST_PENDING' ? '2px solid #16A34A' : '1px solid #E2E8F0',
                boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
                cursor: 'pointer'
              }}
              title="Click to filter · Double-click to drill down pending checklists by Buyer and Item"
            >
              <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>Confirmed vs Checklist</div>
              <div style={{ fontSize: '18px', fontWeight: 900, color: '#0F274E', margin: '3px 0' }}>
                {stockKpis.totalJobs} / {stockKpis.acceptedChecklistsCount} Accepted
              </div>
              <div style={{ fontSize: '11.5px', color: '#059669', fontWeight: 600 }}>
                {Math.round((stockKpis.acceptedChecklistsCount / stockKpis.totalJobs) * 100)}% coverage
              </div>
            </div>
          </div>

          {/* Compact Filter Toolbar with Active Filter Indicator */}
          <div
            style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border, #E2E8F0)',
              borderRadius: '8px',
              padding: '12px 16px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '10px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#0F274E' }}>
              <Filter size={15} color="#0284C7" />
              <span>Filters:</span>
            </div>

            {/* Active KPI Card Filter Badge */}
            {kpiCardFilter !== 'ALL' && (
              <span
                style={{
                  background: '#0F274E',
                  color: '#FFFFFF',
                  padding: '3px 8px',
                  borderRadius: '12px',
                  fontSize: '11px',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px'
                }}
              >
                <span>KPI: {kpiCardFilter}</span>
                <X size={12} style={{ cursor: 'pointer' }} onClick={() => setKpiCardFilter('ALL')} />
              </span>
            )}

            {/* Search Job */}
            <input
              type="text"
              placeholder="Search Job, Style, Buyer..."
              value={stockSearchQuery}
              onChange={e => setStockSearchQuery(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', width: '180px' }}
            />

            {/* Buyer Filter */}
            <select
              value={stockBuyerFilter}
              onChange={e => setStockBuyerFilter(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">Buyer: All Buyers</option>
              {uniqueBuyers.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>

            {/* Merchandiser Filter */}
            <select
              value={stockMerchFilter}
              onChange={e => setStockMerchFilter(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">Merchandiser: All</option>
              {uniqueMerchandisers.map(m => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>

            {/* T&A Slot */}
            <select
              value={stockTnaSlotFilter}
              onChange={e => setStockTnaSlotFilter(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">T&A Slot: All Slots</option>
              {uniqueTnaSlots.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>

            {/* Sewing Line */}
            <select
              value={stockSewingFilter}
              onChange={e => setStockSewingFilter(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600 }}
            >
              <option value="ALL">Sewing Plan: All Lines</option>
              <option value="Line 04">Line 04</option>
              <option value="Line 08">Line 08</option>
              <option value="Line 11">Line 11</option>
              <option value="Line 14">Line 14</option>
              <option value="Line 16B">Line 16B</option>
            </select>

            {/* Status Filter */}
            <select
              value={stockStatusFilter}
              onChange={e => setStockStatusFilter(e.target.value)}
              style={{ padding: '5px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 650, color: '#0F274E' }}
            >
              <option value="ALL">Status: All Statuses</option>
              <option value="Order Confirmed">Order Confirmed</option>
              <option value="Checklist Due">Checklist Due</option>
              <option value="Ordering Due">Ordering Due</option>
              <option value="Fully Received Due">Fully Received Due</option>
              <option value="Partial Received Due">Partial Received Due</option>
              <option value="Receive OK">Receive OK</option>
              <option value="Delivery Running">Delivery Running</option>
              <option value="Delivery Done">Delivery Done</option>
              <option value="Inspection Fail">Inspection Fail</option>
            </select>

            {/* Reset Filters */}
            {(stockBuyerFilter !== 'ALL' || stockMerchFilter !== 'ALL' || stockStatusFilter !== 'ALL' || stockSearchQuery || kpiCardFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setStockBuyerFilter('ALL');
                  setStockMerchFilter('ALL');
                  setStockTnaSlotFilter('ALL');
                  setStockSewingFilter('ALL');
                  setStockStatusFilter('ALL');
                  setStockSearchQuery('');
                  setKpiCardFilter('ALL');
                }}
                style={{ padding: '5px 10px', borderRadius: '4px', background: '#F1F5F9', border: '1px solid #CBD5E1', fontSize: '11.5px', cursor: 'pointer' }}
              >
                Reset
              </button>
            )}
          </div>

          <DrillPopup
            target={drillTarget}
            onClose={() => setDrillTarget(null)}
            onApplyFilter={(f) => {
              if (f.key === 'buyer') setStockBuyerFilter(f.value);
              else setStockSearchQuery(f.value);
              setActiveTab('STOCK');
            }}
            onShowJobsInTable={(jobs) => {
              if (jobs.length > 0) setStockSearchQuery(jobs[0].jobNo);
              setActiveTab('STOCK');
            }}
          />

          {/* Master Stock Table with DataGrid + RecordPanel */}
          <DataGrid<TrimsChecklistRecord>
            storageKey="trims-master-stock"
            exportName="trims-master-stock"
            rows={filteredStockJobs}
            frozenColumns={2}
            rowKey={(j) => j.id}
            selectedRowKey={recordJob?.id ?? null}
            onRowClick={(j) => setRecordJob(j)}
            columns={[
              { key: 'buyer', header: 'Buyer', width: 110, value: (j) => j.buyer, render: (j) => <strong style={{ color: 'var(--nos-brand-text)' }}>{j.buyer}</strong> },
              {
              key: 'jobNo',
              header: 'Job No',
              width: 105,
              value: (j) => j.jobNo,
              render: (j) => (
                <Link
                  href={`/jobs/${encodeURIComponent(j.jobNo)}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: '#0284C7', fontWeight: 700, textDecoration: 'none' }}
                  className="hover:underline"
                >
                  {j.jobNo}
                </Link>
              ),
            },
              { key: 'styleNo', header: 'Style No', width: 130, value: (j) => j.styleNo },
              { key: 'orderQty', header: 'Order Qty (pcs)', align: 'right', width: 130, numeric: true, total: true, unit: 'pcs', value: (j) => j.orderQty, render: (j) => <strong>{fmtNum(j.orderQty)}</strong> },
              {
                key: 'presentStatus',
                header: 'Present Status',
                width: 155,
                value: (j) => computeJobStatus(j),
                render: (j) => {
                  const st = computeJobStatus(j);
                  return (
                    <Badge tone={st === 'Receive OK' || st === 'Delivery Done' ? 'done' : st === 'Inspection Fail' ? 'balance' : st === 'Partial Received Due' ? 'mid' : 'info'}>
                      {st}
                    </Badge>
                  );
                }
              },
              {
                key: 'itemsDue',
                header: 'Items Due',
                width: 220,
                numeric: true,
                total: true,
                value: (j) => j.items.filter((it) => it.receivedQty < it.totalOrderQty).length,
                render: (j) => {
                  const due = j.items.filter((it) => it.receivedQty < it.totalOrderQty);
                  if (due.length === 0) return <Badge tone="done">All In</Badge>;
                  return (
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--nos-warn)' }}>
                      <strong>{due.length} due:</strong> {due.map((it) => `${it.itemName} (${fmtNum(it.balanceQty)})`).join(', ')}
                    </span>
                  );
                }
              },
              {
                key: 'qualityAudit',
                header: 'Quality Audit',
                width: 145,
                value: (j) => j.items.filter((it) => it.qualityStatus === 'FAIL').length,
                render: (j) => {
                  const fail = j.items.filter((it) => it.qualityStatus === 'FAIL').length;
                  const pass = j.items.filter((it) => it.qualityStatus === 'PASS').length;
                  if (fail > 0) return <Badge tone="balance">{fail} Failed</Badge>;
                  const received = j.items.filter((it) => it.receivedQty > 0).length;
                  if (received === 0) return <Badge tone="info">Not received</Badge>;
                  return <Badge tone={pass >= received ? 'done' : 'mid'}>{pass}/{received} Passed</Badge>;
                }
              },
              { key: 'merchandiser', header: 'Merchandiser', width: 130, value: (j) => j.merchandiser },
              { key: 'tnaSlot', header: 'T&A Slot', width: 140, value: (j) => j.tnaSlot },
              {
                key: 'racks',
                header: 'Racks Stored',
                width: 130,
                value: (j) => Array.from(new Set(j.items.map((it) => it.rackNo))).filter(Boolean).join(', '),
                render: (j) => {
                  const ur = Array.from(new Set(j.items.map((it) => it.rackNo))).filter(Boolean);
                  return (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {ur.map((r) => (
                        <Badge key={r} tone="info">{r}</Badge>
                      ))}
                    </div>
                  );
                }
              },
              {
                key: 'action',
                header: 'Inspect',
                width: 120,
                filterable: false,
                render: (j) => (
                  <button
                    type="button"
                    className="nos-btn"
                    style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetailModalJob(j);
                    }}
                  >
                    Items &amp; QC
                  </button>
                )
              }
            ] satisfies GridColumn<TrimsChecklistRecord>[]}
          />

          {/* Detailed Job Checklist & Quality Inspection Modal (Only opened on explicit button click) */}
          {detailModalJob && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10000,
                padding: detailModalFullscreen ? '0' : '20px'
              }}
            >
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: detailModalFullscreen ? '0' : '10px',
                  width: detailModalFullscreen ? '100vw' : '95%',
                  maxWidth: detailModalFullscreen ? '100vw' : '1100px',
                  height: detailModalFullscreen ? '100vh' : 'auto',
                  maxHeight: detailModalFullscreen ? '100vh' : '90vh',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden',
                  boxShadow: '0 25px 50px -12px rgba(0,0,0,0.4)'
                }}
              >
                {/* Modal Header */}
                <div
                  style={{
                    padding: '16px 20px',
                    background: '#0F274E',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <Boxes size={22} color="#38BDF8" />
                    <div>
                      <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>
                        Job {detailModalJob.jobNo} — Complete Trims Specification & Quality Audit
                      </h3>
                      <div style={{ fontSize: '12px', color: '#93C5FD', marginTop: '2px' }}>
                        {detailModalJob.buyer} • Style {detailModalJob.styleNo} • Order {detailModalJob.orderQty.toLocaleString()} pcs • Merchandiser: {detailModalJob.merchandiser}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => setModalQualityMode(prev => !prev)}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '6px',
                        background: modalQualityMode ? '#A4D92C' : 'rgba(255,255,255,0.15)',
                        color: modalQualityMode ? '#071F42' : '#FFFFFF',
                        border: 'none',
                        fontSize: '12px',
                        fontWeight: 750,
                        cursor: 'pointer'
                      }}
                    >
                      {modalQualityMode ? 'Exit Quality Mode' : 'Quality Inspection Mode'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDetailModalFullscreen(prev => !prev)}
                      style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: '4px' }}
                      title={detailModalFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                    >
                      {detailModalFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
                    </button>

                    <button
                      type="button"
                      onClick={() => setDetailModalJob(null)}
                      style={{ background: 'transparent', border: 'none', color: '#FFFFFF', cursor: 'pointer', padding: '4px', fontSize: '18px', fontWeight: 700 }}
                    >
                      ✕
                    </button>
                  </div>
                </div>

                {/* Modal Quality Inspection Actions Bar */}
                {modalQualityMode && (
                  <div
                    style={{
                      background: '#FFFBEB',
                      borderBottom: '1px solid #FDE68A',
                      padding: '10px 20px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
<div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        onClick={() => {
                          const allPassed: typeof modalQualityDraft = {};
                          detailModalJob.items.forEach(it => {
                            allPassed[it.id] = it.receivedQty > 0
                              ? { status: 'PASS', remarks: '' }
                              : { status: it.qualityStatus, remarks: it.failRemarks || '' };
                          });
                          setModalQualityDraft(allPassed);
                        }}
                        style={{ padding: '5px 12px', borderRadius: '4px', background: '#ECFDF5', border: '1px solid #059669', color: '#065F46', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        ✓ Mark All Pass
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveModalQuality}
                        style={{ padding: '5px 16px', borderRadius: '4px', background: '#059669', color: '#FFFFFF', border: 'none', fontSize: '12px', fontWeight: 750, cursor: 'pointer' }}
                      >
                        Save Quality Status
                      </button>
                    </div>
                  </div>
                )}

                {/* Modal Body / Items Table */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#F8FAFC', color: '#475569', fontSize: '11px', textTransform: 'uppercase', borderBottom: '2px solid #E2E8F0' }}>
                        <th style={{ padding: '8px 10px' }}>Item Name</th>
                        <th style={{ padding: '8px 8px' }}>Category</th>
                        <th style={{ padding: '8px 8px' }}>Unit</th>
                        <th style={{ padding: '8px 8px' }}>Consumption</th>
                        <th style={{ padding: '8px 8px' }}>Source</th>
                        <th style={{ padding: '8px 8px' }}>Order Qty</th>
                        <th style={{ padding: '8px 8px' }}>Received</th>
                        <th style={{ padding: '8px 8px' }}>Balance</th>
                        <th style={{ padding: '8px 8px' }}>Location</th>
                        <th style={{ padding: '8px 10px', textAlign: 'center' }}>Quality Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailModalJob.items.map(it => {
                        const draft = modalQualityDraft[it.id] || { status: it.qualityStatus, remarks: it.failRemarks || '' };

                        return (
                          <tr key={it.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F274E' }}>{it.itemName}</td>
                            <td style={{ padding: '8px 8px' }}>
                              <span style={{ fontSize: '10.5px', background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px', fontWeight: 650 }}>
                                {it.category}
                              </span>
                            </td>
                            <td style={{ padding: '8px 8px', fontWeight: 650, color: '#0284C7' }}>{it.unit}</td>
                            <td style={{ padding: '8px 8px' }}>
                              {it.consumption} {it.consumptionUnit}
                            </td>
                            <td style={{ padding: '8px 8px', fontSize: '11px', color: '#64748B' }}>{it.consumptionSource}</td>
                            <td style={{ padding: '8px 8px', fontWeight: 700 }}>{it.totalOrderQty.toLocaleString()}</td>
                            <td style={{ padding: '8px 8px', color: '#059669', fontWeight: 700 }}>{it.receivedQty.toLocaleString()}</td>
                            <td style={{ padding: '8px 8px', color: it.balanceQty > 0 ? '#D97706' : '#64748B', fontWeight: 700 }}>
                              {it.balanceQty.toLocaleString()}
                            </td>
                            <td style={{ padding: '8px 8px' }}>
                              <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '11px' }}>
                                {itemLocation(it)}
                              </span>
                            </td>
                            <td style={{ padding: '8px 10px', textAlign: 'center' }}>
                              {modalQualityMode ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                  <select
                                    value={draft.status}
                                    onChange={e => {
                                      const val = e.target.value as QualityStatus;
                                      setModalQualityDraft(prev => ({
                                        ...prev,
                                        [it.id]: { ...prev[it.id], status: val }
                                      }));
                                    }}
                                    style={{
                                      padding: '4px 6px',
                                      borderRadius: '4px',
                                      fontSize: '11.5px',
                                      fontWeight: 750,
                                      border: draft.status === 'PASS' ? '1.5px solid #059669' : '1.5px solid #DC2626',
                                      background: draft.status === 'PASS' ? '#ECFDF5' : '#FEF2F2',
                                      color: draft.status === 'PASS' ? '#065F46' : '#991B1B'
                                    }}
                                  >
                                    <option value="PASS">PASS</option>
                                    <option value="FAIL">FAIL (Reject)</option>
                                    <option value="PENDING">PENDING</option>
                                  </select>
                                  {draft.status === 'FAIL' && (
                                    <input
                                      type="text"
                                      placeholder="Reason for failure..."
                                      value={draft.remarks}
                                      onChange={e => {
                                        const r = e.target.value;
                                        setModalQualityDraft(prev => ({
                                          ...prev,
                                          [it.id]: { ...prev[it.id], remarks: r }
                                        }));
                                      }}
                                      style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #DC2626', fontSize: '11px' }}
                                    />
                                  )}
                                </div>
                              ) : (
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 750,
                                    padding: '2px 8px',
                                    borderRadius: '10px',
                                    background: it.qualityStatus === 'PASS' ? '#ECFDF5' : it.qualityStatus === 'FAIL' ? '#FEF2F2' : '#FFFBEB',
                                    color: it.qualityStatus === 'PASS' ? '#059669' : it.qualityStatus === 'FAIL' ? '#DC2626' : '#B45309'
                                  }}
                                >
                                  {it.qualityStatus === 'PASS' ? '✓ Passed' : it.qualityStatus === 'FAIL' ? '⚠️ Failed' : '⏳ Pending'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Modal Footer */}
                <div style={{ padding: '12px 20px', background: '#F8FAFC', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setDetailModalJob(null)}
                    style={{ padding: '6px 14px', borderRadius: '6px', background: '#0F274E', color: '#FFFFFF', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 4: ORDER DELIVERY                                                */}
      {/* ==================================================================== */}
      {activeTab === 'DELIVERY' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Header & Job Search */}
          <div
            style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border, #E2E8F0)',
              borderRadius: '8px',
              padding: '16px 20px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flex: 1, minWidth: '280px' }}>
              <Truck size={22} color="#0284C7" />
              <input
                type="text"
                placeholder="Search Job No for Floor Issue (e.g. 47528)..."
                value={deliverySearchJob}
                onChange={e => setDeliverySearchJob(e.target.value)}
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1.5px solid #0284C7',
                  fontSize: '14px',
                  fontWeight: 700,
                  outline: 'none'
                }}
              />
            </div>

            {/* Recent Searches */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '12px', color: '#64748B', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <History size={13} />
                <span>Recent:</span>
              </span>
              {recentSearches.map(jobNo => (
                <div
                  key={jobNo}
                  onClick={() => setDeliverySearchJob(jobNo)}
                  style={{
                    background: deliverySearchJob.replace(/#/g, '').trim() === jobNo ? '#0F274E' : '#F1F5F9',
                    color: deliverySearchJob.replace(/#/g, '').trim() === jobNo ? '#FFFFFF' : '#334155',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  {jobNo}
                </div>
              ))}
            </div>

            {selectedDeliveryJob && (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handleDeliverAllClick}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '6px',
                    background: '#ECFDF5',
                    border: '1.5px solid #059669',
                    color: '#065F46',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  <Sparkles size={15} />
                  <span>Select All Stock</span>
                </button>

                <button
                  type="button"
                  onClick={handleConfirmDelivery}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 18px',
                    borderRadius: '6px',
                    background: '#0F274E',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '13px',
                    fontWeight: 750,
                    cursor: 'pointer'
                  }}
                >
                  <Truck size={15} />
                  <span>Issue Floor Gate Pass</span>
                </button>
              </div>
            )}
          </div>

          {/* Gate Pass Success Alert */}
          {deliveryGatePassIssued && (
            <div
              style={{
                background: '#ECFDF5',
                border: '1.5px solid #059669',
                borderRadius: '8px',
                padding: '14px 18px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                color: '#065F46'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <CheckCircle2 size={24} color="#059669" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 800 }}>Gate Pass Generated: {deliveryGatePassIssued.no}</div>
                  <div style={{ fontSize: '12.5px' }}>{deliveryGatePassIssued.lines.length} item(s) issued to {deliveryGatePassIssued.sewingLine || 'the sewing floor'}. Stock updated.</div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setPrintPass(deliveryGatePassIssued)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  background: '#047857',
                  color: '#FFFFFF',
                  border: 'none',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                <Printer size={14} />
                <span>Print Gate Pass</span>
              </button>
            </div>
          )}

          {/* Delivery Table */}
          {selectedDeliveryJob && (
            <div
              style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border, #E2E8F0)',
                borderRadius: '8px',
                overflowX: 'auto',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
              }}
            >
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#0F274E', color: '#FFFFFF', fontSize: '11px', textTransform: 'uppercase' }}>
                    <th style={{ padding: '9px 12px', width: '40px' }}>
                      <input
                        type="checkbox"
                        checked={selectedDeliveryJob.items.some(it => issuableQty(it) > 0) && selectedDeliveryJob.items.every(it => deliveryCheckedMap[it.id] || issuableQty(it) <= 0)}
                        onChange={e => {
                          const val = e.target.checked;
                          const next: Record<string, boolean> = {};
                          selectedDeliveryJob.items.forEach(it => { next[it.id] = val && issuableQty(it) > 0; });
                          setDeliveryCheckedMap(next);
                        }}
                      />
                    </th>
                    <th style={{ padding: '9px 10px' }}>Trims / Accessories Item</th>
                    <th style={{ padding: '9px 8px' }}>Unit</th>
                    <th style={{ padding: '9px 8px' }}>Consumption</th>
                    <th style={{ padding: '9px 8px' }}>Required Qty</th>
                    <th style={{ padding: '9px 8px' }}>In-Stock Recv</th>
                    <th style={{ padding: '9px 8px' }}>Already Delivered</th>
                    <th style={{ padding: '9px 8px' }}>In-Store Balance</th>
                    <th style={{ padding: '9px 8px', background: '#0284C7' }}>Now Delivering Qty</th>
                    <th style={{ padding: '9px 8px' }}>Storage Location</th>
                    <th style={{ padding: '9px 10px' }}>Quality</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedDeliveryJob.items.map(it => {
                    const isChecked = !!deliveryCheckedMap[it.id];
                    const inStoreBalance = inStockQty(it);
                    const canIssue = issuableQty(it) > 0;
                    const currentDeliverInput = deliveryQtyMap[it.id] ?? 0;

                    return (
                      <tr key={it.id} style={{ borderBottom: '1px solid #F1F5F9', background: isChecked ? '#F0F9FF' : 'transparent' }}>
                        <td style={{ padding: '8px 12px' }}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={!canIssue}
                            title={it.qualityStatus === 'FAIL' ? 'Failed inspection' : undefined}
                            onChange={e => {
                              const val = e.target.checked;
                              setDeliveryCheckedMap(prev => ({ ...prev, [it.id]: val }));
                            }}
                          />
                        </td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0F274E' }}>{it.itemName}</td>
                        <td style={{ padding: '8px 8px', fontWeight: 650, color: '#0284C7' }}>{it.unit}</td>
                        <td style={{ padding: '8px 8px' }}>
                          <strong>{it.consumption}</strong> <span style={{ color: '#64748B' }}>{it.consumptionUnit}</span>
                        </td>
                        <td style={{ padding: '8px 8px', color: '#64748B' }}>{it.totalOrderQty.toLocaleString()}</td>
                        <td style={{ padding: '8px 8px', fontWeight: 600, color: '#059669' }}>{it.receivedQty.toLocaleString()}</td>
                        <td style={{ padding: '8px 8px', color: '#0284C7', fontWeight: 600 }}>{it.deliveredQty.toLocaleString()}</td>
                        <td style={{ padding: '8px 8px', fontWeight: 700, color: inStoreBalance === 0 ? '#94A3B8' : '#D97706' }}>
                          {inStoreBalance.toLocaleString()} {it.unit}
                        </td>

                        {/* Deliver Qty Input */}
                        <td style={{ padding: '8px 8px', background: '#F0F9FF' }}>
                          <input
                            type="number"
                            min="0"
                            max={issuableQty(it)}
                            value={currentDeliverInput}
                            disabled={!isChecked}
                            onChange={e => {
                              const val = Math.min(issuableQty(it), Math.max(0, Number(e.target.value)));
                              setDeliveryQtyMap(prev => ({ ...prev, [it.id]: val }));
                            }}
                            style={{
                              width: '100px',
                              padding: '5px 8px',
                              borderRadius: '4px',
                              border: isChecked ? '1.5px solid #0284C7' : '1px solid #CBD5E1',
                              fontWeight: 700,
                              fontSize: '13px',
                              textAlign: 'right',
                              background: isChecked ? '#FFFFFF' : '#F1F5F9'
                            }}
                          />
                        </td>

                        <td style={{ padding: '8px 8px' }}>
                          <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '11px' }}>
                            {itemLocation(it)}
                          </span>
                        </td>

                        <td style={{ padding: '8px 10px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 750, color: it.qualityStatus === 'PASS' ? '#059669' : it.qualityStatus === 'FAIL' ? '#DC2626' : '#B45309' }}>
                            {it.qualityStatus}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!selectedDeliveryJob && deliverySearchJob.trim() && (
            <div style={{ padding: '24px', textAlign: 'center', color: '#64748B' }}>No job found for {deliverySearchJob}.</div>
          )}

          {gatePasses.length > 0 && (
            <DataGrid<GatePass>
              storageKey="trims-gate-passes"
              exportName="trims-gate-passes"
              rows={gatePasses}
              frozenColumns={1}
              rowKey={(g) => g.no}
              columns={[
                { key: 'no', header: 'Gate Pass', width: 240, value: (g) => g.no, render: (g) => <strong>{g.no}</strong> },
                { key: 'issuedAt', header: 'Date', width: 90, value: (g) => fmtDate(g.issuedAt) },
                { key: 'jobNo', header: 'Job No', width: 100, value: (g) => g.jobNo },
                { key: 'buyer', header: 'Buyer', width: 120, value: (g) => g.buyer },
                { key: 'sewingLine', header: 'Sewing Line', width: 120, value: (g) => g.sewingLine },
                { key: 'items', header: 'Items', width: 380, value: (g) => g.lines.map((l) => `${l.itemName} (${fmtNum(l.qty)} ${l.unit})`).join(', ') },
                {
                  key: 'print',
                  header: 'Print',
                  width: 90,
                  filterable: false,
                  render: (g) => (
                    <button type="button" className="nos-btn" style={{ height: 26, padding: '0 8px', fontSize: 11 }} onClick={(e) => { e.stopPropagation(); setPrintPass(g); }}>
                      Print
                    </button>
                  )
                }
              ] satisfies GridColumn<GatePass>[]}
            />
          )}
        </div>
      )}

      {printPass && (
        <div className="trims-gate-pass-print">
          <h2>Northern Fashions Ltd</h2>
          <h3>Trims &amp; Accessories Gate Pass: {printPass.no}</h3>
          <p>
            Date: {fmtDate(printPass.issuedAt)} · Job: {printPass.jobNo} · Buyer: {printPass.buyer} · Style: {printPass.styleNo} · To: {printPass.sewingLine || 'Sewing floor'}
          </p>
          <table data-no-export="true">
            <thead><tr><th>SL</th><th>Item</th><th>From</th><th>Qty</th><th>Unit</th></tr></thead>
            <tbody>
              {printPass.lines.map((l, i) => (
                <tr key={i}><td>{i + 1}</td><td>{l.itemName}</td><td>{l.location}</td><td>{fmtNum(l.qty)}</td><td>{l.unit}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="signatures"><span>Store Keeper</span><span>Store Manager</span><span>Received By</span></div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 5: LOCATION TRACKING (3 SUB-TABS: 1. LAYOUT, 2. SEARCH, 3. CUSTOMIZE) */}
      {/* ==================================================================== */}
      {activeTab === 'LOCATION' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Sub-Tabs: 1. Present Store Layout, 2. Job Location Search, 3. Customize Rack Layout */}
          <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setLocationSubTab('LAYOUT')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                border: locationSubTab === 'LAYOUT' ? '1px solid #0F274E' : '1px solid #CBD5E1',
                background: locationSubTab === 'LAYOUT' ? '#0F274E' : '#FFFFFF',
                color: locationSubTab === 'LAYOUT' ? '#FFFFFF' : '#334155'
              }}
            >
              <Warehouse size={16} />
              <span>1. Present Store Layout ({TOTAL_MASTER_RACKS} Racks × 18 Shelves)</span>
            </button>

            <button
              type="button"
              onClick={() => setLocationSubTab('JOB_SEARCH')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                border: locationSubTab === 'JOB_SEARCH' ? '1px solid #0F274E' : '1px solid #CBD5E1',
                background: locationSubTab === 'JOB_SEARCH' ? '#0F274E' : '#FFFFFF',
                color: locationSubTab === 'JOB_SEARCH' ? '#FFFFFF' : '#334155'
              }}
            >
              <Search size={16} />
              <span>2. Job-wise Location Search</span>
            </button>

            {/* 3RD SUB-TAB: CUSTOMIZE RACK LAYOUT */}
            <button
              type="button"
              onClick={() => setLocationSubTab('CUSTOMIZE')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 14px',
                borderRadius: '6px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: 'pointer',
                border: locationSubTab === 'CUSTOMIZE' ? '1px solid #0F274E' : '1px solid #CBD5E1',
                background: locationSubTab === 'CUSTOMIZE' ? '#0F274E' : '#FFFFFF',
                color: locationSubTab === 'CUSTOMIZE' ? '#FFFFFF' : '#334155'
              }}
            >
              <Sliders size={16} />
              <span>3. Customize Rack Layout</span>
            </button>
          </div>

          {/* Sub-view 1: Present Layout */}
          {locationSubTab === 'LAYOUT' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 340px', gap: '16px' }}>
              {/* 40 Racks Visual Grid */}
              <div
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border, #E2E8F0)',
                  borderRadius: '8px',
                  padding: '16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <div>
                    <h3 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: '#0F274E' }}>
                      Warehouse Floor Plan ({TOTAL_MASTER_RACKS} Master Racks · {TOTAL_MASTER_SHELVES} Shelves)
                    </h3>
                    <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                      Side A: RACK-01A to RACK-19A (19) · Side B: RACK-01B to RACK-20B (20)
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(['ALL', 'A', 'B'] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setRackSideFilter(side)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '5px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          border: rackSideFilter === side ? '1px solid #0F274E' : '1px solid #CBD5E1',
                          background: rackSideFilter === side ? '#0F274E' : '#FFFFFF',
                          color: rackSideFilter === side ? '#FFFFFF' : '#334155',
                        }}
                      >
                        {side === 'ALL' ? `All (${racks.length})` : `Side ${side} (${racks.filter((rk) => rk.side === side).length})`}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', fontSize: '11px', fontWeight: 650, flexWrap: 'wrap', marginBottom: '12px' }}>
                  {[
                    { label: 'MAURICES', color: '#0EA5E9' },
                    { label: 'New Look', color: '#F43F5E' },
                    { label: 'BS-ONLY', color: '#3B82F6' },
                    { label: 'Mas / M&S', color: '#14B8A6' },
                    { label: 'BS-Name It', color: '#EC4899' },
                    { label: 'BS-Only & Sons', color: '#F59E0B' },
                    { label: 'OVS SPA', color: '#8B5CF6' },
                    { label: 'UTG', color: '#10B981' },
                    { label: 'Gum Tape', color: '#D97706' },
                    { label: 'General', color: '#64748B' },
                  ].map((item) => (
                    <span key={item.label} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ width: '9px', height: '9px', background: item.color, borderRadius: '2px' }} />
                      {item.label}
                    </span>
                  ))}
                </div>

                <div
                  className="trims-rack-grid"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
                    gap: '8px'
                  }}
                >
                  {visibleRacks.map(r => {
                    const isSelected = r.rackId === selectedRackId;
                    const buyerColor = getMasterRackBuyerColor(r.dedicatedBuyer);
                    const total = rackTotals.get(r.rackId)!;

                    return (
                      <div
                        key={r.rackId}
                        onClick={() => setSelectedRackId(r.rackId)}
                        style={{
                          background: isSelected ? '#0F274E' : '#F8FAFC',
                          color: isSelected ? '#FFFFFF' : '#1E293B',
                          border: isSelected ? '2px solid #38BDF8' : '1px solid #E2E8F0',
                          borderTop: `4px solid ${buyerColor}`,
                          borderRadius: '6px',
                          padding: '10px 8px',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease',
                          textAlign: 'center'
                        }}
                      >
                        <div style={{ fontSize: '12.5px', fontWeight: 800 }}>{r.rackId}</div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: isSelected ? '#93C5FD' : buyerColor, marginTop: '2px' }}>
                          {r.dedicatedBuyer}
                        </div>
                        <div style={{ fontSize: '12px', fontWeight: 800, color: total.stored === 0 ? (isSelected ? '#CBD5E1' : '#94A3B8') : isSelected ? '#A4D92C' : '#059669', marginTop: '4px' }}>
                          {total.stored} in stock
                        </div>
                        {total.due > 0 && (
                          <div style={{ fontSize: '10px', color: isSelected ? '#FCD34D' : '#B45309', fontWeight: 700 }}>{total.due} due</div>
                        )}
                        <div style={{ fontSize: '10px', color: isSelected ? '#CBD5E1' : '#64748B', marginTop: '2px' }}>
                          {total.usedShelves} / {r.shelves.length} shelves
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Selected Rack Shelf Breakdown (18 Shelves) */}
              <div
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border, #E2E8F0)',
                  borderRadius: '8px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: '760px'
                }}
              >
                <div style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '10px', marginBottom: '12px' }}>
                  <div style={{ fontSize: '11px', color: '#64748B', textTransform: 'uppercase', fontWeight: 700 }}>
                    Selected Rack Matrix
                  </div>
                  <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F274E' }}>
                    {activeRack.rackId} ({activeRack.dedicatedBuyer})
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748B' }}>{activeRack.zone} • {activeRack.shelves.length} Storage Shelves</div>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {activeRack.shelves.map(s => {
                    const key = shelfKey(activeRack.rackId, s.shelfNo);
                    const content = shelfContents.get(key) ?? EMPTY_SHELF;
                    const lines = [...content.stored, ...content.due];
                    const isOpen = Boolean(openShelves[key]);
                    return (
                      <div
                        key={s.shelfNo}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          background: content.stored.length > 0 ? '#F0F9FF' : '#F8FAFC',
                          border: content.stored.length > 0 ? '1px solid #BAE6FD' : '1px solid #E2E8F0'
                        }}
                      >
                        <button
                          type="button"
                          disabled={lines.length === 0}
                          aria-expanded={isOpen}
                          onClick={() => setOpenShelves(prev => ({ ...prev, [key]: !isOpen }))}
                          style={{ width: '100%', background: 'transparent', border: 'none', padding: 0, textAlign: 'left', cursor: lines.length > 0 ? 'pointer' : 'default' }}
                        >
                          <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 800, color: '#0F274E' }}>Shelf {s.shelfNo.toString().padStart(2, '0')}</span>
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700 }}>
                              <span style={{ color: content.stored.length > 0 ? '#059669' : '#64748B' }}>{content.stored.length} in stock</span>
                              {content.due.length > 0 && <span style={{ color: '#B45309' }}>{content.due.length} due</span>}
                              {lines.length > 0 && (isOpen ? <ChevronUp size={14} color="#64748B" /> : <ChevronDown size={14} color="#64748B" />)}
                            </span>
                          </span>
                          <span style={{ display: 'block', fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>{s.plannedItems.join(', ')}</span>
                        </button>
                        {isOpen && <ShelfLines lines={lines} />}
                      </div>
                    );
                  })}
                </div>
              </div>

              {unassigned.length > 0 && (
                <div style={{ gridColumn: '1 / -1', background: 'var(--card-bg, #ffffff)', border: '1px solid #FDE68A', borderRadius: '8px', padding: '12px 16px' }}>
                  <button
                    type="button"
                    aria-expanded={showUnassigned}
                    onClick={() => setShowUnassigned(v => !v)}
                    style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                  >
                    <span style={{ fontSize: '13px', fontWeight: 800, color: '#B45309' }}>
                      No shelf in the layout: {unassigned.filter(l => l.inStock > 0).length} in stock, {unassigned.filter(l => l.inStock <= 0).length} due
                    </span>
                    {showUnassigned ? <ChevronUp size={16} color="#B45309" /> : <ChevronDown size={16} color="#B45309" />}
                  </button>
                  {showUnassigned && <ShelfLines lines={unassigned} />}
                </div>
              )}
            </div>
          )}

          {/* Sub-view 2: Job-wise Location Search */}
          {locationSubTab === 'JOB_SEARCH' && (
            <div
              style={{
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border, #E2E8F0)',
                borderRadius: '8px',
                padding: '20px'
              }}
            >
              <div style={{ maxWidth: '400px', marginBottom: '16px' }}>
                <label style={{ fontSize: '12px', fontWeight: 700, color: '#0F274E', display: 'block', marginBottom: '6px' }}>
                  Search Job No to Locate Trims:
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    value={locationJobQuery}
                    onChange={e => setLocationJobQuery(e.target.value)}
                    placeholder="Enter Job No (e.g. 47528, 48314, 48519)..."
                    style={{ flex: 1, padding: '8px 12px', borderRadius: '6px', border: '1.5px solid #0284C7', fontSize: '13px', fontWeight: 600 }}
                  />
                </div>
              </div>

              {searchedJobLocations ? (
                <div>
                  <div style={{ background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: '6px', padding: '10px 14px', marginBottom: '12px', fontSize: '13px' }}>
                    <strong>Job {searchedJobLocations.jobNo}</strong> ({searchedJobLocations.buyer} - {searchedJobLocations.styleNo}) — {searchedJobLocations.itemDescription}
                  </div>

                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#0F274E', color: '#FFFFFF', fontSize: '11.5px', textTransform: 'uppercase' }}>
                        <th style={{ padding: '10px 14px' }}>Trims / Accessories Item</th>
                        <th style={{ padding: '10px 12px' }}>Category</th>
                        <th style={{ padding: '10px 12px' }}>In-Stock Qty</th>
                        <th style={{ padding: '10px 14px', background: '#0284C7' }}>Exact Shelf Location</th>
                      </tr>
                    </thead>
                    <tbody>
                      {searchedJobLocations.items.map(it => (
                        <tr key={it.id} style={{ borderBottom: '1px solid #E2E8F0' }}>
                          <td style={{ padding: '10px 14px', fontWeight: 700, color: '#1E293B' }}>{it.itemName}</td>
                          <td style={{ padding: '10px 12px' }}>
                            <span style={{ fontSize: '11px', background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>
                              {it.category}
                            </span>
                          </td>
                          <td style={{ padding: '10px 12px', fontWeight: 650, color: '#059669' }}>
                            {inStockQty(it).toLocaleString()} {it.unit}
                          </td>
                          <td style={{ padding: '10px 14px' }}>
                            <span style={{ fontSize: '13px', fontWeight: 800, background: '#EFF6FF', color: '#1D4ED8', padding: '4px 10px', borderRadius: '6px', border: '1px solid #BFDBFE' }}>
                              {itemLocation(it)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div style={{ padding: '30px', textAlign: 'center', color: '#64748B' }}>
                  No trims found for Job {locationJobQuery}. Please enter a valid Job No.
                </div>
              )}
            </div>
          )}

          {/* Sub-view 3: CUSTOMIZE RACK & SHELF LAYOUT */}
          {locationSubTab === 'CUSTOMIZE' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 420px', gap: '16px' }}>
              {/* Rack Selector Grid on Left */}
              <div
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border, #E2E8F0)',
                  borderRadius: '8px',
                  padding: '16px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                  <div>
                    <h3 style={{ fontSize: '15px', fontWeight: 800, margin: 0, color: '#0F274E' }}>
                      Select a Rack to Configure (RACK-01A to RACK-20B)
                    </h3>
</div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(105px, 1fr))',
                    gap: '8px'
                  }}
                >
                  {racks.map(r => {
                    const isSelected = r.rackId === selectedRackId;
                    const buyerColor = getMasterRackBuyerColor(r.dedicatedBuyer);

                    return (
                      <div
                        key={r.rackId}
                        onClick={() => setSelectedRackId(r.rackId)}
                        style={{
                          background: isSelected ? '#0F274E' : '#F8FAFC',
                          color: isSelected ? '#FFFFFF' : '#1E293B',
                          border: isSelected ? '2px solid #38BDF8' : '1px solid #E2E8F0',
                          borderTop: `4px solid ${buyerColor}`,
                          borderRadius: '6px',
                          padding: '10px 6px',
                          cursor: 'pointer',
                          textAlign: 'center'
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 800 }}>{r.rackId}</div>
                        <div style={{ fontSize: '10px', fontWeight: 700, color: isSelected ? '#93C5FD' : buyerColor, marginTop: '2px' }}>
                          {r.dedicatedBuyer}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Shelf Customizer Editor on Right */}
              <div
                style={{
                  background: 'var(--card-bg, #ffffff)',
                  border: '1px solid var(--border, #E2E8F0)',
                  borderRadius: '8px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                <div style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '10px', marginBottom: '12px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontSize: '11px', color: '#64748B', textTransform: 'uppercase', fontWeight: 700 }}>
                        Configure Rack Matrix
                      </div>
                      <div style={{ fontSize: '18px', fontWeight: 800, color: '#0F274E' }}>
                        {activeRack.rackId}
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={handleResetRackToDefault}
                        style={{ padding: '5px 10px', borderRadius: '4px', background: '#F1F5F9', border: '1px solid #CBD5E1', fontSize: '11px', fontWeight: 650, cursor: 'pointer' }}
                      >
                        Reset Default
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveRackLayout}
                        style={{ padding: '5px 14px', borderRadius: '4px', background: '#059669', color: '#FFFFFF', border: 'none', fontSize: '11.5px', fontWeight: 750, cursor: 'pointer' }}
                      >
                        Save Configuration
                      </button>
                    </div>
                  </div>

                  {/* Re-assign Rack Buyer */}
                  <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <label style={{ fontSize: '12px', fontWeight: 700, color: '#0F274E' }}>Dedicated Buyer:</label>
                    <select
                      value={customRackBuyer}
                      onChange={e => setCustomRackBuyer(e.target.value)}
                      style={{ padding: '4px 8px', borderRadius: '4px', border: '1.5px solid #0284C7', fontWeight: 700, fontSize: '12px' }}
                    >
                      <option value="MAURICES">MAURICES</option>
                      <option value="New Look">New Look</option>
                      <option value="BS-ONLY">BS-ONLY</option>
                      <option value="Mas / M&S">Mas / M&amp;S</option>
                      <option value="BS-Name It">BS-Name It</option>
                      <option value="BS-Only & Sons">BS-Only &amp; Sons</option>
                      <option value="OVS SPA">OVS SPA</option>
                      <option value="UTG">UTG</option>
                      <option value="Gum Tape">Gum Tape</option>
                      <option value="General">General</option>
                    </select>
                  </div>
                </div>

                {/* 18 Shelves Dedicated Item / Category Customization */}
                <div style={{ flex: 1, maxHeight: '560px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {customShelvesState.map((shelf, idx) => (
                    <div
                      key={shelf.shelfNo}
                      style={{
                        padding: '8px 10px',
                        borderRadius: '6px',
                        background: '#F8FAFC',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '4px'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '12px', fontWeight: 800, color: '#0F274E' }}>
                          Shelf {shelf.shelfNo.toString().padStart(2, '0')}
                        </span>
                        
                        <select
                          value={shelf.assignedCategory}
                          onChange={e => {
                            const val = e.target.value as TrimsCategory;
                            setCustomShelvesState(prev => prev.map((s, i) => i === idx ? { ...s, assignedCategory: val } : s));
                          }}
                          style={{ padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, border: '1px solid #CBD5E1' }}
                        >
                          <option value="LABEL">LABEL (Main / Care)</option>
                          <option value="POLY">POLY (Poly Bag)</option>
                          <option value="PACKAGING">PACKAGING (Hangtag / Card)</option>
                          <option value="THREAD">THREAD (Sewing Thread)</option>
                          <option value="ELASTIC">ELASTIC (Waist / Leg)</option>
                          <option value="ZIPPER">ZIPPER (Metal / Nylon)</option>
                          <option value="BUTTON">BUTTON (Eyelet / Rivet)</option>
                          <option value="TAPE">TAPE (Twill / Drawcord)</option>
                          <option value="CARTON">CARTON (Shipping Box)</option>
                          <option value="OTHER">OTHER (Lace / Badges)</option>
                        </select>
                      </div>

                      <input
                        type="text"
                        value={shelf.plannedItems.join(',')}
                        onChange={e => {
                          const val = e.target.value;
                          setCustomShelvesState(prev => prev.map((s, i) => i === idx ? { ...s, plannedItems: val.split(','), assignedCategory: inferCategoryFromShelfItems(val.split(',')) as TrimsCategory } : s));
                        }}
                        placeholder="Sewing Thread, Elastic"
                        style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11.5px', background: '#FFFFFF' }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 6: STOCK FOR REUSE (SURPLUS & LEFTOVER TRIMS)                    */}
      {/* ==================================================================== */}
      {activeTab === 'REUSE' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Header & KPI Summary */}
          <div
            style={{
              background: 'linear-gradient(135deg, #78350F 0%, #B45309 100%)',
              color: '#FFFFFF',
              borderRadius: '8px',
              padding: '16px 20px',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '12px'
            }}
          >
            <div>
              <div style={{ fontSize: '12px', color: '#FDE68A', fontWeight: 700, textTransform: 'uppercase' }}>
                Zero-Waste Sustainability & Cost Recovery Desk
              </div>
              <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '4px 0', color: '#FFFFFF' }}>
                Surplus Trims Stock for Production Reuse
              </h2>
</div>

            <div style={{ display: 'flex', gap: '12px', textAlign: 'center' }}>
              <div style={{ background: 'rgba(255,255,255,0.15)', padding: '8px 14px', borderRadius: '6px' }}>
                <div style={{ fontSize: '11px', color: '#FDE68A' }}>Surplus Lots</div>
                <div style={{ fontSize: '18px', fontWeight: 800 }}>{surplusTrims.length} Lots</div>
              </div>
            </div>
          </div>

          {/* Filter Bar */}
          <div
            style={{
              background: 'var(--card-bg, #ffffff)',
              border: '1px solid var(--border, #E2E8F0)',
              borderRadius: '8px',
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              gap: '12px'
            }}
          >
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>Filter Category:</span>
            <div style={{ display: 'flex', gap: '6px' }}>
              {['ALL', ...new Set(surplusTrims.map(l => l.item.category))].map(cat => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setReuseCategoryFilter(cat)}
                  style={{
                    padding: '5px 10px',
                    borderRadius: '4px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: reuseCategoryFilter === cat ? '1px solid #B45309' : '1px solid #CBD5E1',
                    background: reuseCategoryFilter === cat ? '#B45309' : '#FFFFFF',
                    color: reuseCategoryFilter === cat ? '#FFFFFF' : '#334155'
                  }}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Surplus Table via DataGrid */}
          <DataGrid<SurplusLine>
            storageKey="trims-surplus-reuse"
            exportName="trims-surplus-reuse"
            rows={filteredSurplusTrims}
            frozenColumns={1}
            rowKey={(s) => s.id}
            onRowClick={(s) => {
              setAllocateModalItem(s);
              setAllocateQty(s.availableQty);
            }}
            columns={[
              { key: 'itemName', header: 'Surplus Item', width: 220, value: (s) => s.item.itemName, render: (s) => <strong>{s.item.itemName}</strong> },
              { key: 'category', header: 'Category', width: 120, value: (s) => s.item.category, render: (s) => <Badge tone="mid">{s.item.category}</Badge> },
              { key: 'availableQty', header: 'Available Qty', align: 'right', width: 130, numeric: true, total: true, value: (s) => s.availableQty, render: (s) => <strong style={{ color: 'var(--nos-ok)' }}>{fmtNum(s.availableQty)}</strong> },
              { key: 'unit', header: 'Unit', width: 90, value: (s) => s.item.unit },
              {
              key: 'originJobNo',
              header: 'Origin Job',
              width: 110,
              value: (s) => s.originJobNo,
              render: (s) => (
                <Link
                  href={`/jobs/${encodeURIComponent(s.originJobNo)}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{ color: '#0284C7', fontWeight: 700, textDecoration: 'none' }}
                  className="hover:underline"
                >
                  {s.originJobNo}
                </Link>
              ),
            },
              { key: 'buyer', header: 'Buyer', width: 110, value: (s) => s.buyer },
              { key: 'rackShelf', header: 'Location', width: 130, value: (s) => itemLocation(s.item), render: (s) => <Badge tone="info">{itemLocation(s.item)}</Badge> },
              {
                key: 'action',
                header: 'Action',
                width: 130,
                filterable: false,
                render: (s) => (
                  <button
                    type="button"
                    className="nos-btn nos-btn-primary"
                    style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      setAllocateModalItem(s);
                      setAllocateQty(s.availableQty);
                    }}
                  >
                    Allocate to Job
                  </button>
                )
              }
            ] satisfies GridColumn<SurplusLine>[]}
          />

          {/* Allocate Modal */}
          {allocateModalItem && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                background: 'rgba(0,0,0,0.5)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 10000,
                padding: '16px'
              }}
            >
              <div
                style={{
                  background: '#FFFFFF',
                  borderRadius: '10px',
                  width: '100%',
                  maxWidth: '500px',
                  padding: '24px',
                  boxShadow: '0 20px 25px -5px rgba(0,0,0,0.3)'
                }}
              >
                <h3 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 10px', color: '#1E293B' }}>
                  Allocate Surplus Trims to Production Job
                </h3>
                <div style={{ fontSize: '13px', color: '#475569', marginBottom: '14px' }}>
                  Item: <strong>{allocateModalItem.item.itemName}</strong><br />
                  Available: <strong>{allocateModalItem.availableQty} {allocateModalItem.item.unit}</strong> at {itemLocation(allocateModalItem.item)}
                </div>

                <div style={{ marginBottom: '12px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Target Job No:</label>
                  <input
                    type="text"
                    placeholder="e.g. 48314"
                    value={allocateTargetJob}
                    onChange={e => setAllocateTargetJob(e.target.value)}
                    style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 600 }}
                  />
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <label style={{ fontSize: '12px', fontWeight: 700, display: 'block', marginBottom: '4px' }}>Allocate Quantity ({allocateModalItem.item.unit}):</label>
                  <input
                    type="number"
                    min="1"
                    max={allocateModalItem.availableQty}
                    value={allocateQty}
                    onChange={e => setAllocateQty(Number(e.target.value))}
                    style={{ width: '100%', padding: '8px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 700 }}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setAllocateModalItem(null)}
                    style={{ padding: '8px 14px', borderRadius: '6px', background: '#F1F5F9', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmAllocation}
                    style={{ padding: '8px 16px', borderRadius: '6px', background: '#B45309', color: '#FFFFFF', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                  >
                    Confirm Reallocation
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* TAB 7: STORE TV LIVE DISPLAY                                         */}
      {/* ==================================================================== */}
      {activeTab === 'TV' && (
        <TrimsTvBoard jobs={checklists} racks={racks} contents={shelfContents} gatePasses={gatePasses} />
      )}

      {(() => {
        const activeIdx = recordJob ? filteredStockJobs.findIndex((r) => r.id === recordJob.id) : -1;
        return (
          <RecordPanel
            open={Boolean(recordJob)}
            onClose={() => setRecordJob(null)}
            title={recordJob ? `Job ${recordJob.jobNo} · ${recordJob.buyer}` : ''}
            subtitle={recordJob ? `Style ${recordJob.styleNo} · ${fmtNum(recordJob.orderQty)} pcs · ${recordJob.items.length} Trims Items` : undefined}
            onPrev={activeIdx > 0 ? () => setRecordJob(filteredStockJobs[activeIdx - 1]) : undefined}
            onNext={activeIdx >= 0 && activeIdx < filteredStockJobs.length - 1 ? () => setRecordJob(filteredStockJobs[activeIdx + 1]) : undefined}
            sections={
              recordJob
                ? [
                    {
                      name: 'Job & Handover Details',
                      fields: [
                        { key: 'jobNo', label: 'Job No', value: recordJob.jobNo, setByRole: 'Merchandiser', renderReadOnly: (v) => <Link href={'/jobs/' + encodeURIComponent(String(v ?? ''))} onClick={(e) => e.stopPropagation()} style={{ color: '#0284C7', fontWeight: 700, textDecoration: 'underline' }}>#{v} (Open Job 360)</Link> },
                        { key: 'buyer', label: 'Buyer', value: recordJob.buyer, setByRole: 'Merchandiser' },
                        { key: 'styleNo', label: 'Style No', value: recordJob.styleNo, setByRole: 'Merchandiser' },
                        { key: 'itemDescription', label: 'Garment Description', value: recordJob.itemDescription, setByRole: 'Merchandiser' },
                        { key: 'orderQty', label: 'Order Qty', value: recordJob.orderQty, type: 'number', unit: 'pcs', setByRole: 'Merchandiser' },
                        { key: 'merchandiser', label: 'Merchandiser', value: recordJob.merchandiser, setByRole: 'Merchandiser' },
                        { key: 'shipmentDate', label: 'Shipment Date', value: recordJob.shipmentDate, type: 'date', renderReadOnly: (v) => fmtDate(String(v ?? '')) },
                        { key: 'tnaSlot', label: 'T&A Slot', value: recordJob.tnaSlot, setByRole: 'Central Planning' },
                        { key: 'sewingLine', label: 'Sewing Line', value: recordJob.sewingLine },
                        {
                          key: 'checklistStatus',
                          label: 'Checklist Verification',
                          value: recordJob.checklistStatus,
                          type: 'select',
                          options: [
                            { value: 'PENDING_REVIEW', label: 'Pending Review' },
                            { value: 'REVIEW_REQUESTED', label: 'Review Requested' },
                            { value: 'ACCEPTED', label: 'Accepted' }
                          ]
                        },
                        { key: 'storeReviewNote', label: 'Store Verification Notes', value: recordJob.storeReviewNote ?? '', type: 'textarea', fullWidth: true }
                      ]
                    }
                  ]
                : []
            }
            onSave={(vals) => {
              if (!recordJob) return;
              const updated: TrimsChecklistRecord = {
                ...recordJob,
                shipmentDate: String(vals.shipmentDate ?? recordJob.shipmentDate),
                sewingLine: String(vals.sewingLine ?? recordJob.sewingLine),
                checklistStatus: (vals.checklistStatus as TrimsChecklistRecord['checklistStatus']) ?? recordJob.checklistStatus,
                storeReviewNote: String(vals.storeReviewNote ?? recordJob.storeReviewNote ?? ''),
              };
              const recomputed: TrimsChecklistRecord = {
                ...updated,
                presentStatus: computeJobStatus(updated)
              };
              setChecklists((prev) => prev.map((x) => (x.id === recomputed.id ? recomputed : x)));
              setRecordJob(recomputed);
            }}
          />
        );
      })()}

      {/* Import Workbook / CSV Modal */}
      {importModalOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 10000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px'
          }}
          onClick={() => { if (!isImporting) setImportModalOpen(false); }}
        >
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '12px',
              width: '100%',
              maxWidth: '580px',
              boxShadow: '0 24px 60px -12px rgba(15, 23, 42, 0.35)',
              overflow: 'hidden',
              border: '1px solid #E2E8F0'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                background: '#0F274E',
                color: '#FFFFFF',
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <FileSpreadsheet size={20} color="#38BDF8" />
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700 }}>Import Trims Workbook / CSV</div>
                  <div style={{ fontSize: '11px', color: '#CBD5E1' }}>Supports consolidated CSV tables and monthly Excel workbooks</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                disabled={isImporting}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#CBD5E1',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex'
                }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Import mode selector */}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '12px', fontWeight: 650, color: '#334155' }}>Import Mode:</span>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setImportMode('REPLACE')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 650,
                      cursor: 'pointer',
                      border: importMode === 'REPLACE' ? '1px solid #065F46' : '1px solid #CBD5E1',
                      background: importMode === 'REPLACE' ? '#ECFDF5' : '#FFFFFF',
                      color: importMode === 'REPLACE' ? '#065F46' : '#475569'
                    }}
                  >
                    Replace Current Data
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('MERGE')}
                    style={{
                      padding: '5px 12px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontWeight: 650,
                      cursor: 'pointer',
                      border: importMode === 'MERGE' ? '1px solid #0F274E' : '1px solid #CBD5E1',
                      background: importMode === 'MERGE' ? '#EFF6FF' : '#FFFFFF',
                      color: importMode === 'MERGE' ? '#0F274E' : '#475569'
                    }}
                  >
                    Merge with Existing
                  </button>
                </div>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => { e.preventDefault(); setImportDragging(true); }}
                onDragLeave={() => setImportDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  handleWorkbookFile(dropped);
                }}
                style={{
                  border: `2px dashed ${importDragging ? '#0284C7' : '#065F46'}`,
                  borderRadius: '10px',
                  padding: '28px 20px',
                  textAlign: 'center',
                  background: importDragging ? '#F0F9FF' : '#ECFDF5',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: '10px'
                }}
              >
                <FileSpreadsheet size={34} color="#065F46" />
                <div style={{ fontSize: '14px', fontWeight: 700, color: '#0F172A' }}>
                  Select or drop Excel Workbook / CSV (.xlsx / .xls / .csv)
                </div>
                <div style={{ fontSize: '12px', color: '#475569', maxWidth: '420px' }}>
                  Automatically detects both consolidated tabular CSV exports (including UTF-8 BOM and multi-line cells) and Northern Fashions monthly Excel tabs.
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv"
                  style={{ display: 'none' }}
                  onChange={(e) => handleWorkbookFile(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={isImporting}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '7px',
                    padding: '9px 18px',
                    borderRadius: '6px',
                    background: isImporting ? '#64748B' : '#065F46',
                    color: '#FFFFFF',
                    border: 'none',
                    fontSize: '13px',
                    fontWeight: 650,
                    cursor: isImporting ? 'wait' : 'pointer',
                    marginTop: '4px'
                  }}
                >
                  <Upload size={15} />
                  <span>{isImporting ? 'Parsing file, please wait...' : 'Choose Excel or CSV File'}</span>
                </button>
              </div>

              {/* Inline Error Banner (replaces window.alert) */}
              {importError && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: '#FEF2F2',
                    border: '1px solid #FECACA',
                    color: '#991B1B',
                    fontSize: '12px',
                    fontWeight: 600
                  }}
                >
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>{importError}</span>
                </div>
              )}

              {/* Inline Success Summary */}
              {importSummary && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    padding: '12px 14px',
                    borderRadius: '8px',
                    background: '#F0FDF4',
                    border: '1px solid #BBF7D0',
                    color: '#14532D',
                    fontSize: '12px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, fontSize: '13px' }}>
                    <CheckCircle2 size={16} color="#15803D" />
                    <span>
                      Imported {importSummary.result.jobs.length} jobs &amp; {importSummary.result.totalItems.toLocaleString()} items from {importSummary.fileName}
                    </span>
                  </div>
                  <div style={{ color: '#166534' }}>
                    Active store dataset now holds <strong>{importSummary.finalJobsCount}</strong> jobs across {importSummary.result.sheets.map((s) => `${s.name} (${s.format === 'FLAT_TABLE' ? 'Table' : 'Form'})`).join(', ')}.
                  </div>
                  {importSummary.result.warnings.length > 0 && (
                    <div style={{ color: '#92400E', fontSize: '11px', marginTop: '2px' }}>
                      {importSummary.result.warnings.join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Column mapping note */}
              <div
                style={{
                  background: '#F8FAFC',
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  padding: '10px 14px',
                  fontSize: '11px',
                  color: '#475569',
                  lineHeight: 1.6
                }}
              >
                <div style={{ fontWeight: 700, color: '#1E293B', marginBottom: '3px' }}>Automatic Column Mapping</div>
                <div>• Buyer, Job No (repeat lots supported), Style No, PO/Order No, Order Qty</div>
                <div>• Name of Item / Item Description, Colour, Size, Unit / UOM</div>
                <div>• Required Qty, Challan Qty, Received Qty, Balance Qty, Remarks</div>
                <div>• Supply Name, Up-Date, Shipment Date, Merchandiser Name, CCD</div>
              </div>
            </div>

            <div
              style={{
                background: '#F8FAFC',
                borderTop: '1px solid #E2E8F0',
                padding: '12px 20px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <button
                type="button"
                onClick={handleResetToDemoData}
                disabled={isImporting}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 12px',
                  borderRadius: '6px',
                  background: '#FFFFFF',
                  border: '1px solid #FECACA',
                  color: '#991B1B',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                <Trash2 size={14} />
                <span>Reset to Default Data</span>
              </button>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                disabled={isImporting}
                style={{
                  padding: '6px 16px',
                  borderRadius: '6px',
                  background: '#0F274E',
                  border: 'none',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 650,
                  cursor: 'pointer'
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}

function ShelfLines({ lines }: { lines: ShelfLine[] }) {
  return (
    <div style={{ marginTop: '8px', maxHeight: '320px', overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', columnGap: '16px' }}>
      {lines.map((l) => (
        <div key={`${l.jobId}-${l.item.id}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', padding: '5px 0', borderTop: '1px solid #E2E8F0', fontSize: '11.5px' }}>
          <span style={{ minWidth: 0, color: '#334155' }}>
            <Link href={`/jobs/${encodeURIComponent(l.jobNo)}`} style={{ color: '#0284C7', fontWeight: 700 }}>{l.jobNo}</Link>{' '}
            {l.buyer} · {l.item.itemName}
          </span>
          <span style={{ whiteSpace: 'nowrap', fontWeight: 700, color: l.inStock > 0 ? '#059669' : '#B45309' }}>
            {l.inStock > 0 ? `${fmtNum(l.inStock)} ${l.item.unit}` : l.item.totalOrderQty > 0 ? `Due ${fmtNum(l.item.totalOrderQty)} ${l.item.unit}` : 'Due, no qty'}
          </span>
        </div>
      ))}
    </div>
  );
}
