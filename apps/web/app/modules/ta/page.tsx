'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import Shell from '../../../components/Shell';
import { api } from '../../../lib/api';
import { displayJobNo } from '../../../lib/display';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid
} from 'recharts';
import { FX_SERIES, FX_BAR, FX_PIE, FxResponsiveContainer as ResponsiveContainer } from '../../../components/fx';
import { DataGrid, GridColumn, DrillPopup, DrillTarget } from '../../../components/ui';
import { fmtDate } from '../../../lib/format';
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  FileText,
  TrendingUp,
  Search,
  Filter,
  Layers,
  Sparkles,
  Calendar,
  X,
  Plus,
  ArrowRight,
  ShieldAlert,
  Boxes,
} from 'lucide-react';

function d(val?: string | null) {
  if (!val) return '';
  return String(val).slice(0, 10);
}

// Earliest CCD across all POs
function firstCcd(style: any): string | null {
  const pos = (style?.purchaseOrders || [])
    .map((p: any) => d(p?.ccd || p?.shipmentDate))
    .filter(Boolean) as string[];
  if (!pos.length) return null;
  pos.sort();
  return pos[0];
}

function diffDays(fromIso?: string | null, toIso?: string | null): number | null {
  if (!fromIso || !toIso) return null;
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (isNaN(a) || isNaN(b)) return null;
  return Math.round((b - a) / 86400000);
}

function addDays(iso: string, delta: number): string {
  const dt = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

const PROCESS_ROWS = [
  { key: 'orderConfirm', label: 'Order Confirm', section: 'MERCH', startField: 'orderConfirmDate', endField: 'orderConfirmDate', toggleKey: null, canOutside: false },
  { key: 'yarnInhouse', label: 'Yarn In-house', section: 'YARN STORE', startField: 'yarnInhouseDate', endField: 'yarnInhouseDate', toggleKey: null, canOutside: false },
  { key: 'yarnDyeing', label: 'Yarn Dyeing', section: 'YARN DYEING', startField: 'yarnDyeingStart', endField: 'yarnDyeingEnd', toggleKey: 'yarnDyeing', canOutside: true },
  { key: 'knitting', label: 'Knitting (Greige)', section: 'KNITTING', startField: 'knittingStart', endField: 'knittingEnd', toggleKey: 'knitting', canOutside: true },
  { key: 'dyeing', label: 'Dyeing & Finishing', section: 'DYEING', startField: 'dyeingFinishingStart', endField: 'dyeingFinishingEnd', toggleKey: 'dyeing', canOutside: true },
  { key: 'trims', label: 'Trims & Accessories In-house *', section: 'TRIMS STORE', startField: 'trimsInhouseDate', endField: 'trimsInhouseDate', toggleKey: null, canOutside: false },
  { key: 'ppSample', label: 'PP Sample Approval', section: 'SAMPLE', startField: 'ppSampleApprovalDate', endField: 'ppSampleApprovalDate', toggleKey: null, canOutside: false },
  { key: 'file', label: 'File Handover to Production *', section: 'MERCH / CAD', startField: 'fileHandoverDate', endField: 'fileHandoverDate', toggleKey: null, canOutside: false },
  { key: 'testCutting', label: 'Test Cutting / Size Set', section: 'CUTTING', startField: 'testCuttingDate', endField: 'testCuttingDate', toggleKey: null, canOutside: false },
  { key: 'pp', label: 'PP Meeting', section: 'QUALITY / IE', startField: 'ppMeetingDate', endField: 'ppMeetingDate', toggleKey: null, canOutside: false },
  { key: 'cutting', label: 'Bulk Cutting', section: 'CUTTING', startField: 'cuttingStart', endField: 'cuttingEnd', toggleKey: null, canOutside: false },
  { key: 'printing', label: 'Printing', section: 'PRINTING', startField: 'printingStart', endField: 'printingEnd', toggleKey: 'printing', canOutside: true },
  { key: 'embroidery', label: 'Embroidery', section: 'EMBROIDERY', startField: 'embroideryStart', endField: 'embroideryEnd', toggleKey: 'embroidery', canOutside: true },
  { key: 'sewing', label: 'Sewing Line Input & Output *', section: 'SEWING', startField: 'sewingStartDate', endField: 'sewingEnd', toggleKey: null, canOutside: false },
  { key: 'garmentWash', label: 'Garment Wash', section: 'WASH', startField: 'garmentWashStart', endField: 'garmentWashEnd', toggleKey: 'wash', canOutside: true },
  { key: 'finishing', label: 'Finishing & Packing', section: 'FINISHING', startField: 'finishingStart', endField: 'finishingEnd', toggleKey: null, canOutside: false },
  { key: 'final', label: 'Final Inspection (FRI)', section: 'QUALITY', startField: 'finalInspection', endField: 'finalInspection', toggleKey: null, canOutside: false },
  { key: 'exFactory', label: 'Ex-Factory', section: 'SHIPMENT', startField: 'exFactoryDate', endField: 'exFactoryDate', toggleKey: null, canOutside: false },
  { key: 'ccd', label: 'Cargo Closing Date (Earliest CCD)', section: 'SHIPMENT', startField: 'cargoClosingDate', endField: 'cargoClosingDate', toggleKey: null, canOutside: false },
] as const;

const DATE_FIELDS = [...new Set(PROCESS_ROWS.flatMap((row) => [row.startField, row.endField] as string[]))];
const QUEUE_SHOWN = 100;

// Heatmap slot helpers
const SEC_HEAT: Record<string, string> = { KNITTING: 'knitting', DYEING: 'dyeing', PRINTING: 'printing', EMBROIDERY: 'embroidery', CUTTING: 'cutting', SEWING: 'sewing', FINISHING: 'finishing' };
const SLOT_START = ['01', '11', '21'];
const slotOfDate = (d: string) => { const day = Number(d.slice(8, 10)); return day <= 10 ? 1 : day <= 20 ? 2 : 3; };
const prevMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 2, 1)); return d.toISOString().slice(0, 7); };
const monthLabel = (m: string) => new Date(m + '-01T00:00:00Z').toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });

function slotLoad(heat: Record<string, any>, section: string, date: string) {
  const key = SEC_HEAT[section]; if (!key || !date) return null;
  const m = date.slice(0, 7), slotNo = slotOfDate(date);
  const row = heat[m]?.rows?.find((x: any) => x.section === key);
  const sl = row?.slots?.find((x: any) => x.slotNo === slotNo);
  return sl ? { m, slotNo, unit: row.unit === 'KG' ? 'kg' : 'pcs', demand: sl.demand, capacity: sl.capacity, loadPct: sl.loadPct } : null;
}

function advanceSuggestion(heat: Record<string, any>, section: string, date: string, limit: number) {
  const key = SEC_HEAT[section]; if (!key || !date) return null;
  let m = date.slice(0, 7), slotNo = slotOfDate(date);
  for (let k = 0; k < 3; k++) {
    slotNo -= 1; if (slotNo < 1) { slotNo = 3; m = prevMonth(m); }
    const sl = heat[m]?.rows?.find((x: any) => x.section === key)?.slots?.find((x: any) => x.slotNo === slotNo);
    if (sl && sl.loadPct <= limit) return { m, slotNo, loadPct: sl.loadPct, start: `${m}-${SLOT_START[slotNo - 1]}` };
  }
  return null;
}

const fmtNum = (n: number) => Math.round(Number(n) || 0).toLocaleString('en-US');
const fmt = (n: any) => Number(n || 0).toLocaleString();

export default function TaPage() {
  const [activeTab, setActiveTab] = useState<'TNA' | 'RISK_LIST' | 'FABRIC_TRIMS' | 'SAMPLE_PLAN' | 'SHIPMENT_MTG'>('TNA');
  const [queue, setQueue] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED'>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [order, setOrder] = useState<any>(null);
  const [plans, setPlans] = useState<Record<string, any>>({});
  const [replanReason, setReplanReason] = useState<string>('');
  const [capacityOverride, setCapacityOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overloadedSlots, setOverloadedSlots] = useState<any[]>([]);
  const [showBaselineCompare, setShowBaselineCompare] = useState(false);
  const [drillTarget, setDrillTarget] = useState<DrillTarget | null>(null);

  // Control Tower Data
  const [controlTower, setControlTower] = useState<any>(null);
  const [editingFabTrims, setEditingFabTrims] = useState<any>(null);
  const [editingSample, setEditingSample] = useState<any>(null);
  const [editingMeeting, setEditingMeeting] = useState<any>(null);
  const [heat, setHeat] = useState<Record<string, any>>({});
  const heatLimit = 85;

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const months = new Set<string>();
    Object.values(plans || {}).forEach((pl: any) =>
      Object.values(pl || {}).forEach((v: any) => {
        if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          months.add(v.slice(0, 7));
          months.add(prevMonth(v.slice(0, 7)));
        }
      })
    );
    months.forEach((m) => {
      if (!heat[m])
        api(`/planning/capacity/heatmap?month=${m}`)
          .then((r: any) => setHeat((h) => ({ ...h, [m]: r })))
          .catch(() => {});
    });
  }, [plans]);

  async function loadQueue() {
    setError('');
    try {
      const [data, ct] = await Promise.all([
        api('/planning/ta/workqueue'),
        api('/planning/control-tower'),
      ]);
      const list = Array.isArray(data) ? data : [];
      setQueue(list);
      setControlTower(ct);
      if (!selectedOrderId && list[0]?.order?.id) {
        selectOrder(list[0].order.id);
      }
    } catch (e: any) {
      setError(e.message || 'Failed to load T&A workqueue');
    }
  }

  async function selectOrder(orderId: string) {
    setSelectedOrderId(orderId);
    setError('');
    setMessage('');
    try {
      const res = await api(`/planning/ta/orders/${orderId}`);
      if (!Array.isArray(res?.styles)) throw new Error('The ERP server is not connected');
      setOrder(res);
      setReplanReason('');
      const next: Record<string, any> = {};
      for (const style of res.styles) {
        const p = style.planning || {};
        const has = (field: string) => Boolean(p[field]);
        next[style.id] = {
          ...p,
          ...Object.fromEntries(DATE_FIELDS.map((f) => [f, d(p[f])])),
          styleId: style.id,
          applicableProcesses: p.applicableProcesses || { yarnDyeing: has('yarnDyeingStart'), knitting: true, dyeing: true, printing: has('printingStart'), embroidery: has('embroideryStart'), wash: has('garmentWashStart') },
          outsidePlan: p.outsideProcesses || { printing: { outside: Boolean(p.printOutsidePlan), vendor: p.outsideVendor || '' }, embroidery: { outside: Boolean(p.embroideryOutsidePlan), vendor: p.outsideVendor || '' } },
          actualDates: p.actualDates || {},
          activityTracking: p.activityTracking || {},
        };
      }
      setPlans(next);
    } catch (e: any) {
      setError(e.message || 'Failed to load order T&A');
    }
  }

  useEffect(() => {
    loadQueue();
  }, []);

  const filteredQueue = useMemo(() => {
    return queue.filter((item) => {
      const ord = item.order;
      if (!ord) return false;
      const styles = ord.styles || [];
      const allApproved = styles.length > 0 && styles.every((s: any) => s.sourceMetadata?.planning?.taStatus === 'APPROVED');
      if (statusFilter === 'APPROVED' && !allApproved) return false;
      if (statusFilter === 'PENDING' && allApproved) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const hay = `${ord.jobNo || ''} ${ord.buyer?.name || ''} ${styles.map((s: any) => s.styleNo).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [queue, search, statusFilter]);

  function setStyleField(styleId: string, field: string, value: any) {
    setPlans((prev) => ({
      ...prev,
      [styleId]: { ...(prev[styleId] || { styleId }), [field]: value },
    }));
  }

  function setActualDate(styleId: string, endField: string, rowKey: string, value: string) {
    setPlans((prev) => {
      const cur = prev[styleId] || { styleId };
      const nextActuals = { ...(cur.actualDates || {}), [endField]: value };
      const curTrack = cur.activityTracking?.[rowKey] || {};
      const plannedEnd = cur[endField];
      const variance = plannedEnd && value ? diffDays(plannedEnd, value) : null;
      const autoStatus = value
        ? variance !== null && variance > 0
          ? 'DELAYED'
          : 'DONE'
        : curTrack.status || 'PENDING';
      return {
        ...prev,
        [styleId]: {
          ...cur,
          actualDates: nextActuals,
          activityTracking: {
            ...(cur.activityTracking || {}),
            [rowKey]: {
              ...curTrack,
              actualFinish: value,
              status: autoStatus,
            },
          },
        },
      };
    });
  }

  function setActivityTracking(styleId: string, rowKey: string, field: 'status' | 'delayReason', value: string) {
    setPlans((prev) => {
      const cur = prev[styleId] || { styleId };
      const curTrack = cur.activityTracking?.[rowKey] || {};
      return {
        ...prev,
        [styleId]: {
          ...cur,
          activityTracking: {
            ...(cur.activityTracking || {}),
            [rowKey]: {
              ...curTrack,
              [field]: value,
            },
          },
        },
      };
    });
  }

  function toggleProcess(styleId: string, key: string, enabled: boolean) {
    setPlans((prev) => {
      const cur = prev[styleId] || { styleId };
      const proc = { ...(cur.applicableProcesses || {}), [key]: enabled };
      return {
        ...prev,
        [styleId]: { ...cur, applicableProcesses: proc },
      };
    });
  }

  function updateOutside(styleId: string, rowKey: string, patch: any) {
    setPlans((prev) => {
      const cur = prev[styleId] || { styleId };
      const out = { ...(cur.outsidePlan || {}) };
      out[rowKey] = { ...(out[rowKey] || {}), ...patch };
      return {
        ...prev,
        [styleId]: { ...cur, outsidePlan: out },
      };
    });
  }

  /** The server works the dates back from the CCD with the factory rules. Approved styles are not changed. */
  async function autoCalculate() {
    if (!order) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await api(`/planning/ta/orders/${order.id}/generate`, { method: 'POST', body: '{}' });
      await selectOrder(order.id);
      setMessage('Dates calculated from CCD.');
      await loadQueue();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function save(approve = false) {
    if (!order) return;
    setSaving(true);
    setError('');
    setMessage('');
    setOverloadedSlots([]);
    try {
      const styles = Object.values(plans).map((p: any) => {
        const applicable = p.applicableProcesses || {};
        const dates: Record<string, string> = {};
        for (const row of PROCESS_ROWS) {
          if (row.toggleKey && !applicable[row.toggleKey]) continue;
          for (const f of [row.startField, row.endField]) if (p[f]) dates[f] = p[f];
        }
        return {
          styleId: p.styleId,
          ...dates,
          applicableProcesses: applicable,
          outsideProcesses: p.outsidePlan || {},
          fabricRequiredKg: Number(p.fabricRequiredKg) || undefined,
          actualDates: p.actualDates,
          activityTracking: p.activityTracking,
          remarks: p.remarks || undefined,
        };
      });
      const id = order.id;
      await api(`/planning/ta/orders/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          styles,
          approve,
          capacityOverride,
          replanReason: replanReason.trim() || undefined,
          remarks: capacityOverride ? overrideReason.trim() || undefined : undefined,
        }),
      });
      await selectOrder(id);
      setMessage(approve ? `${displayJobNo(order.jobNo)}: T&A approved` : `${displayJobNo(order.jobNo)}: T&A saved`);
      setReplanReason('');
      await loadQueue();
    } catch (e: any) {
      setError(e.message || 'Failed to save T&A');
    } finally {
      setSaving(false);
    }
  }

  async function saveFabricTrimsModal() {
    if (!editingFabTrims) return;
    setSaving(true);
    setError('');
    try {
      await api('/planning/fabric-trims-followup', {
        method: 'POST',
        body: JSON.stringify(editingFabTrims),
      });
      setMessage(`Weekly Fabric & Trims follow-up updated for Job #${editingFabTrims.jobNo}.`);
      setEditingFabTrims(null);
      await loadQueue();
    } catch (e: any) {
      setError(e.message || 'Failed to save Fabric & Trims follow-up');
    } finally {
      setSaving(false);
    }
  }

  async function saveSampleModal() {
    if (!editingSample) return;
    setSaving(true);
    setError('');
    try {
      await api('/planning/sample-planning', {
        method: 'POST',
        body: JSON.stringify(editingSample),
      });
      setMessage(`Sample TNA & Dispatch updated for Job #${editingSample.jobNo}.`);
      setEditingSample(null);
      await loadQueue();
    } catch (e: any) {
      setError(e.message || 'Failed to save Sample Planning');
    } finally {
      setSaving(false);
    }
  }

  async function saveMeetingModal() {
    if (!editingMeeting) return;
    setSaving(true);
    setError('');
    try {
      await api('/planning/shipment-meetings', {
        method: 'POST',
        body: JSON.stringify(editingMeeting),
      });
      setMessage(`Shipment Meeting decision & action items recorded for Job #${editingMeeting.jobNo}.`);
      setEditingMeeting(null);
      await loadQueue();
    } catch (e: any) {
      setError(e.message || 'Failed to save Shipment Meeting record');
    } finally {
      setSaving(false);
    }
  }

  const riskList = controlTower?.riskList || [];
  const fabricTrimsList = controlTower?.fabricTrimsTracker || [];
  const samplePlanningList = controlTower?.samplePlanning || [];
  const shipmentMeetings = controlTower?.shipmentMeetings || [];
  const buyerQuota = controlTower?.buyerQuota || [];

  // KPI calculations
  const tnaKpis = useMemo(() => {
    let approved = 0;
    let pending = 0;
    let totalPcs = 0;
    queue.forEach((q) => {
      const styles = q.order?.styles || [];
      totalPcs += styles.reduce((s: number, st: any) => s + Number(st.quantity || 0), 0);
      const isApp = styles.length > 0 && styles.every((s: any) => s.sourceMetadata?.planning?.taStatus === 'APPROVED');
      if (isApp) approved++;
      else pending++;
    });
    const criticalRisks = riskList.filter((r: any) => r.riskLevel === 'CRITICAL').length;
    const atRisk = riskList.filter((r: any) => r.riskLevel === 'AT_RISK').length;
    return {
      totalJobs: queue.length,
      approved,
      pending,
      totalPcs,
      criticalRisks,
      atRisk,
      totalRisks: criticalRisks + atRisk,
      shipmentMtgs: shipmentMeetings.length,
    };
  }, [queue, riskList, shipmentMeetings]);

  // Chart data: Milestone health distribution (locked meaning colours)
  const chartData = useMemo(() => {
    return [
      { name: 'T&A Approved', count: tnaKpis.approved, color: '#16A34A', fill: '#16A34A', key: 'APPROVED' },
      { name: 'Draft / In-Prep', count: tnaKpis.pending, color: '#2563EB', fill: '#2563EB', key: 'PENDING' },
      { name: 'On Track Risk', count: Math.max(0, queue.length - tnaKpis.totalRisks), color: '#16A34A', fill: '#16A34A', key: 'ON_TRACK' },
      { name: 'At Risk (Slip)', count: tnaKpis.atRisk, color: '#D97706', fill: '#D97706', key: 'AT_RISK' },
      { name: 'Critical Delayed', count: tnaKpis.criticalRisks, color: '#DC2626', fill: '#DC2626', key: 'CRITICAL' },
    ];
  }, [tnaKpis, queue]);

  const openTaDrill = (ev: React.MouseEvent) => {
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    const activityMap = new Map<string, { value: number; jobs: Set<string> }>();
    const buyerMap = new Map<string, { value: number; jobs: Set<string> }>();
    const jobRows: { jobNo: string; buyer: string; style: string; qty: number; unit: 'pcs'; status: string }[] = [];

    // Aggregate failed/delayed activities from riskList + active plans
    riskList.forEach((r: any) => {
      const actLabel = r.bottleneckActivity || (r.riskLevel === 'CRITICAL' ? 'Critical Path Activity' : 'Delayed Milestone');
      const a = activityMap.get(actLabel) || { value: 0, jobs: new Set<string>() };
      a.value += 1;
      a.jobs.add(String(r.jobNo));
      activityMap.set(actLabel, a);

      const b = buyerMap.get(r.buyer || 'Buyer') || { value: 0, jobs: new Set<string>() };
      b.value += 1;
      b.jobs.add(String(r.jobNo));
      buyerMap.set(r.buyer || 'Buyer', b);

      jobRows.push({
        jobNo: String(r.jobNo),
        buyer: String(r.buyer || '—'),
        style: String(r.styleNo || '—'),
        qty: Number(r.orderQty || 0),
        unit: 'pcs',
        status: `${r.riskLevel}${r.ccdSlipDays > 0 ? ` (+${r.ccdSlipDays}d)` : ''}`,
      });
    });

    Object.values(plans).forEach((p: any) => {
      const trk = p.activityTracking || {};
      PROCESS_ROWS.forEach((row) => {
        const st = trk[row.key]?.status;
        if (st === 'FAILED' || st === 'DELAYED') {
          const a = activityMap.get(row.label) || { value: 0, jobs: new Set<string>() };
          a.value += 1;
          if (order?.jobNo) a.jobs.add(String(order.jobNo));
          activityMap.set(row.label, a);
        }
      });
    });

    const byReason = Array.from(activityMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([key, v]) => ({
        key,
        label: key,
        value: v.value,
        jobs: v.jobs.size,
        tone: 'balance' as const,
        filter: { key: 'activity', label: 'Activity', value: key },
      }));

    const byBuyer = Array.from(buyerMap.entries())
      .sort((a, b) => b[1].value - a[1].value)
      .map(([key, v]) => ({
        key,
        label: key,
        value: v.value,
        jobs: v.jobs.size,
        tone: 'balance' as const,
        filter: { key: 'buyer', label: 'Buyer', value: key },
      }));

    setDrillTarget({
      title: 'Failed & Delayed T&A Activities — By Activity & Job',
      subtitle: 'Critical path & delayed milestones breakdown',
      anchorRect: rect,
      total: jobRows.length || tnaKpis.totalRisks,
      unit: 'pcs',
      totalJobs: new Set(jobRows.map((j) => j.jobNo)).size || tnaKpis.totalRisks,
      tone: 'balance',
      byReason,
      byBuyer,
      jobs: jobRows,
    });
  };

  const CustomChartTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      const d = payload[0].payload;
      const pct = tnaKpis.totalJobs > 0 ? Math.round((d.count / tnaKpis.totalJobs) * 100) : 0;
      return (
        <div
          style={{
            background: '#0F172A',
            color: '#FFFFFF',
            padding: '10px 14px',
            borderRadius: '8px',
            boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.3)',
            border: '1px solid #334155',
            fontSize: '12px',
            lineHeight: 1.4,
            minWidth: '160px',
            pointerEvents: 'none',
          }}
        >
          <div style={{ fontWeight: 700, color: d.color, marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: d.color }}></span>
            {d.name}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', margin: '2px 0' }}>
            <span style={{ color: '#94A3B8' }}>Orders / Jobs:</span>
            <span style={{ fontWeight: 700 }}>{d.count} ({pct}%)</span>
          </div>
          <div style={{ marginTop: '6px', paddingTop: '4px', borderTop: '1px solid #1E293B', fontSize: '10.5px', color: '#CBD5E1' }}>
            
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <Shell
      title="T&A Planning"
    >
      <div className="erp-page-entrance" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Module Header & Sub-Tab Switcher Bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            background: '#FFFFFF',
            padding: '12px 18px',
            borderRadius: '10px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          {/* Sub-Tabs Switcher */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', background: '#F1F5F9', padding: '3px', borderRadius: '8px' }}>
            {[
              { id: 'TNA', label: 'T&A Plan', count: queue.length },
              { id: 'RISK_LIST', label: 'Risks', count: tnaKpis.totalRisks },
              { id: 'FABRIC_TRIMS', label: 'Fabric & Trims', count: fabricTrimsList.length },
              { id: 'SAMPLE_PLAN', label: 'Samples', count: samplePlanningList.length },
              { id: 'SHIPMENT_MTG', label: 'Shipment Meetings', count: shipmentMeetings.length },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as any)}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  fontSize: '11.5px',
                  fontWeight: activeTab === t.id ? 700 : 550,
                  border: 'none',
                  cursor: 'pointer',
                  background: activeTab === t.id ? '#FFFFFF' : 'transparent',
                  color: activeTab === t.id ? '#0284C7' : '#64748B',
                  boxShadow: activeTab === t.id ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  transition: 'all 0.15s ease',
                }}
              >
                {t.label} ({t.count})
              </button>
            ))}
          </div>
        </div>

        {/* Notification Banners */}
        {message && (
          <div
            style={{
              padding: '10px 16px',
              borderRadius: '8px',
              background: '#ECFDF5',
              border: '1px solid #A7F3D0',
              color: '#065F46',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <CheckCircle2 size={16} />
            {message}
          </div>
        )}
        {error && (
          <div
            style={{
              padding: '10px 16px',
              borderRadius: '8px',
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#991B1B',
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <AlertTriangle size={16} />
            {error}
          </div>
        )}

        {/* Trims & Accessories Store Standard KPI Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '10px',
          }}
        >
          {/* Card 1: Total Jobs Tracked */}
          <div
            onClick={() => {
              setActiveTab('TNA');
              setStatusFilter('ALL');
            }}
            style={{
              background: activeTab === 'TNA' && statusFilter === 'ALL' ? '#F0F9FF' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'TNA' && statusFilter === 'ALL' ? '2px solid #0284C7' : '1px solid #E2E8F0',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to view all jobs in T&A queue"
          >
            <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 650, textTransform: 'uppercase' }}>
              Total Jobs Tracked
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#0F274E', margin: '2px 0' }}>
              {tnaKpis.totalJobs} Jobs
            </div>
            <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 600 }}>
              {fmt(tnaKpis.totalPcs)} Garment Pcs
            </div>
          </div>

          {/* Card 2: T&A Approved */}
          <div
            onClick={() => {
              setActiveTab('TNA');
              setStatusFilter('APPROVED');
            }}
            style={{
              background: activeTab === 'TNA' && statusFilter === 'APPROVED' ? '#ECFDF5' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'TNA' && statusFilter === 'APPROVED' ? '2px solid #059669' : '1px solid #E2E8F0',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to filter approved T&A plans"
          >
            <div style={{ fontSize: '11px', color: '#059669', fontWeight: 650, textTransform: 'uppercase' }}>
              T&amp;A Approved
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#047857', margin: '2px 0' }}>
              {tnaKpis.approved} Jobs
            </div>
            <div style={{ fontSize: '11.5px', color: '#047857', fontWeight: 600 }}>
              {tnaKpis.totalJobs ? Math.round((tnaKpis.approved / tnaKpis.totalJobs) * 100) : 0}% of jobs
            </div>
          </div>

          {/* Card 3: Pending Approval / Draft */}
          <div
            onClick={() => {
              setActiveTab('TNA');
              setStatusFilter('PENDING');
            }}
            style={{
              background: activeTab === 'TNA' && statusFilter === 'PENDING' ? '#FFFBEB' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'TNA' && statusFilter === 'PENDING' ? '2px solid #D97706' : '1px solid #E2E8F0',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to filter pending / draft T&A schedules"
          >
            <div style={{ fontSize: '11px', color: '#D97706', fontWeight: 650, textTransform: 'uppercase' }}>
              Pending / In-Prep
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#B45309', margin: '2px 0' }}>
              {tnaKpis.pending} Jobs
            </div>
            <div style={{ fontSize: '11.5px', color: '#B45309', fontWeight: 600 }}>
              Awaiting planning sign-off
            </div>
          </div>

          {/* Card 4: Critical Path & Delay Risks */}
          <div
            onClick={() => setActiveTab('RISK_LIST')}
            onDoubleClick={(ev) => openTaDrill(ev)}
            style={{
              background: activeTab === 'RISK_LIST' ? '#FEF2F2' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'RISK_LIST' ? '2px solid #DC2626' : '1px solid #FECACA',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to view Critical Path list · Double-click to drill down by Activity and Job"
          >
            <div style={{ fontSize: '11px', color: '#DC2626', fontWeight: 700, textTransform: 'uppercase' }}>
              Critical Path Risks
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#DC2626', margin: '2px 0' }}>
              {tnaKpis.totalRisks} Styles
            </div>
            <div style={{ fontSize: '11.5px', color: '#991B1B', fontWeight: 600 }}>
              {tnaKpis.criticalRisks} Critical · {tnaKpis.atRisk} At-Risk
            </div>
          </div>

          {/* Card 5: Fabric & Trims Follow-up */}
          <div
            onClick={() => setActiveTab('FABRIC_TRIMS')}
            style={{
              background: activeTab === 'FABRIC_TRIMS' ? '#F0F9FF' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'FABRIC_TRIMS' ? '2px solid #0284C7' : '1px solid #E2E8F0',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to open Weekly Fabric & Trims tracker"
          >
            <div style={{ fontSize: '11px', color: '#0284C7', fontWeight: 650, textTransform: 'uppercase' }}>
              Fabric &amp; Trims Tracker
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#0369A1', margin: '2px 0' }}>
              {fabricTrimsList.length} Jobs
            </div>
            <div style={{ fontSize: '11.5px', color: '#0284C7', fontWeight: 600 }}>
              Weekly due vs received
            </div>
          </div>

          {/* Card 6: Shipment Meetings */}
          <div
            onClick={() => setActiveTab('SHIPMENT_MTG')}
            style={{
              background: activeTab === 'SHIPMENT_MTG' ? '#EEF2FF' : '#FFFFFF',
              padding: '12px 14px',
              borderRadius: '8px',
              border: activeTab === 'SHIPMENT_MTG' ? '2px solid #6366F1' : '1px solid #E2E8F0',
              boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
              cursor: 'pointer',
              transition: 'all 0.15s ease-in-out',
            }}
            title="Click to open Shipment Meetings records"
          >
            <div style={{ fontSize: '11px', color: '#6366F1', fontWeight: 650, textTransform: 'uppercase' }}>
              Shipment Meetings
            </div>
            <div style={{ fontSize: '22px', fontWeight: 900, color: '#4338CA', margin: '2px 0' }}>
              {tnaKpis.shipmentMtgs} Decisions
            </div>
            <div style={{ fontSize: '11.5px', color: '#4338CA', fontWeight: 600 }}>
              Weekly recovery actions
            </div>
          </div>
        </div>

        {/* Compact Interactive Recharts Chart: Milestone & Risk Distribution */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: '10px',
            border: '1px solid #E2E8F0',
            padding: '14px 18px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
            <div>
              <div style={{ fontSize: '13px', fontWeight: 750, color: '#0F274E' }}>
                T&amp;A Schedule Health &amp; Critical Path Distribution
              </div>
</div>
          </div>

          <div
            style={{ width: '100%', height: '150px' }}
            onDoubleClick={(ev) => openTaDrill(ev)}
            title="Single-click to filter · Double-click to drill down failed/delayed activities by Activity and Job"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 10, right: 15, left: -20, bottom: 0 }}
                onClick={(e: any) => {
                  if (e && (e as any).activePayload && (e as any).activePayload[0]) {
                    const targetKey = (e as any).activePayload[0].payload.key;
                    if (targetKey === 'APPROVED' || targetKey === 'PENDING') {
                      setActiveTab('TNA');
                      setStatusFilter(targetKey);
                    } else if (targetKey === 'CRITICAL' || targetKey === 'AT_RISK') {
                      setActiveTab('RISK_LIST');
                    }
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#64748B', fontSize: 11, fontWeight: 550 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                />
                <YAxis tick={{ fill: '#64748B', fontSize: 10 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip content={<CustomChartTooltip />} cursor={{ fill: 'rgba(2, 132, 199, 0.06)' }} />
                <Bar {...FX_BAR}
                  dataKey="count"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={55}
                >
                  {chartData.map((entry: any, index: number) => (
                    <Cell
                      key={`cell-${index}`}
                      fill={entry.color}
                      stroke={entry.color}
                      strokeWidth={1.5}
                      style={{ cursor: 'pointer' }}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <DrillPopup
          target={drillTarget}
          onClose={() => setDrillTarget(null)}
          onApplyFilter={(f) => {
            setSearch(f.value);
            setActiveTab('RISK_LIST');
          }}
          onShowJobsInTable={(jobs) => {
            if (jobs.length > 0) setSearch(jobs[0].jobNo);
            setActiveTab('RISK_LIST');
          }}
        />

        {/* TAB 1: BULK T&A SCHEDULE */}
        {activeTab === 'TNA' && (
          <div style={{ display: 'grid', gridTemplateColumns: '300px minmax(0, 1fr)', gap: '16px' }}>
            {/* Left Workqueue */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                padding: '14px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                height: 'fit-content',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <div style={{ fontSize: '13px', fontWeight: 800, color: '#0F274E' }}>Planning Workqueue</div>
                <span
                  style={{
                    background: '#F1F5F9',
                    color: '#475569',
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: '10px',
                  }}
                >
                  {filteredQueue.length} jobs
                </span>
              </div>

              <div style={{ position: 'relative', marginBottom: '8px' }}>
                <Search size={13} style={{ position: 'absolute', left: '8px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search Job, Buyer, Style..."
                  style={{
                    width: '100%',
                    height: '30px',
                    padding: '0 8px 0 26px',
                    borderRadius: '6px',
                    border: '1px solid #CBD5E1',
                    fontSize: '11.5px',
                    outline: 'none',
                  }}
                />
              </div>

              <div style={{ display: 'flex', gap: '4px', marginBottom: '10px' }}>
                {(['ALL', 'PENDING', 'APPROVED'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    style={{
                      flex: 1,
                      padding: '4px',
                      fontSize: '11px',
                      fontWeight: statusFilter === st ? 700 : 500,
                      borderRadius: '5px',
                      border: 'none',
                      cursor: 'pointer',
                      background: statusFilter === st ? '#0284C7' : '#F1F5F9',
                      color: statusFilter === st ? '#FFFFFF' : '#475569',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div style={{ maxHeight: '640px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', paddingRight: '2px' }}>
                {filteredQueue.slice(0, QUEUE_SHOWN).map((task) => {
                  const ord = task.order;
                  const styles = ord?.styles || [];
                  const allApproved = styles.length > 0 && styles.every((s: any) => s.sourceMetadata?.planning?.taStatus === 'APPROVED');
                  const earliestOrderCcd = styles.map((s: any) => firstCcd(s)).filter(Boolean).sort()[0] || '—';
                  const ver = styles[0]?.sourceMetadata?.planning?.taVersion || 1;
                  const isSelected = selectedOrderId === ord?.id;

                  return (
                    <button
                      key={task.orderId}
                      onClick={() => ord?.id && selectOrder(ord.id)}
                      style={{
                        width: '100%',
                        padding: '10px',
                        borderRadius: '8px',
                        border: isSelected ? '2px solid #0284C7' : '1px solid #E2E8F0',
                        background: isSelected ? '#F0F9FF' : '#FFFFFF',
                        textAlign: 'left',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 800, color: '#0F274E', fontSize: '12px' }}>
                          {displayJobNo(ord?.jobNo)}
                        </span>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          <span style={{ background: '#F1F5F9', color: '#0284C7', padding: '1px 5px', borderRadius: '4px', fontSize: '10px', fontFamily: 'monospace', fontWeight: 700 }}>
                            v{ver}
                          </span>
                          <span
                            style={{
                              padding: '1px 6px',
                              borderRadius: '10px',
                              fontSize: '9.5px',
                              fontWeight: 700,
                              background: allApproved ? '#ECFDF5' : '#FFFBEB',
                              color: allApproved ? '#065F46' : '#92400E',
                            }}
                          >
                            {allApproved ? 'APPROVED' : 'DRAFT'}
                          </span>
                        </div>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748B', marginTop: '2px' }}>
                        {ord?.buyer?.name} · {styles.map((s: any) => s.styleNo).join(', ')}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: '#94A3B8', marginTop: '4px' }}>
                        <span>{styles.reduce((sum: number, s: any) => sum + Number(s.quantity || 0), 0).toLocaleString()} pcs</span>
                        <span style={{ color: '#0284C7', fontWeight: 600 }}>CCD: {fmtDate(earliestOrderCcd) || '—'}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right Workspace: Order T&A Schedule */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {overloadedSlots.length > 0 && (
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: '8px',
                    background: '#FFFBEB',
                    border: '1px solid #FDE68A',
                    color: '#92400E',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ fontWeight: 700 }}>Capacity Overload Warning ({overloadedSlots.length} slots exceed threshold):</div>
                  <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                    {overloadedSlots.map((sl, i) => (
                      <li key={i}>
                        {sl.section} — {sl.month} Slot {sl.slot}: {sl.loadPct}% ({Number(sl.demand).toLocaleString()} / {Number(sl.capacity).toLocaleString()})
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {order ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  {/* Order Header & Action Strip */}
                  <div
                    style={{
                      background: '#FFFFFF',
                      borderRadius: '10px',
                      border: '1px solid #E2E8F0',
                      padding: '16px',
                      boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 700, color: '#0284C7', textTransform: 'uppercase' }}>
                          {order.buyer?.name}
                        </div>
                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#0F274E' }}>
                          {displayJobNo(order.jobNo)} 
                        </div>
</div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                        <button
                          type="button"
                          onClick={() => setShowBaselineCompare((v) => !v)}
                          style={{
                            padding: '8px 12px',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 650,
                            border: '1px solid #CBD5E1',
                            background: '#FFFFFF',
                            color: '#475569',
                            cursor: 'pointer',
                          }}
                        >
                          {showBaselineCompare ? 'Hide baseline' : 'Compare baseline'}
                        </button>
                        <button
                          onClick={() => save(false)}
                          disabled={saving}
                          style={{
                            padding: '8px 14px',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            border: '1px solid #0284C7',
                            background: '#F0F9FF',
                            color: '#0284C7',
                            cursor: 'pointer',
                          }}
                        >
                          Save
                        </button>
                        <button
                          onClick={() => save(true)}
                          disabled={saving}
                          style={{
                            padding: '8px 16px',
                            borderRadius: '6px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            border: 'none',
                            background: '#059669',
                            color: '#FFFFFF',
                            cursor: 'pointer',
                          }}
                        >
                          Approve
                        </button>
                      </div>
                    </div>

                    {/* Re-Plan Reason & Capacity Override */}
                    <div
                      style={{
                        marginTop: '12px',
                        paddingTop: '12px',
                        borderTop: '1px solid #F1F5F9',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                        gap: '12px',
                        fontSize: '11.5px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontWeight: 650, color: '#D97706', whiteSpace: 'nowrap' }}>Re-plan Reason (if approved):</span>
                        <input
                          type="text"
                          value={replanReason}
                          onChange={(e) => setReplanReason(e.target.value)}
                          placeholder="Required when changing dates on an approved plan..."
                          style={{
                            flex: 1,
                            padding: '6px 8px',
                            borderRadius: '5px',
                            border: '1px solid #CBD5E1',
                            fontSize: '11.5px',
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', color: '#475569', fontWeight: 600 }}>
                          <input
                            type="checkbox"
                            checked={capacityOverride}
                            onChange={(e) => setCapacityOverride(e.target.checked)}
                          />
                          Allow Capacity Override
                        </label>
                        {capacityOverride && (
                          <input
                            value={overrideReason}
                            onChange={(e) => setOverrideReason(e.target.value)}
                            placeholder="Override reason..."
                            style={{
                              flex: 1,
                              padding: '6px 8px',
                              borderRadius: '5px',
                              border: '1px solid #CBD5E1',
                              fontSize: '11.5px',
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Styles T&A Tables */}
                  {(order.styles || []).map((style: any) => {
                    const p = plans[style.id] || {};
                    const ccd = firstCcd(style) || p.cargoClosingDate;
                    const proc = p.applicableProcesses || {};
                    const outside = p.outsidePlan || {};
                    const actualDates = p.actualDates || {};
                    const tracking = p.activityTracking || {};
                    const baseline = p.baselinePlan || {};
                    const cp = style.criticalPathSummary || {};
                    const totalLeadDays = diffDays(p.orderConfirmDate, p.exFactoryDate);

                    return (
                      <div
                        key={style.id}
                        style={{
                          background: '#FFFFFF',
                          borderRadius: '10px',
                          border: '1px solid #E2E8F0',
                          padding: '16px',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                        }}
                      >
                        {/* Style Header */}
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '10px',
                            borderBottom: '1px solid #E2E8F0',
                            paddingBottom: '12px',
                            marginBottom: '12px',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                              <span style={{ fontSize: '15px', fontWeight: 800, color: '#0F274E' }}>{style.styleNo}</span>
                              <span style={{ background: '#F1F5F9', color: '#475569', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>
                                {Number(style.quantity || 0).toLocaleString()} pcs
                              </span>
                              <span style={{ background: '#F0F9FF', border: '1px solid #BAE6FD', color: '#0284C7', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>
                                CCD: {fmtDate(ccd) || '—'}
                              </span>
                              <span style={{ background: '#EEF2FF', border: '1px solid #C7D2FE', color: '#4338CA', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontFamily: 'monospace', fontWeight: 700 }}>
                                v{p.taVersion || 1} ({p.taStatus || 'DRAFT'})
                              </span>
                              {totalLeadDays !== null && (
                                <span style={{ background: '#F8FAFC', border: '1px solid #E2E8F0', color: '#64748B', padding: '2px 8px', borderRadius: '4px', fontSize: '11px' }}>
                                  Lead Time: {totalLeadDays} days
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: '11px', color: '#64748B', marginTop: '3px' }}>
                              {style.itemDescription}
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', background: '#F8FAFC', padding: '4px 8px', borderRadius: '6px', border: '1px solid #E2E8F0' }}>
                              <span style={{ color: '#64748B' }}>Fabric Req (Kg):</span>
                              <input
                                type="number"
                                value={p.fabricRequiredKg || 0}
                                onWheel={(e) => e.currentTarget.blur()}
                                onChange={(e) => setStyleField(style.id, 'fabricRequiredKg', Number(e.target.value))}
                                style={{ width: '70px', border: 'none', background: 'transparent', fontWeight: 700, fontFamily: 'monospace' }}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={autoCalculate}
                              disabled={saving || p.taStatus === 'APPROVED'}
                              style={{
                                padding: '6px 12px',
                                borderRadius: '6px',
                                border: '1px solid #0284C7',
                                background: '#F0F9FF',
                                color: '#0284C7',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              Calculate from CCD
                            </button>
                          </div>
                        </div>

                        {/* Critical Path Alert */}
                        {p.taStatus && cp.riskLevel && (
                          <div
                            style={{
                              padding: '10px 14px',
                              borderRadius: '8px',
                              marginBottom: '12px',
                              fontSize: '11.5px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              background: cp.riskLevel === 'CRITICAL' ? '#FEF2F2' : cp.riskLevel === 'AT_RISK' ? '#FFFBEB' : '#ECFDF5',
                              border: cp.riskLevel === 'CRITICAL' ? '1px solid #FECACA' : cp.riskLevel === 'AT_RISK' ? '1px solid #FDE68A' : '1px solid #A7F3D0',
                              color: cp.riskLevel === 'CRITICAL' ? '#991B1B' : cp.riskLevel === 'AT_RISK' ? '#92400E' : '#065F46',
                            }}
                          >
                            <div>
                              <b>{String(cp.riskLevel).replace(/_/g, ' ')}</b> · Planned ex-factory {fmtDate(cp.plannedExFactoryDate || p.exFactoryDate) || '—'} · Projected <b>{fmtDate(cp.projectedExFactoryDate || p.exFactoryDate) || '—'}</b>
                            </div>
                            <div style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                              {cp.ccdSlipDays > 0 ? `CCD slip +${cp.ccdSlipDays} days` : 'Within CCD'}
                            </div>
                          </div>
                        )}

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                          {PROCESS_ROWS.filter((row) => row.toggleKey).map((row) => {
                            const key = row.toggleKey as string;
                            const on = Boolean(proc[key]);
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-pressed={on}
                                onClick={() => toggleProcess(style.id, key, !on)}
                                style={{ padding: '4px 10px', borderRadius: '14px', fontSize: '11px', fontWeight: 650, cursor: 'pointer', border: `1px solid ${on ? '#0284C7' : '#CBD5E1'}`, background: on ? '#F0F9FF' : '#FFFFFF', color: on ? '#0284C7' : '#64748B' }}
                              >
                                {row.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* Process Table */}
                        <div style={{ overflowX: 'auto' }}>
                          <table style={{ width: '100%', minWidth: '1050px', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                            <thead>
                              <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#64748B', textAlign: 'left' }}>
                                <th style={{ padding: '6px 8px' }}>Process / Milestone</th>
                                <th style={{ padding: '6px 8px' }}>Section</th>
                                <th style={{ padding: '6px 8px' }}>Slot Load · Heatmap</th>
                                <th style={{ padding: '6px 8px' }}>Planned Start</th>
                                <th style={{ padding: '6px 8px' }}>Planned Finish</th>
                                {showBaselineCompare && <th style={{ padding: '6px 8px', color: '#4338CA' }}>Baseline v1</th>}
                                <th style={{ padding: '6px 8px', color: '#059669' }}>Actual Finish Date</th>
                                <th style={{ padding: '6px 8px' }}>Variance</th>
                                <th style={{ padding: '6px 8px' }}>Status</th>
                                <th style={{ padding: '6px 8px' }}>Delay / Failure Reason</th>
                                <th style={{ padding: '6px 8px' }}>In-house / Outside</th>
                              </tr>
                            </thead>
                            <tbody>
                              {PROCESS_ROWS.map((r, idx) => {
                                const applicable = r.toggleKey ? Boolean(proc[r.toggleKey]) : true;
                                if (!applicable) return null;

                                const startVal = p[r.startField] || '';
                                const endVal = p[r.endField] || '';
                                const isSingleDate = r.startField === r.endField;
                                const outCfg = outside[r.key] || { outside: false, vendor: '' };
                                const actualEnd = tracking[r.key]?.actualFinish || actualDates[r.endField] || '';
                                const variance = endVal && actualEnd ? diffDays(endVal, actualEnd) : null;
                                const rowStatus =
                                  tracking[r.key]?.status ||
                                  (actualEnd ? (variance !== null && variance > 0 ? 'DELAYED' : 'DONE') : 'PENDING');
                                const delayReason = tracking[r.key]?.delayReason || '';
                                const baselineVal = baseline[r.endField] || '—';

                                return (
                                  <tr key={r.key} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                    <td style={{ padding: '6px 8px', fontWeight: 650, color: '#0F274E' }}>
                                      {r.label.replace(' *', '')}
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      <span style={{ background: '#F1F5F9', color: '#475569', padding: '1px 6px', borderRadius: '4px', fontSize: '10px' }}>
                                        {r.section}
                                      </span>
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      {(() => {
                                        const ld = slotLoad(heat, r.section, startVal);
                                        if (!ld) return <span style={{ color: '#94A3B8' }}>—</span>;
                                        const col = ld.loadPct > 100 ? '#DC2626' : ld.loadPct > heatLimit ? '#D97706' : '#059669';
                                        return (
                                          <div style={{ minWidth: 120 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px' }}>
                                              <span>Slot {ld.slotNo}</span>
                                              <b style={{ color: col }}>{ld.loadPct}%</b>
                                            </div>
                                            <div style={{ height: 4, borderRadius: 2, background: '#E2E8F0', overflow: 'hidden', margin: '2px 0' }}>
                                              <div style={{ width: `${Math.min(100, ld.loadPct)}%`, height: '100%', background: col }} />
                                            </div>
                                          </div>
                                        );
                                      })()}
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      <input
                                        type="date"
                                        value={startVal}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          setStyleField(style.id, r.startField, val);
                                          if (isSingleDate) setStyleField(style.id, r.endField, val);
                                        }}
                                        style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px' }}
                                      />
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      {isSingleDate ? (
                                        <span style={{ fontFamily: 'monospace', color: '#64748B' }}>{startVal || '—'}</span>
                                      ) : (
                                        <input
                                          type="date"
                                          value={endVal}
                                          onChange={(e) => setStyleField(style.id, r.endField, e.target.value)}
                                          style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px' }}
                                        />
                                      )}
                                    </td>
                                    {showBaselineCompare && (
                                      <td style={{ padding: '6px 8px', fontFamily: 'monospace', color: '#4338CA', fontSize: '11px' }}>
                                        {baselineVal}
                                      </td>
                                    )}
                                    <td style={{ padding: '6px 8px' }}>
                                      <input
                                        type="date"
                                        value={actualEnd}
                                        onChange={(e) => setActualDate(style.id, r.endField, r.key, e.target.value)}
                                        style={{ padding: '3px 6px', borderRadius: '4px', border: '1px solid #A7F3D0', background: '#F0FDF4', fontSize: '11px' }}
                                      />
                                    </td>
                                    <td style={{ padding: '6px 8px', fontFamily: 'monospace' }}>
                                      {variance !== null ? (
                                        <span
                                          style={{
                                            padding: '1px 6px',
                                            borderRadius: '4px',
                                            fontSize: '10px',
                                            fontWeight: 700,
                                            background: variance > 0 ? '#FEE2E2' : variance < 0 ? '#ECFDF5' : '#F1F5F9',
                                            color: variance > 0 ? '#DC2626' : variance < 0 ? '#059669' : '#475569',
                                          }}
                                        >
                                          {variance > 0 ? `+${variance}d Late` : variance < 0 ? `${variance}d Early` : 'On Time'}
                                        </span>
                                      ) : (
                                        <span style={{ color: '#94A3B8' }}>—</span>
                                      )}
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      <select
                                        value={rowStatus}
                                        onChange={(e) => setActivityTracking(style.id, r.key, 'status', e.target.value)}
                                        style={{
                                          padding: '2px 4px',
                                          borderRadius: '4px',
                                          fontSize: '10.5px',
                                          fontWeight: 700,
                                          border: '1px solid #CBD5E1',
                                          background: rowStatus === 'DONE' ? '#ECFDF5' : rowStatus === 'DELAYED' ? '#FFFBEB' : '#FFFFFF',
                                          color: rowStatus === 'DONE' ? '#065F46' : rowStatus === 'DELAYED' ? '#92400E' : '#0F274E',
                                        }}
                                      >
                                        <option value="PENDING">PENDING</option>
                                        <option value="IN_PROGRESS">IN PROGRESS</option>
                                        <option value="DONE">DONE</option>
                                        <option value="DELAYED">DELAYED</option>
                                        <option value="FAILED">FAILED</option>
                                      </select>
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      <input
                                        type="text"
                                        value={delayReason}
                                        onChange={(e) => setActivityTracking(style.id, r.key, 'delayReason', e.target.value)}
                                        placeholder=""
                                        aria-label="Delay reason"
                                        style={{ width: '130px', padding: '3px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px' }}
                                      />
                                    </td>
                                    <td style={{ padding: '6px 8px' }}>
                                      {r.canOutside ? (
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '10.5px', color: '#475569' }}>
                                          <input
                                            type="checkbox"
                                            checked={Boolean(outCfg.outside)}
                                            onChange={(e) => updateOutside(style.id, r.key, { outside: e.target.checked })}
                                          />
                                          Outside
                                          {outCfg.outside && (
                                            <input
                                              type="text"
                                              aria-label="Vendor"
                                              placeholder="Vendor"
                                              value={outCfg.vendor || ''}
                                              onChange={(e) => updateOutside(style.id, r.key, { vendor: e.target.value })}
                                              style={{ width: '100px', padding: '3px 6px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '11px' }}
                                            />
                                          )}
                                        </label>
                                      ) : (
                                        <span style={{ fontSize: '10px', color: '#94A3B8' }}>In-house</span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  style={{
                    background: '#FFFFFF',
                    borderRadius: '10px',
                    border: '1px solid #E2E8F0',
                    padding: '30px',
                    textAlign: 'center',
                    color: '#64748B',
                    fontSize: '13px',
                  }}
                >
                  Select an order from the Planning Workqueue to view, calculate or approve its T&amp;A plan.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: CRITICAL PATH RISKS */}
        {activeTab === 'RISK_LIST' && (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              padding: '16px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F274E', marginBottom: '8px' }}>
              Critical Path &amp; Shipment-Risk Alert List
            </div>
            <DataGrid
              storageKey="ta-critical-path-risks"
              exportName="ta-critical-path-risks"
              rows={riskList}
              rowKey={(item: any) => String(item.styleId || `${item.jobNo}-${item.styleNo}`)}
              frozenColumns={2}
              emptyText="No critical path risks identified"
              columns={[
                {
                  key: 'jobNo',
                  header: 'Job No',
                  width: 115,
                  value: (item: any) => item.jobNo,
                  render: (item: any) => <strong style={{ color: '#0284C7' }}>Job #{item.jobNo}</strong>,
                },
                {
                  key: 'buyerStyle',
                  header: 'Buyer / Style',
                  width: 170,
                  value: (item: any) => `${item.buyer} ${item.styleNo}`,
                  render: (item: any) => (
                    <div>
                      <strong>{item.buyer}</strong>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>{item.styleNo}</div>
                    </div>
                  ),
                },
                {
                  key: 'orderQty',
                  header: 'Order Qty (pcs)',
                  width: 130,
                  numeric: true,
                  total: true,
                  unit: 'pcs',
                  value: (item: any) => Number(item.orderQty || 0),
                },
                {
                  key: 'plannedExFactoryDate',
                  header: 'Planned Ex-Factory',
                  width: 140,
                  value: (item: any) => item.plannedExFactoryDate,
                  render: (item: any) => fmtDate(item.plannedExFactoryDate),
                },
                {
                  key: 'projectedExFactoryDate',
                  header: 'Projected Ex-Factory',
                  width: 145,
                  value: (item: any) => item.projectedExFactoryDate,
                  render: (item: any) => (
                    <strong style={{ color: '#DC2626' }}>{fmtDate(item.projectedExFactoryDate)}</strong>
                  ),
                },
                {
                  key: 'ccd',
                  header: 'Earliest CCD',
                  width: 155,
                  value: (item: any) => item.ccd,
                  render: (item: any) => (
                    <span>
                      <strong style={{ color: '#0284C7' }}>{fmtDate(item.ccd)}</strong>
                      {item.ccdSlipDays > 0 && (
                        <span style={{ marginLeft: '4px', color: '#DC2626', fontSize: '10.5px', fontWeight: 700 }}>
                          (+{item.ccdSlipDays}d Slip)
                        </span>
                      )}
                    </span>
                  ),
                },
                {
                  key: 'riskLevel',
                  header: 'Risk Status',
                  width: 120,
                  value: (item: any) => item.riskLevel,
                  render: (item: any) => (
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: '10px',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        background: item.riskLevel === 'CRITICAL' ? '#FEF2F2' : '#FFFBEB',
                        color: item.riskLevel === 'CRITICAL' ? '#DC2626' : '#D97706',
                      }}
                    >
                      {item.riskLevel}
                    </span>
                  ),
                },
                {
                  key: 'action',
                  header: 'Action',
                  width: 115,
                  filterable: false,
                  render: (item: any) => (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTab('TNA');
                        selectOrder(item.orderId || item.jobNo);
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '5px',
                        border: '1px solid #0284C7',
                        background: '#F0F9FF',
                        color: '#0284C7',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Open T&amp;A
                    </button>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* TAB 3: FABRIC & TRIMS FOLLOW-UP */}
        {activeTab === 'FABRIC_TRIMS' && (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              padding: '16px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F274E', marginBottom: '8px' }}>
              Weekly Fabric &amp; Trims Due vs Received Follow-up
            </div>
            <DataGrid
              storageKey="ta-fabric-trims-followup"
              exportName="ta-fabric-trims-followup"
              rows={fabricTrimsList}
              rowKey={(ft: any) => String(ft.styleId || `${ft.jobNo}-${ft.styleNo}`)}
              frozenColumns={2}
              emptyText="No fabric & trims follow-up rows"
              columns={[
                {
                  key: 'jobNo',
                  header: 'Job No',
                  width: 115,
                  value: (ft: any) => ft.jobNo,
                  render: (ft: any) => <strong style={{ color: '#0284C7' }}>Job #{ft.jobNo}</strong>,
                },
                {
                  key: 'buyerStyle',
                  header: 'Buyer / Style',
                  width: 170,
                  value: (ft: any) => `${ft.buyer} ${ft.styleNo}`,
                  render: (ft: any) => (
                    <div>
                      <strong>{ft.buyer}</strong>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>{ft.styleNo}</div>
                    </div>
                  ),
                },
                {
                  key: 'fabricDueDate',
                  header: 'Fabric Due Date',
                  width: 130,
                  value: (ft: any) => ft.fabricDueDate || '—',
                  render: (ft: any) => fmtDate(ft.fabricDueDate),
                },
                {
                  key: 'fabricRequiredKg',
                  header: 'Fabric Req (kg)',
                  width: 125,
                  numeric: true,
                  total: true,
                  unit: 'kg',
                  value: (ft: any) => Number(ft.fabricRequiredKg || 0),
                },
                {
                  key: 'fabricReceivedKg',
                  header: 'Fabric Recv (kg)',
                  width: 125,
                  numeric: true,
                  total: true,
                  unit: 'kg',
                  value: (ft: any) => Number(ft.fabricReceivedKg || 0),
                },
                {
                  key: 'fabricBalanceKg',
                  header: 'Fabric Bal (kg)',
                  width: 125,
                  numeric: true,
                  total: true,
                  unit: 'kg',
                  value: (ft: any) => Number(ft.fabricBalanceKg || 0),
                },
                {
                  key: 'fabricStatus',
                  header: 'Fabric Status',
                  width: 120,
                  value: (ft: any) => ft.fabricStatus,
                  render: (ft: any) => (
                    <span
                      style={{
                        padding: '3px 8px',
                        borderRadius: '10px',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        background: ft.fabricStatus === 'IN_HOUSE' ? '#ECFDF5' : '#FFFBEB',
                        color: ft.fabricStatus === 'IN_HOUSE' ? '#059669' : '#D97706',
                      }}
                    >
                      {ft.fabricStatus}
                    </span>
                  ),
                },
                {
                  key: 'trimsDueDate',
                  header: 'Trims Readiness',
                  width: 155,
                  value: (ft: any) => ft.trimsDueDate || '—',
                  render: (ft: any) => (
                    <div style={{ fontSize: '11px' }}>
                      <div style={{ color: '#0284C7', fontWeight: 600 }}>Due: {fmtDate(ft.trimsDueDate)}</div>
                      <div>{(ft.trimsItems || []).length} items monitored</div>
                    </div>
                  ),
                },
                {
                  key: 'action',
                  header: 'Action',
                  width: 125,
                  filterable: false,
                  render: (ft: any) => (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingFabTrims({ ...ft });
                      }}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '5px',
                        border: '1px solid #0284C7',
                        background: '#F0F9FF',
                        color: '#0284C7',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Update Tracker
                    </button>
                  ),
                },
              ]}
            />
          </div>
        )}

        {/* TAB 4: SAMPLE PLANNING & QUOTA */}
        {activeTab === 'SAMPLE_PLAN' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '16px' }}>
            {/* Buyer Monthly Quota */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                padding: '16px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F274E', marginBottom: '8px' }}>
                Monthly Sample Quota
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#64748B', textAlign: 'left' }}>
                    <th style={{ padding: '6px' }}>Buyer</th>
                    <th style={{ padding: '6px' }}>Sample Styles</th>
                  </tr>
                </thead>
                <tbody>
                  {buyerQuota.map((bq: any) => (
                    <tr key={bq.buyer} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '6px', fontWeight: 700, color: '#0F274E' }}>{bq.buyer}</td>
                      <td style={{ padding: '6px', color: '#0284C7', fontWeight: 650 }}>
                        {bq.sampleUsedStyles}/{bq.sampleQuotaStyles} Styles
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Sample Dispatch Tracker */}
            <div
              style={{
                background: '#FFFFFF',
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                padding: '16px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#0F274E', marginBottom: '8px' }}>
                Sample TNA &amp; Courier Dispatch
                <button
                  type="button"
                  onClick={() => setEditingSample({ jobNo: order?.jobNo || '', styleNo: order?.styles?.[0]?.styleNo || '', styleId: order?.styles?.length === 1 ? order.styles[0].id : undefined, sampleType: '', sampleQty: '', targetDispatchDate: '', actualDispatchDate: '' })}
                  style={{ float: 'right', padding: '4px 10px', borderRadius: '5px', border: 'none', background: '#0284C7', color: '#FFFFFF', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                >
                  Add sample
                </button>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11.5px' }}>
                <thead>
                  <tr style={{ borderBottom: '2px solid #E2E8F0', color: '#64748B', textAlign: 'left' }}>
                    <th style={{ padding: '6px' }}>Job / Style</th>
                    <th style={{ padding: '6px' }}>Sample Type</th>
                    <th style={{ padding: '6px' }}>Dispatch</th>
                    <th style={{ padding: '6px', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {samplePlanningList.map((sp: any, idx: number) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '6px' }}>
                        <div style={{ fontWeight: 700, color: '#0284C7' }}>Job #{sp.jobNo}</div>
                        <div style={{ fontSize: '10.5px', color: '#64748B' }}>{sp.styleNo} · {sp.buyer}</div>
                      </td>
                      <td style={{ padding: '6px' }}>
                        <div>{sp.sampleType}</div>
                        <div style={{ fontSize: '10px', color: '#94A3B8' }}>{sp.sampleQty} pcs</div>
                      </td>
                      <td style={{ padding: '6px', fontSize: '11px' }}>
                        <div style={{ color: '#0284C7', fontWeight: 600 }}>Plan: {fmtDate(sp.targetDispatchDate) || '—'}</div>
                        <div style={{ color: sp.actualDispatchDate ? '#059669' : '#D97706', fontSize: '10px' }}>
                          Act: {fmtDate(sp.actualDispatchDate) || 'Pending'}
                        </div>
                      </td>
                      <td style={{ padding: '6px', textAlign: 'right' }}>
                        <button
                          onClick={() => setEditingSample({ ...sp })}
                          style={{
                            padding: '3px 8px',
                            borderRadius: '4px',
                            border: '1px solid #0284C7',
                            background: '#F0F9FF',
                            color: '#0284C7',
                            fontSize: '10.5px',
                            cursor: 'pointer',
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: SHIPMENT MEETINGS */}
        {activeTab === 'SHIPMENT_MTG' && (
          <div
            style={{
              background: '#FFFFFF',
              borderRadius: '10px',
              border: '1px solid #E2E8F0',
              padding: '16px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div>
                <div style={{ fontSize: '14px', fontWeight: 800, color: '#0F274E' }}>
                  Weekly Shipment Meeting Decisions &amp; Action Items
                </div>
</div>
              <button
                onClick={() =>
                  setEditingMeeting({
                    meetingDate: new Date().toISOString().slice(0, 10),
                    styleId: order?.styles?.length === 1 ? order.styles[0].id : undefined,
                    jobNo: order?.jobNo || '',
                    styleNo: order?.styles?.[0]?.styleNo || '',
                    bottleneck: '',
                    decision: '',
                    revisedCommitmentDate: '',
                    actionItems: [],
                  })
                }
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  border: 'none',
                  background: '#0284C7',
                  color: '#FFFFFF',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                + Record Meeting
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {shipmentMeetings.map((m: any) => (
                <div
                  key={m.id}
                  style={{
                    background: '#F8FAFC',
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    padding: '14px',
                    fontSize: '12px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #E2E8F0', paddingBottom: '8px', marginBottom: '8px' }}>
                    <div style={{ fontWeight: 800, color: '#0F274E' }}>
                      {fmtDate(m.meetingDate)} · Job #{m.jobNo} · Style {m.styleNo} ({m.buyer})
                    </div>
                    <div style={{ color: '#0284C7', fontWeight: 650 }}>
                      Revised Commitment: {fmtDate(m.revisedCommitmentDate) || '—'}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '6px' }}>
                    <div style={{ background: '#FEF2F2', padding: '8px 10px', borderRadius: '6px', border: '1px solid #FECACA' }}>
                      <div style={{ color: '#DC2626', fontWeight: 700, fontSize: '11px' }}>Bottleneck:</div>
                      <div style={{ color: '#1E293B' }}>{m.bottleneck}</div>
                    </div>
                    <div style={{ background: '#ECFDF5', padding: '8px 10px', borderRadius: '6px', border: '1px solid #A7F3D0' }}>
                      <div style={{ color: '#059669', fontWeight: 700, fontSize: '11px' }}>Management Decision:</div>
                      <div style={{ color: '#1E293B' }}>{m.decision}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* MODAL: Update Fabric Trims */}
        {editingFabTrims && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              background: 'rgba(15, 23, 42, 0.45)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '460px',
                background: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '20px',
                fontSize: '12px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F274E', marginBottom: '12px' }}>
                Update Fabric &amp; Trims — Job #{editingFabTrims.jobNo}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '3px' }}>Fabric Required Kg</label>
                  <input
                    type="number"
                    value={editingFabTrims.fabricRequiredKg || 0}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setEditingFabTrims({ ...editingFabTrims, fabricRequiredKg: Number(e.target.value) })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '3px' }}>Fabric Received Kg</label>
                  <input
                    type="number"
                    value={editingFabTrims.fabricReceivedKg || 0}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setEditingFabTrims({ ...editingFabTrims, fabricReceivedKg: Number(e.target.value) })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '3px' }}>Follow-up Note</label>
                  <input
                    type="text"
                    value={editingFabTrims.remarks || ''}
                    onChange={(e) => setEditingFabTrims({ ...editingFabTrims, remarks: e.target.value })}
                    style={{ width: '100%', padding: '6px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
                <button
                  onClick={() => setEditingFabTrims(null)}
                  style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  onClick={saveFabricTrimsModal}
                  style={{ padding: '6px 14px', borderRadius: '5px', border: 'none', background: '#0284C7', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
                >
                  Save Follow-up
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: Sample Planning */}
        {editingSample && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              background: 'rgba(15, 23, 42, 0.45)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '480px',
                background: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '20px',
                fontSize: '12px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F274E', marginBottom: '12px' }}>
                Sample TNA &amp; Dispatch Entry
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Job No.</label>
                  <input
                    type="text"
                    value={editingSample.jobNo}
                    onChange={(e) => setEditingSample({ ...editingSample, jobNo: e.target.value, styleId: undefined, styleNo: '' })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Sample Type</label>
                  <input
                    type="text"
                    value={editingSample.sampleType}
                    onChange={(e) => setEditingSample({ ...editingSample, sampleType: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Style No.</label>
                  <input
                    type="text"
                    aria-label="Style No."
                    value={editingSample.styleNo ?? ''}
                    onChange={(e) => setEditingSample({ ...editingSample, styleNo: e.target.value, styleId: undefined })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Qty (pcs)</label>
                  <input
                    type="number"
                    aria-label="Qty (pcs)"
                    value={editingSample.sampleQty ?? ''}
                    onChange={(e) => setEditingSample({ ...editingSample, sampleQty: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Planned Dispatch Date</label>
                  <input
                    type="date"
                    value={editingSample.targetDispatchDate || ''}
                    onChange={(e) => setEditingSample({ ...editingSample, targetDispatchDate: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Actual Dispatch Date</label>
                  <input
                    type="date"
                    value={editingSample.actualDispatchDate || ''}
                    onChange={(e) => setEditingSample({ ...editingSample, actualDispatchDate: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
                <button
                  onClick={() => setEditingSample(null)}
                  style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  onClick={saveSampleModal}
                  style={{ padding: '6px 14px', borderRadius: '5px', border: 'none', background: '#0284C7', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
                >
                  Save Sample
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: Shipment Meeting */}
        {editingMeeting && (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 50,
              background: 'rgba(15, 23, 42, 0.45)',
              backdropFilter: 'blur(3px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '480px',
                background: '#FFFFFF',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                padding: '20px',
                fontSize: '12px',
              }}
            >
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0F274E', marginBottom: '12px' }}>
                Record Shipment Meeting Decision
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Meeting Date</label>
                    <input
                      type="date"
                      value={editingMeeting.meetingDate}
                      onChange={(e) => setEditingMeeting({ ...editingMeeting, meetingDate: e.target.value })}
                      style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Job No.</label>
                    <input
                      type="text"
                      value={editingMeeting.jobNo}
                      onChange={(e) => setEditingMeeting({ ...editingMeeting, jobNo: e.target.value, styleId: undefined, styleNo: '' })}
                      style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                    />
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <div>
                    <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Style No.</label>
                    <input
                      type="text"
                      aria-label="Style No."
                      value={editingMeeting.styleNo ?? ''}
                      onChange={(e) => setEditingMeeting({ ...editingMeeting, styleNo: e.target.value, styleId: undefined })}
                      style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Revised Date</label>
                    <input
                      type="date"
                      aria-label="Revised Date"
                      value={editingMeeting.revisedCommitmentDate ?? ''}
                      onChange={(e) => setEditingMeeting({ ...editingMeeting, revisedCommitmentDate: e.target.value })}
                      style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                    />
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Identified Bottleneck</label>
                  <input
                    type="text"
                    value={editingMeeting.bottleneck}
                    onChange={(e) => setEditingMeeting({ ...editingMeeting, bottleneck: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', color: '#64748B', marginBottom: '2px' }}>Management Decision</label>
                  <textarea
                    rows={2}
                    value={editingMeeting.decision}
                    onChange={(e) => setEditingMeeting({ ...editingMeeting, decision: e.target.value })}
                    style={{ width: '100%', padding: '5px 8px', borderRadius: '5px', border: '1px solid #CBD5E1' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' }}>
                <button
                  onClick={() => setEditingMeeting(null)}
                  style={{ padding: '6px 12px', borderRadius: '5px', border: '1px solid #CBD5E1', background: '#FFFFFF', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  onClick={saveMeetingModal}
                  style={{ padding: '6px 14px', borderRadius: '5px', border: 'none', background: '#0284C7', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
                >
                  Save Decision
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Shell>
  );
}
