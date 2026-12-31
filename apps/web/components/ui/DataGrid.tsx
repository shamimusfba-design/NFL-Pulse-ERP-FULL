'use client';
/**
 * NOS DataGrid — the one table used across the app (docs/UX-STANDARD.md).
 *
 * Frozen header row, frozen Job/Style columns, Excel-style column filters,
 * Group By with subtotals, a totals row, column chooser, density, saved views,
 * row selection with a bulk action bar and CSV export.
 *
 * The page is the ONLY vertical scroll. The table is as tall as its rows; its header
 * row rests under the top bar and its totals row, with the one sideways scrollbar,
 * rests at the bottom of the screen. Never give the table a height or a vertical
 * scroll of its own: a wheel then sticks between the two scrolls.
 */
import { ArrowUp, Bookmark, ChevronDown, ChevronUp, Columns3, Download, Filter, Group, MoveHorizontal, Printer, Rows3, Rows4, X } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { displayJobNo } from '../../lib/display';
import { dateOrder, fmtDate } from '../../lib/format';
import { label } from '../../lib/labels';
import { Quick, quickCount, quickRows } from '../../lib/quick';
import { QuickFilters } from './QuickFilters';
import { FilterSlot } from './FilterRow';
import { paperRoom } from '../print/page-facts';
import type { PaperCell, PaperTable } from '../print/TablePrint';
import './datagrid.css';

const GridPrint = dynamic(() => import('../print/GridPrint'), { ssr: false });

export type Align = 'left' | 'right' | 'center';

export type GridColumn<T> = {
  key: string;
  header: string;
  /** value used for filtering, grouping, sorting and export */
  value?: (row: T) => string | number | null | undefined;
  /** what to sort by when the shown text has another order, such as a week after New Year */
  order?: (row: T) => string | number | null | undefined;
  /** heading above this column and its neighbours with the same one, as in the factory's own sheets: "Dyeing" over "Send date" */
  band?: string;
  /** what the cell shows; defaults to value() */
  render?: (row: T) => React.ReactNode;
  width?: number;
  /** kept for older columns: every cell is centred */
  align?: Align;
  /** column of numbers: digits of one width, can be totalled */
  numeric?: boolean;
  /** show a sum of this column in the totals row */
  total?: boolean;
  /** a total that is not a sum, for example a percentage: worked out from the rows that are shown */
  totalOf?: (rows: T[]) => React.ReactNode;
  /** decimals for the total */
  decimals?: number;
  /** unit appended in the totals row, e.g. "t", "kg", "pcs" */
  unit?: string;
  /** off = no filter dropdown on this column */
  filterable?: boolean;
  /** hidden until the user turns it on in the column chooser */
  hiddenByDefault?: boolean;
};

/** One row per job (or other key) with a small arrow that opens its own rows below it. Filters, sorting and export work on the rows inside. */
export type GridFold<T> = {
  keyOf: (row: T) => string;
  /** what the folded rows are, for the row count: "jobs" */
  name: string;
  /** column that carries the arrow */
  arrow: string;
  /** columns said once, on the folded row, and not repeated below it */
  once: string[];
  /** what the other columns of the folded row show */
  cells?: Record<string, (rows: T[]) => React.ReactNode>;
  onClick?: (rows: T[]) => void;
  /** the rows inside are shown until the arrow closes them */
  open?: boolean;
};
/** Grouping chosen by buttons of the page itself, in place of the Group tool. */
export type GridGroup<T> = {
  /** the column to group by; '' for none */
  by: string;
  /** what stands beside the name of a group, such as "2 jobs, 3 items" */
  say?: (rows: T[]) => React.ReactNode;
  /** newest or last first */
  desc?: boolean;
  /** only the first group is open at first */
  closed?: boolean;
};
type Line<T> = { fold: string; rows: T[] } | { row: T; inGroup?: boolean } | { group: string; rows: T[] } | { subtotal: string; rows: T[] };

export type DataGridProps<T> = {
  columns: GridColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** columns frozen on the left — usually Job and Style */
  frozenColumns?: number;
  onRowClick?: (row: T) => void;
  selectedRowKey?: string | null;
  /** turn on tick boxes and the bulk action bar */
  selectable?: boolean;
  bulkActions?: (selected: T[]) => React.ReactNode;
  /** tells the page which rows are ticked, for a button outside the list */
  onSelect?: (selected: T[]) => void;
  /** keeps saved views, column choice and density per user; unique per page */
  storageKey?: string;
  /** null: the page has its own Excel button */
  exportName?: string | null;
  emptyText?: string;
  /** same thing under the name some pages use */
  emptyMessage?: string;
  /** extra controls shown on the toolbar's left */
  toolbarLeft?: React.ReactNode;
  /** a button of the page beside Excel, such as its own print */
  toolbarRight?: React.ReactNode;
  loading?: boolean;
  fold?: GridFold<T>;
  group?: GridGroup<T>;
  /** one-click filters above the table: 3 to 7, the most urgent first */
  quick?: Quick<T>[];
  /** The figures of the list, above the buttons and the filters */
  top?: React.ReactNode;
  /** what the list shows while no button is picked, when `rows` also holds finished work for one of the buttons */
  quickBase?: (row: T) => boolean;
  /** the button that is on when the page opens */
  quickStart?: string;
  /** the button that is on, when the page also needs it (useCross) */
  pick?: string;
  onPick?: (key: string) => void;
  /** told when a filter in a heading changes: the question it asks of a row, or null */
  onFilter?: (test: ((row: T) => boolean) | null) => void;
  /** what is chosen in the charts, each with a cross to take it off */
  chips?: { text: string; onClear: () => void }[];
};

type ColFilter = { picked: Set<string> };
type SortState = { key: string; dir: 'asc' | 'desc' } | null;
type SavedView = { name: string; filters: Record<string, string[]>; sort: SortState; groupBy: string | null; hidden: string[]; density: 'compact' | 'comfortable'; order?: string[]; quick?: string };

const txt = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
/** Dates by the calendar, everything else by its text. */
const byText = (a: string, b: string) => { const x = dateOrder(a), y = dateOrder(b); return x !== null && y !== null ? x - y : a.localeCompare(b, undefined, { numeric: true }); };
/** Said alone, a header that stands under several bands needs its band: "Dyeing: Send date". */
const nameOf = (c: { header: string; named?: string }) => c.named || c.header;
const DEFAULT_COL_W = 130;
/** A job number and a buyer's name are read whole on every page. */
const MIN_W: Record<string, number> = { job: 146, jobNo: 146, buyer: 128 };
const WINDOW_FROM = 150;   // below this, draw every row
const OVERSCAN = 14;       // rows kept ready above and below the screen
const STEP = 6;            // the drawn part moves on by this many rows, not at every pixel
const WIDE_FROM = 30;      // from this many columns on, only the columns in sight are drawn too
/** 42480 → "42,480"; 3.5942 → "3.59". Text and codes stay as they are. */
const shownValue = (c: { numeric?: boolean; decimals?: number }, v: unknown): string => {
  if (!c.numeric || !/^-?\d+(\.\d+)?$/.test(txt(v))) return txt(v);
  return Number(v).toLocaleString('en-US', { maximumFractionDigits: c.decimals ?? 2 });
};
const fmtN = (n: number, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

export function DataGrid<T>({
  columns: given, rows: every, rowKey, frozenColumns = 0,
  onRowClick, selectedRowKey, selectable = false, bulkActions, onSelect,
  storageKey, exportName = 'export', emptyText, emptyMessage,
  toolbarLeft, toolbarRight, loading = false, fold, group, top, quick, quickBase, quickStart = '', pick: pickNow, onPick, onFilter, chips,
}: DataGridProps<T>) {
  const emptyLabel = emptyText ?? emptyMessage ?? 'No rows match the current filters.';
  const columns = useMemo(() => {
    const times = new Map<string, number>();
    for (const c of given) times.set(c.header, (times.get(c.header) || 0) + 1);
    return given.map((c): GridColumn<T> & { named?: string } => { const header = label(c.header), band = c.band && label(c.band); return header === c.header && !band ? c : { ...c, header, band, named: band && times.get(c.header)! > 1 ? `${band}: ${header}` : undefined }; });
  }, [given]);
  const [filters, setFilters] = useState<Record<string, ColFilter>>({});
  const [ownPick, setOwnPick] = useState(quickStart), pick = pickNow ?? ownPick, setPick = onPick ?? setOwnPick;
  const [sort, setSort] = useState<SortState>(null);
  const [ownGroup, setGroupBy] = useState<string | null>(null), groupBy = group ? group.by || null : ownGroup;
  const [hidden, setHidden] = useState<Set<string>>(() => new Set(columns.filter(c => c.hiddenByDefault).map(c => c.key)));
  const [density, setDensity] = useState<'compact' | 'comfortable'>('comfortable');
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const [views, setViews] = useState<SavedView[]>([]);
  const boxRef = useRef<HTMLDivElement>(null), headRef = useRef<HTMLDivElement>(null), scrollerRef = useRef<HTMLDivElement>(null), footRef = useRef<HTMLDivElement>(null), barRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(0);

  /* ---- per-user settings (server-backed later; the browser for now) ---- */
  useEffect(() => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(`nos-grid-${storageKey}`);
      if (raw) {
        const s = JSON.parse(raw);
        if (Array.isArray(s.hidden)) setHidden(new Set(s.hidden));
        if (s.density) setDensity(s.density);
        if (Array.isArray(s.views)) setViews(s.views);
        if (s.widths) setWidths(s.widths);
        if (Array.isArray(s.order)) setOrder(s.order);
      }
    } catch { /* first run */ }
  }, [storageKey]);

  const persist = useCallback((patch: Record<string, unknown>) => {
    if (!storageKey) return;
    try {
      const raw = localStorage.getItem(`nos-grid-${storageKey}`);
      const cur = raw ? JSON.parse(raw) : {};
      localStorage.setItem(`nos-grid-${storageKey}`, JSON.stringify({ ...cur, ...patch }));
    } catch { /* storage off */ }
  }, [storageKey]);

  // The frozen columns (Buyer, Job) keep their place; the others stand in the user's own order, new ones at the end.
  const ordered = useMemo(() => {
    if (!order.length) return columns;
    const at = new Map(order.map((k, i) => [k, i])), rest = columns.slice(frozenColumns);
    return [...columns.slice(0, frozenColumns), ...rest.map((c, i) => ({ c, i: at.get(c.key) ?? 1000 + i })).sort((a, b) => a.i - b.i).map(x => x.c)];
  }, [columns, order, frozenColumns]);
  const visibleCols = useMemo(() => ordered.filter(c => !hidden.has(c.key)), [ordered, hidden]);
  const move = (key: string, by: -1 | 1) => {
    const keys = ordered.slice(frozenColumns).map(c => c.key), i = keys.indexOf(key), j = i + by;
    if (i < 0 || j < 0 || j >= keys.length) return;
    [keys[i], keys[j]] = [keys[j], keys[i]];
    setOrder(keys); persist({ order: keys });
  };
  const valueOf = useCallback((c: GridColumn<T>, r: T) => { const v = c.value ? c.value(r) : (r as Record<string, unknown>)[c.key]; return v && typeof v === 'string' && (c.key === 'jobNo' || c.key === 'job') ? displayJobNo(v) : v; }, []);

  /* ---- filtering: a column's own options are counted on the rows the OTHER filters leave ---- */
  const cut = useCallback((list: T[], skipKey: string | null) => {
    const active = Object.entries(filters).filter(([k, f]) => k !== skipKey && f.picked.size > 0);
    if (!active.length) return list;
    return list.filter(r => active.every(([k, f]) => {
      const col = columns.find(c => c.key === k);
      return col ? f.picked.has(txt(valueOf(col, r)) || '—') : true;
    }));
  }, [filters, columns, valueOf]);
  const tell = useRef({ cut, onFilter }); tell.current = { cut, onFilter };
  useEffect(() => { tell.current.onFilter?.(Object.values(filters).some(f => f.picked.size) ? (r) => tell.current.cut([r], null).length > 0 : null); }, [filters]);
  useEffect(() => () => tell.current.onFilter?.(null), []); // another list takes its place: its headings start empty
  const rows = useMemo(() => quickRows(every, quick, pick, quickBase), [every, quick, pick, quickBase]);
  const rowsExcept = useCallback((skipKey: string | null) => cut(rows, skipKey), [cut, rows]);
  const filtered = useMemo(() => cut(rows, null), [cut, rows]);
  const quickCounts = useMemo(() => { const left = quick ? cut(every, null) : []; /* a list folded by job counts jobs, not the rows inside them */ return new Map((quick || []).map(q => { const c = quickCount(left, q); return [q.key, fold?.name === 'jobs' ? { ...c, rows: c.jobs } : c]; })); }, [cut, every, quick, fold?.name]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const col = columns.find(c => c.key === sort.key);
    if (!col) return filtered;
    const out = [...filtered];
    out.sort((a, b) => {
      const av = (col.order || ((r: T) => valueOf(col, r)))(a), bv = (col.order || ((r: T) => valueOf(col, r)))(b);
      const cmp = col.numeric ? num(av) - num(bv) : byText(txt(av), txt(bv));
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return out;
  }, [filtered, sort, columns, valueOf]);

  /* ---- grouping with subtotals ---- */
  const groups = useMemo(() => {
    if (!groupBy) return null;
    const col = columns.find(c => c.key === groupBy);
    if (!col) return null;
    const map = new Map<string, T[]>();
    for (const r of sorted) {
      const k = txt(valueOf(col, r)) || '—';
      const arr = map.get(k); if (arr) arr.push(r); else map.set(k, [r]);
    }
    return [...map.entries()].sort((a, b) => (group?.desc ? Number(a[0] === '—') - Number(b[0] === '—') || byText(b[0], a[0]) : byText(a[0], b[0])));
  }, [groupBy, sorted, columns, valueOf, group?.desc]);
  /** `collapsed` holds the groups that were clicked: closed ones, or with `closed` the ones that are not as they start. */
  const isShut = useCallback((name: string) => collapsed.has(name) !== Boolean(group?.closed && groups && groups[0]?.[0] !== name), [collapsed, group?.closed, groups]);
  useEffect(() => { setCollapsed(new Set()); }, [group?.by]);

  const totalsFor = useCallback((list: T[]) => {
    const t: Record<string, number> = {};
    for (const c of visibleCols) if (c.total) t[c.key] = list.reduce((s, r) => s + num(valueOf(c, r)), 0);
    return t;
  }, [visibleCols, valueOf]);

  const grandTotals = useMemo(() => totalsFor(sorted), [totalsFor, sorted]);
  const hasTotals = visibleCols.some(c => c.total || c.totalOf);

  /* ---- one row per job: its own rows follow it while it is open ---- */
  const folds = useMemo(() => {
    if (!fold) return null;
    const map = new Map<string, T[]>();
    for (const r of sorted) { const k = fold.keyOf(r); const arr = map.get(k); if (arr) arr.push(r); else map.set(k, [r]); }
    return map;
  }, [fold, sorted]);
  // A search that leaves one job shows its rows at once.
  const openFirst = Boolean(fold?.open) || folds?.size === 1;
  const isOpen = useCallback((k: string) => unfolded.has(k) !== openFirst, [unfolded, openFirst]);
  const linesOf = useCallback((list: T[]): Line<T>[] => {
    if (!fold) return list.map(row => ({ row }));
    const map = new Map<string, T[]>();
    for (const r of list) { const k = fold.keyOf(r); const arr = map.get(k); if (arr) arr.push(r); else map.set(k, [r]); }
    return [...map].flatMap(([k, inside]): Line<T>[] => [{ fold: k, rows: inside }, ...(isOpen(k) ? inside.map(row => ({ row })) : [])]);
  }, [fold, isOpen]);
  const lines = useMemo(() => (!groups ? linesOf(sorted) : groups.flatMap(([group, list]): Line<T>[] => [
    { group, rows: list },
    ...(isShut(group) ? [] : [...linesOf(list).map((l) => ('row' in l ? { ...l, inGroup: true } : l)), ...(hasTotals ? [{ subtotal: group, rows: list }] : [])]),
  ])), [groups, isShut, hasTotals, linesOf, sorted]);
  const allOpen = Boolean(folds?.size) && [...folds!.keys()].every(isOpen);

  /* ---- only draw the rows on screen: 5,000-row tables stay instant ---- */
  const rowH = density === 'compact' ? 27 : 34;
  const [printing, setPrinting] = useState(false);
  const windowed = !printing && lines.length > WINDOW_FROM;

  // Paper needs every row, and the browser takes its picture right after beforeprint.
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true)), after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, []);

  /* ---- sideways: header, rows, totals and the bar at the bottom of the screen move as one ---- */
  useEffect(() => {
    const el = scrollerRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const syncX = (e: React.UIEvent<HTMLDivElement>) => {
    const x = e.currentTarget.scrollLeft;
    for (const r of [headRef, scrollerRef, footRef, barRef]) if (r.current && r.current !== e.currentTarget && r.current.scrollLeft !== x) r.current.scrollLeft = x;
  };
  /** Another filter or order is read from its first row, not from the middle of the old list. */
  const toFirstRow = useCallback((always = false) => {
    const box = boxRef.current, head = headRef.current; if (!box || !head) return;
    const rest = parseFloat(getComputedStyle(head).top) || 0, by = box.getBoundingClientRect().top - rest;
    if (always || by < 0) (scrollParent(box) || window).scrollBy({ top: by });
  }, []);
  const firstRun = useRef(true);
  useEffect(() => { if (firstRun.current) firstRun.current = false; else toFirstRow(); }, [filters, pick, sort, groupBy, toFirstRow]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement)?.closest('.nos-dg-menu,.nos-dg-fbtn,.nos-dg-tool')) setOpenMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpenMenu(null); };
    document.addEventListener('click', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', esc); };
  }, []);

  /* ---- widths (a header is never cut) and the left offset of frozen columns ---- */
  const colW = useCallback((c: GridColumn<T>) => widths[c.key] ?? Math.max(c.width ?? DEFAULT_COL_W, Math.round(c.header.length * 7.8) + (c.filterable === false ? 24 : c.band ? 46 : 50), MIN_W[c.key] ?? 0, c.total ? (c.band ? 90 : 100) + (c.unit?.length ?? 0) * 8 : 0), [widths]);
  /** Drag the right edge of a header; a double click gives the column its own width back. */
  const startResize = (e: React.PointerEvent<HTMLElement>, c: GridColumn<T>) => {
    e.preventDefault(); e.stopPropagation();
    const grip = e.currentTarget, from = e.clientX, start = colW(c);
    let next = widths;
    grip.setPointerCapture(e.pointerId);
    const onMove = (ev: PointerEvent) => { next = { ...widths, [c.key]: Math.round(Math.min(640, Math.max(56, start + ev.clientX - from))) }; setWidths(next); };
    const done = () => { grip.removeEventListener('pointermove', onMove); grip.removeEventListener('pointerup', done); grip.removeEventListener('pointercancel', done); if (next !== widths) persist({ widths: next }); };
    grip.addEventListener('pointermove', onMove); grip.addEventListener('pointerup', done); grip.addEventListener('pointercancel', done);
  };
  const ownWidth = (key: string) => { const { [key]: _gone, ...rest } = widths; setWidths(rest); persist({ widths: rest }); };
  const leftOffsets = useMemo(() => {
    const offs: number[] = []; let acc = selectable ? 36 : 0;
    visibleCols.forEach((c, i) => { offs[i] = acc; if (i < frozenColumns) acc += colW(c); });
    return offs;
  }, [visibleCols, frozenColumns, selectable, colW]);
  const totalW = useMemo(
    () => visibleCols.reduce((s2, c) => s2 + colW(c), selectable ? 36 : 0),
    [visibleCols, selectable, colW],
  );
  const needsHScroll = boxW > 0 && totalW > boxW + 1;
  /** Where every column ends, from the left of the table. */
  const edges = useMemo(() => { let x = selectable ? 36 : 0; return visibleCols.map((c) => (x += colW(c))); }, [visibleCols, selectable, colW]);
  const span = visibleCols.length + (selectable ? 1 : 0);

  const activeChips = Object.entries(filters).filter(([, f]) => f.picked.size > 0);

  const exportCsv = () => {
    const head = visibleCols.map(c => `"${nameOf(c)}"`).join(',');
    const body = sorted.map(r => visibleCols.map(c => `"${txt(valueOf(c, r)).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([`\ufeff${head}\n${body}`], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${exportName}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  /** What is on the screen now, for paper: these columns, this order, these groups. */
  const [paper, setPaper] = useState<PaperTable | null>(null);
  const toPaper = () => {
    const cell = (c: GridColumn<T>, r: T): PaperCell => ({ t: c.render ? c.render(r) : shownValue(c, valueOf(c, r)), n: c.numeric });
    const sums = (list: T[], name: string): PaperCell[] => visibleCols.map((c, i) => ({ t: i === 0 ? name : c.totalOf ? c.totalOf(list) : c.total ? `${fmtN(list.reduce((s, r) => s + num(valueOf(c, r)), 0), c.decimals ?? 0)}${c.unit ? ' ' + c.unit : ''}` : '', n: Boolean(c.total || c.totalOf) }));
    const rowsOf = (list: T[]) => list.map((r) => visibleCols.map((c) => cell(c, r)));
    setPaper({
      title: '', head: [...(bands ? [bands.map((b) => ({ t: b.name, cols: b.n }))] : []), visibleCols.map((c) => ({ t: c.header }))],
      parts: groups ? groups.map(([name, list]) => ({ name, rows: rowsOf(list), foot: hasTotals ? sums(list, 'Total') : undefined })) : [{ rows: rowsOf(sorted) }],
      foot: hasTotals && sorted.length ? [sums(sorted, groups ? 'All' : 'Total')] : undefined,
    });
  };

  const saveView = () => {
    const name = window.prompt('Save this view as');
    if (!name) return;
    const v: SavedView = {
      name,
      filters: Object.fromEntries(Object.entries(filters).filter(([, f]) => f.picked.size).map(([k, f]) => [k, [...f.picked]])),
      sort, groupBy, hidden: [...hidden], density, order, quick: pick || undefined,
    };
    const next = [...views.filter(x => x.name !== name), v];
    setViews(next); persist({ views: next });
  };
  const applyView = (v: SavedView) => {
    setFilters(Object.fromEntries(Object.entries(v.filters).map(([k, vals]) => [k, { picked: new Set(vals) }])));
    setPick(v.quick || ''); setSort(v.sort); setGroupBy(v.groupBy); setHidden(new Set(v.hidden)); setDensity(v.density); if (v.order) setOrder(v.order);
  };

  const selectedRows = useMemo(() => sorted.filter(r => selected.has(rowKey(r))), [sorted, selected, rowKey]);
  const ticked = onSelect ? selectedRows.map(rowKey).join('\n') : '';
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only another choice counts, not a new list with the same rows
  useEffect(() => { onSelect?.(selectedRows); }, [ticked]);

  /** `part`: the columns to draw beside the frozen ones; the rest is left empty in one cell on each side. */
  const renderCells = (r: T, inGroup: boolean, part: Part) => visibleCols.map((c, i) => (part && i >= frozenColumns && (i < part[0] || i >= part[1]) ? (
    i === frozenColumns ? <td key="left" colSpan={part[0] - i} aria-hidden="true" /> : i === part[1] ? <td key="right" colSpan={visibleCols.length - i} aria-hidden="true" /> : null
  ) : (
    <td
      key={c.key}
      className={`${i < frozenColumns ? 'nos-dg-frozen' : ''} ${c.numeric ? 'is-num' : ''}`}
      style={{ left: i < frozenColumns ? leftOffsets[i] : undefined, width: colW(c), paddingLeft: inGroup && i === 0 ? 22 : undefined }}
    >
      {fold?.once.includes(c.key) ? null : c.render ? c.render(r) : (c.key === 'jobNo' || c.key === 'job') && valueOf(c, r) ? (
        <Link
          href={`/jobs?q=${encodeURIComponent(txt(valueOf(c, r)))}`}
          onClick={e => e.stopPropagation()}
          className="nos-dg-joblink"
        >
          {txt(valueOf(c, r))}
        </Link>
      ) : shownValue(c, valueOf(c, r))}
    </td>
  )));

  const foldRow = (k: string, inside: T[]) => (
    <tr key={`fold-${k}`} className="nos-dg-fold" onClick={fold!.onClick ? () => fold!.onClick!(inside) : undefined} tabIndex={fold!.onClick ? -1 : undefined} style={fold!.onClick ? { cursor: 'pointer' } : undefined}>
      {selectable && (
        <td className="nos-dg-frozen nos-dg-tick" style={{ left: 0 }} onClick={e => e.stopPropagation()}>
          <input
            type="checkbox" aria-label={`Select all of ${k}`} checked={inside.every(r => selected.has(rowKey(r)))}
            onChange={e => { const n = new Set(selected); for (const r of inside) if (e.target.checked) n.add(rowKey(r)); else n.delete(rowKey(r)); setSelected(n); }}
          />
        </td>
      )}
      {visibleCols.map((c, i) => (
        <td
          key={c.key}
          className={`${i < frozenColumns ? 'nos-dg-frozen' : ''} ${c.numeric ? 'is-num' : ''}`}
          style={{ left: i < frozenColumns ? leftOffsets[i] : undefined, width: colW(c) }}
        >
          {c.key === fold!.arrow && (
            <button
              type="button" className="nos-dg-arrow" aria-expanded={isOpen(k)} aria-label={`${isOpen(k) ? 'Close' : 'Open'} ${txt(valueOf(c, inside[0]))}`}
              onClick={e => { e.stopPropagation(); setUnfolded(u => { const n = new Set(u); if (n.has(k)) n.delete(k); else n.add(k); return n; }); }}
            >{isOpen(k) ? '▾' : '▸'}</button>
          )}
          {fold!.cells?.[c.key] ? fold!.cells[c.key](inside) : fold!.once.includes(c.key) ? (c.render ? c.render(inside[0]) : shownValue(c, valueOf(c, inside[0]))) : null}
        </td>
      ))}
    </tr>
  );

  const subtotalRow = (key: string, list: T[]) => {
    const t = totalsFor(list);
    return (
      <tr className="nos-dg-subtotal" key={`st-${key}`}>
        {selectable && <td />}
        {visibleCols.map((c, i) => (
          <td key={c.key} className={`${i < frozenColumns ? 'nos-dg-frozen' : ''} ${c.total || c.totalOf ? 'is-num' : ''}`} style={{ left: i < frozenColumns ? leftOffsets[i] : undefined }}>
            {i === 0 ? `${list.length} rows` : c.totalOf ? c.totalOf(list) : c.total ? `${fmtN(t[c.key] ?? 0, c.decimals ?? 0)}${c.unit ? ' ' + c.unit : ''}` : ''}
          </td>
        ))}
      </tr>
    );
  };

  /** Neighbours of one band, left to right; the frozen columns stand apart. */
  const bands = useMemo(() => {
    if (!visibleCols.some((c) => c.band)) return null;
    const out: { name: string; n: number; at: number; frozen: boolean }[] = [];
    visibleCols.forEach((c, i) => {
      const was = out[out.length - 1], frozen = i < frozenColumns, name = c.band || '';
      if (was && was.name === name && was.frozen === frozen) was.n += 1; else out.push({ name, n: 1, at: leftOffsets[i], frozen });
    });
    // left of a column that is not frozen: the widths before it
    let x = selectable ? 36 : 0, i = 0;
    for (const b of out) { b.at = x; for (let k = 0; k < b.n; k++) x += colW(visibleCols[i++]); }
    return out;
  }, [visibleCols, frozenColumns, leftOffsets, selectable, colW]);
  const goTo = (at: number) => { const el = scrollerRef.current; if (el) el.scrollTo({ left: at - (leftOffsets[Math.min(frozenColumns, visibleCols.length) - 1] ?? 0) - (frozenColumns ? colW(visibleCols[Math.min(frozenColumns, visibleCols.length) - 1]) : 0) }); setOpenMenu(null); };

  const renderLine = (line: Line<T>, part: Part) => {
    if ('group' in line) {
      const open = !isShut(line.group);
      return (
        <tr className="nos-dg-group" key={`g-${line.group}`}>
          <td colSpan={span}>
            <button
              type="button" className="nos-dg-linkbtn" aria-expanded={open}
              onClick={() => { const n = new Set(collapsed); if (n.has(line.group)) n.delete(line.group); else n.add(line.group); setCollapsed(n); }}
            >
              {open ? '▾' : '▸'} {line.group}{group?.say ? <span className="nos-dg-say">{group.say(line.rows)}</span> : ` · ${line.rows.length} rows`}
            </button>
          </td>
        </tr>
      );
    }
    if ('subtotal' in line) return subtotalRow(line.subtotal, line.rows);
    if ('fold' in line) return foldRow(line.fold, line.rows);
    const r = line.row, k = rowKey(r);
    return (
      <tr
        key={k}
        className={selectedRowKey === k ? 'is-selected' : ''}
        onClick={onRowClick ? () => onRowClick(r) : undefined}
        tabIndex={onRowClick ? -1 : undefined}
        style={onRowClick ? { cursor: 'pointer' } : undefined}
      >
        {selectable && (
          <td className="nos-dg-frozen nos-dg-tick" style={{ left: 0 }} onClick={e => e.stopPropagation()}>
            <input
              type="checkbox" aria-label={`Select ${k}`} checked={selected.has(k)}
              onChange={() => { const n = new Set(selected); if (n.has(k)) n.delete(k); else n.add(k); setSelected(n); }}
            />
          </td>
        )}
        {renderCells(r, Boolean(line.inGroup), part)}
      </tr>
    );
  };

  const cols = (
    <colgroup>
      {selectable && <col style={{ width: 36 }} />}
      {visibleCols.map(c => <col key={c.key} style={{ width: colW(c) }} />)}
    </colgroup>
  );
  const width = { width: totalW, minWidth: '100%' };
  const head = (
    <thead>
      {bands && (
        <tr className="nos-dg-bands">
          {bands.map((b, i) => <th key={i} scope="colgroup" colSpan={b.n + (i === 0 && selectable ? 1 : 0)} className={b.frozen ? 'nos-dg-frozen' : b.name ? 'is-band' : undefined} style={b.frozen ? { left: i === 0 ? 0 : b.at } : undefined}>{b.name && <span>{b.name}</span>}</th>)}
        </tr>
      )}
      <tr>
        {selectable && (
          <th className="nos-dg-frozen nos-dg-tick" style={{ left: 0 }}>
            <input
              type="checkbox" aria-label="Select all rows"
              checked={sorted.length > 0 && selectedRows.length === sorted.length}
              onChange={e => setSelected(e.target.checked ? new Set(sorted.map(rowKey)) : new Set())}
            />
          </th>
        )}
        {visibleCols.map((c, i) => {
          // counted only while this column's menu is open, so wide tables stay fast
          const opts = (c.filterable === false || openMenu !== c.key) ? [] : (() => {
            const counts = new Map<string, number>();
            for (const r of rowsExcept(c.key)) { const v = txt(valueOf(c, r)) || '—'; counts.set(v, (counts.get(v) ?? 0) + 1); }
            return [...counts.entries()].sort((a, b) => byText(a[0], b[0]));
          })();
          const picked = filters[c.key]?.picked ?? new Set<string>();
          return (
            <th
              key={c.key}
              className={`${i < frozenColumns ? 'nos-dg-frozen' : ''} ${c.numeric ? 'is-num' : ''}`}
              style={{ left: i < frozenColumns ? leftOffsets[i] : undefined, width: colW(c) }}
            >
              <span className="nos-dg-th">
                {c.key === fold?.arrow && (
                  <button type="button" className="nos-dg-arrow" aria-label={allOpen ? 'Close all' : 'Open all'} title={allOpen ? 'Close all' : 'Open all'} onClick={() => setUnfolded(allOpen === openFirst ? new Set(folds!.keys()) : new Set())}>{allOpen ? '▾' : '▸'}</button>
                )}
                <span className="nos-dg-htext" title={nameOf(c)}>{c.header}</span>
                {c.filterable !== false && (
                  <button
                    type="button"
                    className={`nos-dg-fbtn ${picked.size ? 'on' : ''}`}
                    aria-label={`Filter ${nameOf(c)}`}
                    title={picked.size ? `Filter active (${picked.size} selected) - click to change` : `Filter by ${nameOf(c)}`}
                    onClick={e => { e.stopPropagation(); setAnchor(e.currentTarget.closest('th')!.getBoundingClientRect()); setOpenMenu(openMenu === c.key ? null : c.key); }}
                  >
                    {picked.size ? <Filter size={12} fill="currentColor" aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                  </button>
                )}
              </span>
              <i className="nos-dg-grip" aria-hidden title="Drag to resize" onPointerDown={e => startResize(e, c)} onDoubleClick={() => ownWidth(c.key)} />
              {openMenu === c.key && anchor && (
                <ColumnFilterMenu
                  anchor={anchor}
                  header={nameOf(c)}
                  options={opts}
                  picked={picked}
                  onSort={dir => { setSort({ key: c.key, dir }); setOpenMenu(null); }}
                  onApply={next => {
                    const f = { ...filters };
                    if (next.size === 0 || next.size === opts.length) delete f[c.key]; else f[c.key] = { picked: next };
                    setFilters(f); setOpenMenu(null);
                  }}
                />
              )}
            </th>
          );
        })}
      </tr>
    </thead>
  );
  const foot = hasTotals && !loading && sorted.length > 0 ? (
    <tfoot>
      <tr>
        {selectable && <td className="nos-dg-frozen" style={{ left: 0 }} />}
        {visibleCols.map((c, i) => (
          <td key={c.key} className={`${i < frozenColumns ? 'nos-dg-frozen' : ''} ${c.total || c.totalOf ? 'is-num' : ''}`} style={{ left: i < frozenColumns ? leftOffsets[i] : undefined }}>
            {i === 0 ? 'Total' : c.totalOf ? c.totalOf(sorted) : c.total ? `${fmtN(grandTotals[c.key] ?? 0, c.decimals ?? 0)}${c.unit ? ' ' + c.unit : ''}` : ''}
          </td>
        ))}
      </tr>
    </tfoot>
  ) : null;
  return (
    <div className="nos-dg" data-nos>
      {top}
      {quick?.some(q => !q.card) && !loading && every.length > 0 && <QuickFilters items={quick} counts={quickCounts} pick={pick} onPick={setPick} />}
      {/* the filters and, on the same lines, the tools of the table */}
      <div className="nos-dg-line">
      <FilterSlot />
      {/* toolbar: what is shown, then group by, columns, row height, views, export */}
      <div className="nos-dg-bar">
        {toolbarLeft}
        {chips?.map(c => <button key={c.text} type="button" className="nos-dg-chip" aria-label={`${c.text}, take off`} onClick={c.onClear}>{c.text}<X size={13} aria-hidden /></button>)}
        <span className="nos-dg-count">{folds && `${fmtN(folds.size)} ${fold!.name} · `}{sorted.length === rows.length ? `${fmtN(rows.length)} rows` : `${fmtN(sorted.length)} of ${fmtN(rows.length)} rows`}</span>
        <span className="spacer" />
        {bands && needsHScroll && (
          <div className="nos-dg-menu-wrap">
            <button type="button" className="nos-dg-tool" aria-expanded={openMenu === '__band'} title="Go to columns" aria-label="Go to columns" onClick={() => setOpenMenu(openMenu === '__band' ? null : '__band')}><MoveHorizontal size={16} aria-hidden /><span>Go to</span></button>
            {openMenu === '__band' && (
              <div className="nos-dg-menu nos-dg-filter"><div className="nos-dg-list is-tall">
                {bands.filter(b => b.name).map(b => <button key={b.at} type="button" className="nos-dg-opt nos-dg-go" onClick={() => goTo(b.at)}><span>{b.name}</span></button>)}
              </div></div>
            )}
          </div>
        )}
        {!group && <div className="nos-dg-menu-wrap">
          <button type="button" className={`nos-dg-tool ${groupBy ? 'is-on' : ''}`} aria-expanded={openMenu === '__group'} title="Group rows" aria-label="Group rows" onClick={() => setOpenMenu(openMenu === '__group' ? null : '__group')}><Group size={16} aria-hidden /><span>{groupBy ? nameOf(columns.find(c => c.key === groupBy) ?? { header: 'Group' }) : 'Group'}</span></button>
          {openMenu === '__group' && (
            <div className="nos-dg-menu nos-dg-filter"><div className="nos-dg-list is-tall">
              {[{ key: '', header: 'No groups' } as GridColumn<T>, ...columns.filter(c => !c.numeric && c.key !== fold?.arrow)].map(c => (
                <label key={c.key} className="nos-dg-opt"><input type="radio" name="nos-dg-group" checked={(groupBy ?? '') === c.key} onChange={() => { setGroupBy(c.key || null); setOpenMenu(null); }} /><span>{nameOf(c)}</span></label>
              ))}
            </div></div>
          )}
        </div>}
        <div className="nos-dg-menu-wrap">
          <button type="button" className={`nos-dg-tool ${visibleCols.length < columns.length ? 'is-on' : ''}`} aria-expanded={openMenu === '__cols'} title="Choose columns" aria-label="Choose columns" onClick={() => setOpenMenu(openMenu === '__cols' ? null : '__cols')}><Columns3 size={16} aria-hidden /><span>Columns</span></button>
          {openMenu === '__cols' && (
            <div className="nos-dg-menu nos-dg-filter"><div className="nos-dg-list is-tall">
              {ordered.map((c, i) => (
               <React.Fragment key={c.key}>
                {c.band && c.band !== ordered[i - 1]?.band && (() => {
                  const own = ordered.filter(x => x.band === c.band).map(x => x.key), all = own.every(k => !hidden.has(k));
                  return (
                    <label className="nos-dg-opt is-band">
                      <input type="checkbox" checked={all} onChange={() => { const next = new Set(hidden); own.forEach(k => { if (all) next.add(k); else next.delete(k); }); setHidden(next); persist({ hidden: [...next] }); }} />
                      <span>{c.band}</span>
                    </label>
                  );
                })()}
                <div className="nos-dg-opt is-col">
                 <label>
                  <input
                    type="checkbox"
                    checked={!hidden.has(c.key)}
                    onChange={() => {
                      const next = new Set(hidden);
                      if (next.has(c.key)) next.delete(c.key); else next.add(c.key);
                      setHidden(next); persist({ hidden: [...next] });
                    }}
                  />
                  <span>{c.header}</span>
                 </label>
                 {i >= frozenColumns && <>
                  <button type="button" className="nos-dg-x" aria-label={`Move ${c.header} left`} title="Move left" disabled={i === frozenColumns} onClick={() => move(c.key, -1)}><ChevronUp size={15} aria-hidden /></button>
                  <button type="button" className="nos-dg-x" aria-label={`Move ${c.header} right`} title="Move right" disabled={i === ordered.length - 1} onClick={() => move(c.key, 1)}><ChevronDown size={15} aria-hidden /></button>
                 </>}
                </div>
               </React.Fragment>
              ))}
            </div>
            {(order.length > 0 || hidden.size > 0 || Object.keys(widths).length > 0) && <button type="button" className="nos-dg-linkbtn nos-dg-reset" onClick={() => { const h = columns.filter(c => c.hiddenByDefault).map(c => c.key); setOrder([]); setWidths({}); setHidden(new Set(h)); persist({ order: [], widths: {}, hidden: h }); }}>Reset columns</button>}
            </div>
          )}
        </div>
        <button type="button" className="nos-dg-tool" title={density === 'compact' ? 'Taller rows' : 'Shorter rows'} aria-label={density === 'compact' ? 'Taller rows' : 'Shorter rows'} onClick={() => { const d = density === 'compact' ? 'comfortable' : 'compact'; setDensity(d); persist({ density: d }); }}>{density === 'compact' ? <Rows3 size={16} aria-hidden /> : <Rows4 size={16} aria-hidden />}</button>
        {storageKey && (
          <div className="nos-dg-menu-wrap">
            <button type="button" className="nos-dg-tool" aria-expanded={openMenu === '__views'} title="Saved views" aria-label="Saved views" onClick={() => setOpenMenu(openMenu === '__views' ? null : '__views')}><Bookmark size={16} aria-hidden />{views.length > 0 && <span>{views.length}</span>}</button>
            {openMenu === '__views' && (
              <div className="nos-dg-menu">
                {views.length === 0 && <div className="nos-dg-opt" style={{ color: 'var(--nos-ink-3)' }}>No saved views yet</div>}
                {views.map(v => (
                  <div key={v.name} className="nos-dg-opt">
                    <button type="button" className="nos-dg-linkbtn" onClick={() => { applyView(v); setOpenMenu(null); }}>{v.name}</button>
                    <button
                      type="button" className="nos-dg-x" aria-label={`Delete view ${v.name}`}
                      onClick={() => { const next = views.filter(x => x.name !== v.name); setViews(next); persist({ views: next }); }}
                    >×</button>
                  </div>
                ))}
                <div className="nos-dg-opt"><button type="button" className="nos-dg-linkbtn" onClick={() => { saveView(); setOpenMenu(null); }}>Save current view…</button></div>
              </div>
            )}
          </div>
        )}
        {exportName !== null && <button type="button" className="nos-dg-tool" title="Download for Excel" onClick={exportCsv}><Download size={16} aria-hidden /><span>Excel</span></button>}
        {exportName !== null && <button type="button" className="nos-dg-tool" title="Print" disabled={!sorted.length} onClick={toPaper}><Printer size={16} aria-hidden /><span>Print</span></button>}
        {toolbarRight}
      </div>
      </div>

      {/* active filter chips */}
      {(activeChips.length > 0 || sort) && (
        <div className="nos-dg-chips">
          {activeChips.map(([k, f]) => {
            const col = columns.find(c => c.key === k);
            return (
              <button key={k} type="button" className="nos-dg-chip" onClick={() => { const next = { ...filters }; delete next[k]; setFilters(next); }}>
                {col && nameOf(col)}: {f.picked.size === 1 ? [...f.picked][0] : `${f.picked.size} picked`} <X size={12} aria-hidden />
              </button>
            );
          })}
          {sort && <button type="button" className="nos-dg-chip" onClick={() => setSort(null)}>Sorted by {nameOf(columns.find(c => c.key === sort.key) ?? { header: '' })} <X size={12} aria-hidden /></button>}
          {activeChips.length > 0 && <button type="button" className="nos-dg-chip" onClick={() => setFilters({})}>Clear all</button>}
        </div>
      )}

      {/* bulk action bar */}
      {selectable && selectedRows.length > 0 && (
        <div className="nos-dg-bulk">
          <span>{selectedRows.length} selected</span>
          <span className="spacer" />
          {bulkActions?.(selectedRows)}
          <button type="button" className="nos-btn nos-btn-quiet nos-btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {/* the table: only the page scrolls down; the header and the totals rest at the edges of the screen */}
      <div className={`nos-dg-box ${density}`} ref={boxRef} style={printing ? { zoom: Math.max(0.3, Math.min(1, paperRoom() / totalW)) } : undefined /* every column on the paper */}>
        {!printing && <div className="nos-dg-head" ref={headRef} onScroll={syncX}><table className="nos-dg-table" style={width}>{cols}{head}</table></div>}
        <div className="nos-dg-scroller" ref={scrollerRef} onScroll={syncX}>
          <table className="nos-dg-table" style={width}>
            {cols}
            {printing && head}
            {loading || sorted.length === 0 ? (
              <tbody><tr><td colSpan={span}>
                {loading
                  ? <div style={{ padding: 12 }}>{Array.from({ length: 6 }).map((_, i) => <span key={i} className="nos-sk" style={{ display: 'block', height: 12, margin: '8px 0' }} />)}</div>
                  : <div className="nos-empty"><b>{emptyLabel}</b>{activeChips.length > 0 && <span>Change or clear the column filters above.</span>}</div>}
              </td></tr></tbody>
            ) : <GridRows count={lines.length} rowH={rowH} windowed={windowed} span={span} edges={!printing && needsHScroll && visibleCols.length > WIDE_FROM ? edges : null} frozen={frozenColumns} render={(i, part) => renderLine(lines[i], part)} />}
            {printing && foot}
          </table>
        </div>
        {!printing && (foot || needsHScroll) && (
          <div className="nos-dg-foot">
            {foot && <div className="nos-dg-sums" ref={footRef} onScroll={syncX}><table className="nos-dg-table" style={width}>{cols}{foot}</table></div>}
            {needsHScroll && <div className="nos-dg-hbar" ref={barRef} onScroll={syncX} aria-hidden="true"><div style={{ width: totalW, height: 1 }} /></div>}
          </div>
        )}
      </div>
      {paper && <GridPrint table={paper} grid={boxRef.current?.closest('.nos-dg')} remember={storageKey} onClose={() => setPaper(null)} />}
      {windowed && <button type="button" className="nos-dg-top" title="Back to the first row" aria-label="Back to the first row" onClick={() => toFirstRow(true)}><ArrowUp size={16} aria-hidden /></button>}
    </div>
  );
}

/** The nearest box that scrolls down around the table, or null when that is the page. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight) return p;
  return null;
}

/* ---------------- the rows ----------------
   Only the rows near the screen are drawn. They live apart from the grid, so that scrolling
   draws the few new rows and never the header, the totals or the toolbar again. */
type Part = [from: number, to: number] | null;
function GridRows({ count, rowH, windowed, span, edges, frozen, render }: { count: number; rowH: number; windowed: boolean; span: number; /** of a wide table: where the columns end */ edges: number[] | null; frozen: number; render: (i: number, part: Part) => React.ReactNode }) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const [win, setWin] = useState({ from: 0, to: 40 });
  // Rows already drawn are kept as they are until the grid itself changes.
  const [side, setSide] = useState<[number, number]>([0, 20]);
  const drawn = useMemo(() => ({ render, side, rows: new Map<number, React.ReactNode>() }), [render, side]);

  useEffect(() => {
    if (!windowed) return;
    const recalc = () => {
      const el = ref.current; if (!el) return;
      const above = -el.getBoundingClientRect().top;
      const from = Math.max(0, Math.floor((above / rowH - OVERSCAN) / STEP) * STEP);
      const to = Math.max(0, Math.ceil(((above + window.innerHeight) / rowH + OVERSCAN) / STEP) * STEP);
      setWin((w) => (w.from === from && w.to === to ? w : { from, to }));
    };
    recalc();
    // Caught on the way down, so a panel that scrolls around the table counts too.
    document.addEventListener('scroll', recalc, { passive: true, capture: true });
    window.addEventListener('resize', recalc);
    return () => { document.removeEventListener('scroll', recalc, { capture: true }); window.removeEventListener('resize', recalc); };
  }, [windowed, rowH, count]);

  useEffect(() => {
    const box = ref.current?.closest('.nos-dg-scroller'); if (!edges || !box) return;
    const recalc = () => {
      // moves on by four columns, with some ready on both sides
      const a = edges.findIndex((x) => x > box.scrollLeft - 300), b = edges.findIndex((x) => x > box.scrollLeft + box.clientWidth + 300);
      const next: [number, number] = [Math.max(frozen, Math.floor(a / 4) * 4), b < 0 ? edges.length : Math.min(edges.length, Math.ceil((b + 1) / 4) * 4)];
      setSide((w) => (w[0] === next[0] && w[1] === next[1] ? w : next));
    };
    recalc();
    box.addEventListener('scroll', recalc, { passive: true }); window.addEventListener('resize', recalc);
    return () => { box.removeEventListener('scroll', recalc); window.removeEventListener('resize', recalc); };
  }, [edges, frozen]);

  const from = windowed ? Math.min(win.from, count) : 0, to = windowed ? Math.min(win.to, count) : count;
  const rows: React.ReactNode[] = [];
  for (let i = from; i < to; i++) { if (!drawn.rows.has(i)) drawn.rows.set(i, drawn.render(i, edges && side)); rows.push(drawn.rows.get(i)); }
  for (const i of drawn.rows.keys()) if (i < from || i >= to) drawn.rows.delete(i);
  const pad = (h: number) => h > 0 && <tr aria-hidden="true" style={{ height: h }}><td colSpan={span} style={{ padding: 0, border: 0 }} /></tr>;
  return <tbody ref={ref}>{pad(from * rowH)}{rows}{pad((count - to) * rowH)}</tbody>;
}

/* ---------------- Excel-style column filter ---------------- */
function ColumnFilterMenu({ anchor, header, options, picked, onApply, onSort }: {
  /** the header cell the menu opens under */
  anchor: DOMRect;
  header: string;
  options: [string, number][];
  picked: Set<string>;
  onApply: (next: Set<string>) => void;
  onSort: (dir: 'asc' | 'desc') => void;
}) {
  const [search, setSearch] = useState('');
  const [local, setLocal] = useState<Set<string>>(() => new Set(picked.size ? picked : options.map(o => o[0])));
  const shown = useMemo(
    () => { const q = (/^Job\b/.test(header) && search.trim() ? displayJobNo(search) : search).toLowerCase(); return options.filter(([v]) => v.toLowerCase().includes(q)); },
    [options, search, header],
  );
  // A column of dates is also chosen by the month.
  const months = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const [v] of options) { const d = dateOrder(v); if (d) { const m = Math.floor(d / 100), l = map.get(m); if (l) l.push(v); else map.set(m, [v]); } }
    return map.size > 1 ? [...map].sort((a, b) => a[0] - b[0]) : [];
  }, [options]);
  const month = months.find(([, l]) => l.length === local.size && l.every((v) => local.has(v)))?.[0] ?? '';
  const allShownPicked = shown.length > 0 && shown.every(([v]) => local.has(v));

  // As in Excel: with a search typed, only the values in sight are taken.
  const apply = () => onApply(search ? new Set(shown.map(([v]) => v).filter(v => local.has(v))) : local);

  return createPortal(
    <div className="nos-dg-menu nos-dg-filter is-column" style={{ left: Math.max(8, Math.min(anchor.left, window.innerWidth - 268)), top: Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - 350)) }} data-nos>
      <div className="nos-dg-sortrow">
        <button type="button" className="nos-dg-linkbtn" onClick={() => onSort('asc')}>Sort A → Z</button>
        <button type="button" className="nos-dg-linkbtn" onClick={() => onSort('desc')}>Z → A</button>
      </div>
      {months.length > 0 && (
        <select className="nos-dg-search" aria-label={`${header}: month`} value={month} onChange={e => { setSearch(''); setLocal(new Set(months.find(([m]) => m === Number(e.target.value))?.[1] ?? options.map(o => o[0]))); }}>
          <option value="">All months</option>
          {months.map(([m]) => <option key={m} value={m}>{fmtDate(`${Math.floor(m / 100)}-${String(m % 100).padStart(2, '0')}-01T00:00:00`, 'MMM-YY')}</option>)}
        </select>
      )}
      <input className="nos-dg-search" placeholder={`Search ${header}`} value={search} onChange={e => setSearch(e.target.value)} autoFocus />
      <label className="nos-dg-opt nos-dg-all">
        <input
          type="checkbox" checked={allShownPicked}
          onChange={() => {
            const n = new Set(local);
            if (allShownPicked) shown.forEach(([v]) => n.delete(v)); else shown.forEach(([v]) => n.add(v));
            setLocal(n);
          }}
        />
        <span>(Select all)</span>
        <em>{shown.length}</em>
      </label>
      <div className="nos-dg-list">
        {shown.map(([v, n]) => (
          <label key={v} className="nos-dg-opt">
            <input
              type="checkbox" checked={local.has(v)}
              onChange={() => { const s = new Set(local); if (s.has(v)) s.delete(v); else s.add(v); setLocal(s); }}
            />
            <span title={v}>{v}</span>
            <em>{n}</em>
          </label>
        ))}
        {shown.length === 0 && <div className="nos-dg-opt" style={{ color: 'var(--nos-ink-3)' }}>No match</div>}
      </div>
      <div className="nos-dg-actions">
        <button type="button" className="nos-btn nos-btn-quiet nos-btn-sm" onClick={() => onApply(new Set())}>Clear</button>
        <button type="button" className="nos-btn nos-btn-primary nos-btn-sm" onClick={apply}>Apply</button>
      </div>
    </div>, document.body);
}

export default DataGrid;
