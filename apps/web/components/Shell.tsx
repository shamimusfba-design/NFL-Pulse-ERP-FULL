'use client';

import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useRef } from 'react';
import { api, refreshSession, signOut } from '../lib/api';
import { displayJobNo } from '../lib/display';
import { applyDisplay, loadDisplay, readStoredLimits, saveDisplay, syncSettings } from '../lib/settings';
import GlobalStickyScrollbar from './GlobalStickyScrollbar';
import { COMPANY, PageNameContext, PagePath } from './PagePath';
import { PagePrintHead } from './print/PagePrint';

interface SidebarItem {
  id: string;
  name: string;
  href: string;
  badge?: string | number;
  badgeType?: 'primary' | 'danger';
  requiresManagement?: boolean;
  matchPrefixes?: string[];
}

interface NavSubItem {
  name: string;
  href: string;
}

interface DepartmentNavConfig {
  deptId: string;
  deptName: string;
  matchPrefixes: string[];
  subItems: NavSubItem[];
}

// Main Navigation items
export const MAIN_NAVIGATION_ITEMS: SidebarItem[] = [
  { id: 'management', name: 'Management Dashboard', href: '/management', requiresManagement: true },
  { id: 'executive', name: 'Executive Dashboard', href: '/' },
  { id: 'job360', name: 'Job 360', href: '/jobs' },
  { id: 'data-entry', name: 'Excel Import', href: '/modules/data-import', matchPrefixes: ['/data-entry', '/modules/data-import'] },
  { id: 'tasks', name: 'My Pending Work', href: '/my-pending-work', matchPrefixes: ['/my-pending-work', '/tasks'] },
  { id: 'settings', name: 'Settings', href: '/settings', matchPrefixes: ['/settings'] },
];

// Exactly the 18 Department Navigation items in exact requested order
export const DEPARTMENT_NAVIGATION_ITEMS: SidebarItem[] = [
  { id: 'merchandising', name: 'Sales & Merchandising', href: '/merchandising-bulk', matchPrefixes: ['/merchandising-bulk', '/merchandising-sample', '/order-workflow', '/modules/merchandising-overview', '/modules/merchandising', '/merchandising', '/modules/production-lots', '/modules/order-entry', '/orders/new'] },
  { id: 'sample-room', name: 'Sample Room', href: '/modules/sample-room/board', matchPrefixes: ['/modules/sample-room'] },
  { id: 'trims', name: 'Trims & Accessories Store', href: '/modules/trims', matchPrefixes: ['/modules/trims'] },
  { id: 'central-planning', name: 'Central Planning', href: '/modules/planning-approvals', matchPrefixes: ['/modules/central-planning', '/modules/ta', '/modules/planning-approvals', '/modules/capacity', '/modules/sewing-planning', '/modules/subcontract'] },
  { id: 'yarn-knitting', name: 'Yarn Store & Knitting', href: '/modules/yarn-store', matchPrefixes: ['/modules/yarn-knitting', '/modules/yarn', '/modules/yarn-store', '/modules/knitting'] },
  { id: 'greige-store', name: 'Greige Fabric Store', href: '/modules/greige-store', matchPrefixes: ['/modules/greige-store'] },
  { id: 'dyeing-lab', name: 'Dyeing Lab', href: '/modules/dyeing-lab/entry', matchPrefixes: ['/modules/dyeing-lab'] },
  { id: 'dyeing', name: 'Dyeing', href: '/modules/dyeing/entry', matchPrefixes: ['/modules/dyeing', '/modules/dyeing-machine-loading', '/modules/fabric-finishing'] },
  { id: 'testing-lab', name: 'Testing Lab', href: '/modules/testing-lab/entry', matchPrefixes: ['/modules/testing-lab'] },
  { id: 'fabric-quality', name: 'Fabric Quality', href: '/modules/fabric-quality', matchPrefixes: ['/modules/fabric-quality'] },
  { id: 'finished-fabric', name: 'Finished Fabric Store', href: '/modules/finished-fabric/entry', matchPrefixes: ['/modules/finished-fabric'] },
  { id: 'cad', name: 'CAD', href: '/modules/cad', matchPrefixes: ['/modules/cad'] },
  { id: 'technical', name: 'Technical', href: '/modules/technical', matchPrefixes: ['/modules/technical'] },
  { id: 'cutting', name: 'Cutting & Input Management', href: '/modules/cutting', matchPrefixes: ['/modules/cutting'] },
  { id: 'printing', name: 'Printing', href: '/modules/printing', matchPrefixes: ['/modules/printing'] },
  { id: 'embroidery', name: 'Embroidery', href: '/modules/embroidery', matchPrefixes: ['/modules/embroidery'] },
  { id: 'sewing', name: 'Sewing & Finishing', href: '/modules/sewing/entry', matchPrefixes: ['/modules/sewing', '/modules/finishing', '/modules/shipment'] },
  { id: 'quality', name: 'Garments Quality', href: '/quality', matchPrefixes: ['/quality', '/modules/garment-quality', '/modules/quality-history'] },
  { id: 'ie', name: 'Industrial & Production Engineering', href: '/modules/ie-overview', matchPrefixes: ['/modules/ie-overview', '/modules/kpi-board', '/modules/ie-bulletin', '/modules/ie-daily-target', '/modules/ie-mis-import', '/modules/ie-npt', '/modules/ie-qco', '/modules/ie-line-performance', '/modules/ie-responsibility', '/modules/ie-skill-matrix', '/modules/ie-production-checkpoints', '/modules/ie-readiness', '/modules/kaizen', '/modules/ie-reports'] },
  { id: 'mis-it', name: 'MIS & IT', href: '/modules/mis-it', matchPrefixes: ['/modules/mis-it', '/floor-display', '/modules/reports', '/modules/lead-time-history', '/modules/maintenance'] },
  { id: 'admin-access', name: 'Admin Access Control', href: '/modules/admin-access', matchPrefixes: ['/modules/admin-access', '/modules/masters'] },
  { id: 'hr-compliance', name: 'HR Admin & Compliance', href: '/modules/hr-admin-compliance', matchPrefixes: ['/modules/hr-admin-compliance'] },
];

// Global Department Top Sub-Navigation configuration
const DEPARTMENT_TOP_NAVS: DepartmentNavConfig[] = [
  {
    deptId: 'merchandising',
    deptName: 'Sales & Merchandising',
    matchPrefixes: ['/merchandising-bulk', '/merchandising-sample', '/order-workflow', '/modules/merchandising-overview', '/modules/merchandising', '/merchandising', '/modules/production-lots', '/modules/order-entry', '/orders/new'],
    subItems: [
      { name: 'Dashboard', href: '/modules/merchandising-overview' },
      { name: 'Order Entry', href: '/modules/order-entry' },
      { name: 'Order Workflow', href: '/order-workflow' },
      { name: 'Bulk Merchandising', href: '/merchandising-bulk' },
      { name: 'Production Lots', href: '/modules/production-lots' },
      { name: 'Sample Merchandising', href: '/merchandising-sample' },
    ]
  },
  {
    deptId: 'sample-room',
    deptName: 'Sample Room',
    matchPrefixes: ['/modules/sample-room'],
    subItems: [
      { name: 'Dashboard', href: '/modules/sample-room/board' },
      { name: 'Samples', href: '/modules/sample-room' },
      { name: 'Monthly Schedule', href: '/modules/sample-room/schedule' },
    ]
  },
  {
    deptId: 'trims',
    deptName: 'Trims & Accessories Store',
    matchPrefixes: ['/modules/trims'],
    subItems: []
  },
  {
    deptId: 'central-planning',
    deptName: 'Central Planning',
    matchPrefixes: ['/modules/central-planning', '/modules/ta', '/modules/planning-approvals', '/modules/capacity', '/modules/sewing-planning', '/modules/subcontract'],
    subItems: [
      { name: 'Planning Board', href: '/modules/central-planning' },
      { name: '1. Approval and Release', href: '/modules/planning-approvals' },
      { name: '2. TNA Plan', href: '/modules/ta' },
      { name: '3. Capacity Plan', href: '/modules/capacity' },
      { name: '4. Sewing Line Gantt Chart', href: '/modules/sewing-planning' },
      { name: '5. Line Plan & Shipment Follow-up', href: '/modules/sewing/line-plan' },
      { name: '6. Subcontract Follow-up', href: '/modules/subcontract' },
    ]
  },
  {
    deptId: 'yarn-knitting',
    deptName: 'Yarn Store & Knitting',
    matchPrefixes: ['/modules/yarn-knitting', '/modules/yarn', '/modules/yarn-store', '/modules/knitting'],
    subItems: [
      { name: 'Yarn Store', href: '/modules/yarn-store' },
      { name: 'Yarn Purchasing', href: '/modules/yarn' },
      { name: 'Knitting', href: '/modules/knitting' },
    ]
  },
  {
    deptId: 'dyeing-lab',
    deptName: 'Dyeing Lab',
    matchPrefixes: ['/modules/dyeing-lab'],
    subItems: []
  },
  {
    deptId: 'dyeing',
    deptName: 'Dyeing',
    matchPrefixes: ['/modules/dyeing', '/modules/dyeing-machine-loading', '/modules/fabric-finishing'],
    subItems: [
      { name: 'Program & Machines', href: '/modules/dyeing/entry' },
      { name: 'Report Dashboard', href: '/modules/dyeing' },
    ]
  },
  {
    deptId: 'testing-lab',
    deptName: 'Testing Lab',
    matchPrefixes: ['/modules/testing-lab'],
    subItems: []
  },
  {
    deptId: 'fabric-quality',
    deptName: 'Fabric Quality',
    matchPrefixes: ['/modules/fabric-quality'],
    subItems: []
  },
  {
    deptId: 'finished-fabric',
    deptName: 'Finished Fabric Store',
    matchPrefixes: ['/modules/finished-fabric'],
    subItems: [
      { name: 'Stock & Challans', href: '/modules/finished-fabric/entry' },
      { name: 'Report Dashboard', href: '/modules/finished-fabric' },
    ]
  },
  {
    deptId: 'cutting',
    deptName: 'Cutting & Input Management',
    matchPrefixes: ['/modules/cutting'],
    subItems: [
      { name: 'Cutting & Input', href: '/modules/cutting' },
      { name: 'Lay Plan', href: '/modules/cutting/lay' },
    ]
  },
  {
    deptId: 'sewing',
    deptName: 'Sewing & Finishing',
    matchPrefixes: ['/modules/sewing', '/modules/finishing', '/modules/shipment'],
    subItems: [
      { name: 'Hourly Sewing Entry', href: '/modules/sewing/entry' },
      { name: 'Line Plan & Shipment Follow-up', href: '/modules/sewing/line-plan' },
      { name: 'Sewing Board', href: '/modules/sewing' },
      { name: 'Sewing Line Gantt Chart', href: '/modules/sewing-planning' },
      { name: 'Finishing & Packing', href: '/modules/finishing' },
      { name: 'Shipment', href: '/modules/shipment' },
    ]
  },
  {
    deptId: 'quality',
    deptName: 'Garments Quality',
    matchPrefixes: ['/quality', '/modules/garment-quality', '/modules/quality-history'],
    subItems: [
      { name: 'Quality Checks', href: '/quality' },
      { name: 'Quality History', href: '/modules/quality-history' },
    ]
  },
  {
    deptId: 'ie',
    deptName: 'Industrial & Production Engineering',
    matchPrefixes: [
      '/modules/ie-overview', '/modules/kpi-board', '/modules/ie-bulletin',
      '/modules/ie-daily-target', '/modules/ie-mis-import', '/modules/ie-npt',
      '/modules/ie-qco', '/modules/ie-line-performance', '/modules/ie-responsibility',
      '/modules/ie-skill-matrix', '/modules/ie-production-checkpoints', '/modules/ie-readiness', '/modules/kaizen', '/modules/ie-reports'
    ],
    subItems: [
      { name: 'Lines & Targets', href: '/modules/ie-overview' },
      { name: 'Bulletin', href: '/modules/ie-bulletin' },
      { name: 'Skill Matrix', href: '/modules/ie-skill-matrix' },
      { name: 'Responsible People', href: '/modules/ie-responsibility' },
      { name: 'Kaizen', href: '/modules/kaizen' },
      { name: 'Factory KPI', href: '/modules/kpi-board' },
    ]
  },
  {
    deptId: 'mis-it',
    deptName: 'MIS & IT',
    matchPrefixes: ['/modules/mis-it', '/floor-display', '/modules/reports', '/modules/lead-time-history', '/modules/maintenance'],
    subItems: [
      { name: 'Entry Status', href: '/modules/mis-it' },
      { name: 'Floor TV Live Display', href: '/floor-display' },
      { name: 'Reports', href: '/modules/reports' },
      { name: 'Lead Time', href: '/modules/lead-time-history' },
      { name: 'Machine Engineering', href: '/modules/maintenance' },
    ]
  },
  {
    deptId: 'admin-access',
    deptName: 'Admin Access Control',
    matchPrefixes: ['/modules/admin-access', '/modules/masters'],
    subItems: [
      { name: 'Users', href: '/modules/admin-access' },
      { name: 'Masters', href: '/modules/masters' },
    ]
  },
  {
    deptId: 'hr-compliance',
    deptName: 'HR Admin & Compliance',
    matchPrefixes: ['/modules/hr-admin-compliance'],
    subItems: []
  }
];

const PERSONAS = [
  { id: 'user-director', name: 'Managing Director / Factory Owner', role: 'DIRECTOR', assignedBuyer: 'ALL', tag: '👑 Managing Director / Owner', desc: 'Full Management Dashboard, plant governance & audit' },
  { id: 'user-imran', name: 'Md. Imran', role: 'MERCHANDISER', assignedBuyer: 'ONLY', tag: '⭐ Merchandiser: Imran (ONLY, 61 Jobs)', desc: 'Restricted entry to Merchandising area only' },
  { id: 'user-head', name: 'Tariqul Islam', role: 'HEAD_MERCHANDISER', assignedBuyer: 'ALL', tag: '👑 Head Merchandiser & Admin', desc: 'Full access across all 2,000 jobs' },
  { id: 'user-basir', name: 'Basir Hossain', role: 'MERCHANDISER', assignedBuyer: 'OVS', tag: 'Merchandiser: Basir (OVS, 64 Jobs)', desc: 'OVS buyer follow-up' },
  { id: 'user-cad', name: 'Rafiqul Islam', role: 'CAD_SPECIALIST', assignedBuyer: 'ALL', tag: '📐 CAD Specialist', desc: 'Marker & Consumption entry' },
  { id: 'user-ie', name: 'Engr. Kabir Hossain', role: 'IE_SPECIALIST', assignedBuyer: 'ALL', tag: '⚙️ Central IE Specialist', desc: 'Bulletin & SMV targets' },
  { id: 'user-lab', name: 'Dr. Nazrul Islam', role: 'LAB_HEAD', assignedBuyer: 'ALL', tag: '🧪 Dyeing Lab Chief', desc: 'Lab Dip shade match' },
  { id: 'user-planning', name: 'Shahidul Alam', role: 'PLANNING_HEAD', assignedBuyer: 'ALL', tag: '📅 Central Planning Head', desc: 'T&A Approval & Mill Dispatch' }
];

if (typeof window !== 'undefined') readStoredLimits();

export default function Shell({ children, title, eyebrow }: { children: React.ReactNode; title: string; eyebrow?: string }) {
  const pathname = usePathname(), router = useRouter();
  const [pageName, setPageName] = useState<string | null>(null);
  const [user, setUser] = useState<any>(null);
  /** true when the name and roles came from the server, not from this browser */
  const [serverUser, setServerUser] = useState(false);
  const [query, setQuery] = useState('');
  /** A new round draws the page again with the limits that the server just sent. */
  const [limitsRound, setLimitsRound] = useState(0);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [pendingTasksCount, setPendingTasksCount] = useState<number>(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  // Phone (≤760px): the sidebar is hidden; ☰ opens it as a slide-in drawer instead of collapsing it
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const isPhone = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 760px)').matches;

  // Day / Night mode & personal appearance settings
  const syncThemeToFrames = (t: 'light' | 'dark') => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = t;
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.querySelectorAll('iframe').forEach((frame) => {
      try {
        frame.contentWindow?.postMessage({ type: 'nos-theme', theme: t }, '*');
        const doc = frame.contentDocument;
        if (doc?.documentElement) {
          doc.documentElement.dataset.theme = t;
          doc.documentElement.classList.toggle('dark', t === 'dark');
          doc.body?.classList.toggle('night', t === 'dark');
          doc.body?.classList.toggle('dark', t === 'dark');
        }
      } catch {}
    });
  };

  useEffect(() => {
    let t: 'light' | 'dark' = 'light';
    try {
      const display = loadDisplay();
      t = display.theme;
      applyDisplay(display);
    } catch {}
    setTheme(t);
    syncThemeToFrames(t);
    const timer = setTimeout(() => syncThemeToFrames(loadDisplay().theme), 600);
    // The server knows the limits of the factory and the display of this user on every computer.
    let here = true;
    syncSettings().then(({ limits, display }) => {
      if (!here) return;
      if (limits) setLimitsRound((n) => n + 1);
      if (display) { applyDisplay(display); setTheme(display.theme); syncThemeToFrames(display.theme); }
    });

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'nos-theme') {
        const val = e.newValue === 'dark' ? 'dark' : 'light';
        setTheme(val);
        syncThemeToFrames(val);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => {
      here = false;
      clearTimeout(timer);
      window.removeEventListener('storage', handleStorage);
    };
  }, [pathname]);

  const toggleTheme = () => {
    const t = theme === 'dark' ? 'light' : 'dark';
    setTheme(t);
    syncThemeToFrames(t);
    saveDisplay({ ...loadDisplay(), theme: t }).catch(() => undefined);
  };

  // Sidebar Collapse Persistence
  useEffect(() => {
    try {
      const saved = localStorage.getItem('nos-sidebar-collapsed');
      if (saved === '1') setSidebarCollapsed(true);
    } catch {}
  }, []);

  useEffect(() => { setMobileNavOpen(false); }, [pathname]);
  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileNavOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  const toggleSidebar = () => {
    if (isPhone()) { setMobileNavOpen(o => !o); return; }
    setSidebarCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('nos-sidebar-collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const [jobJumpNo, setJobJumpNo] = useState('');
  const [personaOpen, setPersonaOpen] = useState(false);
  const [activePersonaId, setActivePersonaId] = useState('user-head');
  const personaRef = useRef<HTMLDivElement>(null);

  // Global search suggestions state
  const [searchHits, setSearchHits] = useState<any[]>([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('nos-active-persona-id');
      if (saved) setActivePersonaId(saved);
    } catch {}
  }, []);

  const switchPersona = (pId: string) => {
    const p = PERSONAS.find(x => x.id === pId);
    if (!p) return;
    setActivePersonaId(pId);
    try {
      localStorage.setItem('nos-active-persona-id', pId);
      localStorage.setItem('nos-active-merchandiser-id', pId);
      localStorage.setItem('nos-active-buyer-scope', p.assignedBuyer);
      localStorage.setItem('nos-user-role', p.role);
    } catch {}
    setPersonaOpen(false);
    window.location.reload();
  };

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (personaRef.current && !personaRef.current.contains(e.target as Node)) {
        setPersonaOpen(false);
      }
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setShowSearchDropdown(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Favorites & Recent pages (Task 3f)
  const [favorites, setFavorites] = useState<{ href: string; name: string }[]>([]);
  const [recentPages, setRecentPages] = useState<{ href: string; name: string }[]>([]);

  const allKnownPages = useMemo(() => {
    const map = new Map<string, string>();
    MAIN_NAVIGATION_ITEMS.forEach((i) => map.set(i.href, i.name));
    DEPARTMENT_NAVIGATION_ITEMS.forEach((i) => map.set(i.href, i.name));
    DEPARTMENT_TOP_NAVS.forEach((d) => d.subItems.forEach((s) => map.set(s.href, s.name)));
    return map;
  }, []);

  useEffect(() => {
    try {
      const favRaw = localStorage.getItem('nos-favorites-v1');
      if (favRaw) setFavorites(JSON.parse(favRaw));
      else {
        const seed = [
          { href: '/modules/dyeing', name: 'Dyeing' },
          { href: '/modules/finished-fabric', name: 'Finished Fabric Store' },
        ];
        setFavorites(seed);
      }
      const recRaw = localStorage.getItem('nos-recent-v1');
      const prevRec: { href: string; name: string }[] = recRaw ? JSON.parse(recRaw) : [];
      const pageLabel = allKnownPages.get(pathname) || title;
      if (pathname && pathname !== '/login') {
        const updatedRec = [
          { href: pathname, name: pageLabel },
          ...prevRec.filter((r) => r.href !== pathname && r.name !== pageLabel),
        ].slice(0, 4);
        setRecentPages(updatedRec);
        localStorage.setItem('nos-recent-v1', JSON.stringify(updatedRec));
      } else {
        setRecentPages(prevRec.slice(0, 4));
      }
    } catch {}
  }, [pathname, title, allKnownPages]);

  const isCurrentFavorite = useMemo(
    () => favorites.some((f) => f.href === pathname),
    [favorites, pathname],
  );

  const toggleFavoriteCurrent = () => {
    const label = allKnownPages.get(pathname) || title;
    const exists = favorites.some((f) => f.href === pathname);
    const next = exists
      ? favorites.filter((f) => f.href !== pathname)
      : [{ href: pathname, name: label }, ...favorites].slice(0, 8);
    setFavorites(next);
    try {
      localStorage.setItem('nos-favorites-v1', JSON.stringify(next));
    } catch {}
  };

  // Find active department top nav configuration
  const activeTopNavConfig = useMemo(() => {
    return DEPARTMENT_TOP_NAVS.find(cfg => {
      return cfg.matchPrefixes.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
    }) || null;
  }, [pathname]);

  // Header: company › section, then the page name. The section is left out where it would only repeat the page name.
  const header = useMemo((): { section: { name: string; href?: string } | null; page: string } => {
    if (pathname?.startsWith('/jobs/')) return { section: { name: 'Job 360', href: '/jobs' }, page: `Job ${decodeURIComponent(pathname.slice('/jobs/'.length))}` };
    const section = activeTopNavConfig?.deptName ?? DEPARTMENT_NAVIGATION_ITEMS.find((d) => d.matchPrefixes?.some((x) => pathname === x || pathname?.startsWith(`${x}/`)))?.name;
    const sub = activeTopNavConfig?.subItems.find((x) => x.href === pathname)?.name.replace(/^\d+\.\s*/, '');
    const page = pageName ?? sub ?? title;
    const plain = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
    return { section: section && plain(section) !== plain(page) ? { name: section } : null, page };
  }, [pathname, activeTopNavConfig, pageName, title]);

  // Fetch pending tasks count (only logged-in user's own pending work)
  useEffect(() => {
    let on = true;
    api('/tasks/count').then((r: any) => (typeof r?.open === 'number' ? r.open : api('/tasks/my').then((l: any) => (Array.isArray(l) ? l.length : 0)))).catch(() => 0).then((n: number) => { if (on) setPendingTasksCount(n); });
    return () => { on = false; };
  }, [pathname]);

  // Live debounce search
  useEffect(() => {
    const q = jobJumpNo.trim();
    if (!q) {
      setSearchHits([]);
      setShowSearchDropdown(false);
      return;
    }
    const timer = setTimeout(() => {
      // The real server answers with a list; without a server the sample search answers with { jobs }.
      api(`/management/search?q=${encodeURIComponent(q)}`)
        .then((res: any) => (Array.isArray(res) ? { jobs: res } : api(`/jobs?q=${encodeURIComponent(q)}`)))
        .then((res: any) => {
          if (res?.jobs && Array.isArray(res.jobs)) {
            setSearchHits(res.jobs.slice(0, 8));
            setShowSearchDropdown(true);
          }
        })
        .catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [jobJumpNo]);

  useEffect(() => {
    api('/auth/me').then((data: any) => {
      if (data?.user) {
        if (data.user.roles?.includes('BUYER')) { window.location.replace('/buyer'); return; } // the server refuses a buyer everything else
        setUser(data.user);
        setServerUser(true);
        // Pages read the role from storage: keep it equal to the server's.
        try {
          localStorage.setItem('nos-active-persona-id', data.user.id);
          localStorage.setItem('nos-user-role', data.user.roles?.includes('ADMIN') ? 'ADMIN' : data.user.roles?.[0] || '');
        } catch {}
        return;
      }
      // Preview without a server: show whoever signed in on this browser.
      try { setUser(JSON.parse(localStorage.getItem('nfl_user') || 'null')); } catch {}
    }).catch(() => {});
    // The embedded pages read the token from storage, so keep it fresh before it runs out (15 minutes).
    const timer = setInterval(refreshSession, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);

  const roles = user?.roles || [];
  const activePersona = PERSONAS.find(p => p.id === activePersonaId) || PERSONAS[0];
  const shownName: string = (serverUser && user?.name) || activePersona.name;
  const shownRole = String((serverUser && user?.roles?.[0]) || activePersona.role).replace(/_/g, ' ');
  const isManagementUser = useMemo(() => {
    const rList = [...(roles || []).map((r: any) => String(r).toUpperCase()), String(user?.role || '').toUpperCase(), serverUser ? '' : String(activePersona?.role || '').toUpperCase()];
    return rList.some(r => ['DIRECTOR', 'OWNER', 'MANAGEMENT_HEAD', 'MANAGEMENT', 'ADMIN'].includes(r));
  }, [roles, user, activePersona, serverUser]);

  // Active link detection
  const isItemActive = (item: SidebarItem) => {
    if (item.href === '/') return pathname === '/';
    if (pathname === item.href) return true;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
    }
    return pathname.startsWith(`${item.href}/`);
  };


  // Filter department items based on query
  const filteredDepartments = useMemo(() => {
    if (!query.trim()) return DEPARTMENT_NAVIGATION_ITEMS;
    const q = query.toLowerCase().trim();
    return DEPARTMENT_NAVIGATION_ITEMS.filter(item =>
      item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div className={`shell ${sidebarCollapsed ? 'sidebar-collapsed' : ''} ${mobileNavOpen ? 'mobile-nav-open' : ''}`}>
      {mobileNavOpen && <div className="mobile-nav-backdrop" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />}
      <GlobalStickyScrollbar />

      {/* Persistent Enterprise Sidebar */}
      <aside className="sidebar">
        {/* Sidebar Header with Company Name & Hamburger */}
        <div className="brand-wrap">
          <img
            className="brand-logo"
            src="/branding/northern-fashions-logo.jpg"
            alt="Northern Fashions Limited"
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="brand" title={COMPANY}>{COMPANY}</div>
            <div className="brand-sub">NFL Pulse ERP · Operations Control</div>
          </div>
        </div>

        {/* Module Quick Find */}
        <div className="sidebar-search">
          <span>🔍</span>
          <input
            placeholder="Find department..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Find department"
          />
        </div>

        {/* Text-Only Enterprise Menu */}
        <nav className="nav text-only-nav">
          {!query && favorites.length > 0 && (
            <div className="nav-section-block">
              <div className="nav-section-title">Favorites</div>
              {favorites.map((fav) => (
                <Link
                  key={`fav-${fav.href}`}
                  className={pathname === fav.href ? 'nav-link text-nav-link active' : 'nav-link text-nav-link'}
                  href={fav.href}
                  title={fav.name}
                >
                  <span className="nav-label">★ {fav.name}</span>
                </Link>
              ))}
            </div>
          )}

          {!query && recentPages.length > 0 && (
            <div className="nav-section-block">
              <div className="nav-section-title">Recent</div>
              {recentPages.map((rec) => (
                <Link
                  key={`rec-${rec.href}`}
                  className={pathname === rec.href ? 'nav-link text-nav-link active' : 'nav-link text-nav-link'}
                  href={rec.href}
                  title={rec.name}
                >
                  <span className="nav-label">{rec.name}</span>
                </Link>
              ))}
            </div>
          )}

          {!query && (
            <div className="nav-section-block">
              <div className="nav-section-title">Main Navigation</div>
              {MAIN_NAVIGATION_ITEMS.map((item) => {
                if (item.requiresManagement && !isManagementUser) return null;
                const activeClass = isItemActive(item) ? 'nav-link text-nav-link active' : 'nav-link text-nav-link';
                return (
                  <Link
                    key={item.id}
                    className={activeClass}
                    href={item.href}
                    title={item.name}
                  >
                    <span className="nav-label">{item.name}</span>
                    {item.id === 'job360' && item.badge && (
                      <span className="nav-badge-pill primary">{item.badge}</span>
                    )}
                    {item.id === 'tasks' && pendingTasksCount > 0 && (
                      <span className="nav-badge-pill danger">{pendingTasksCount}</span>
                    )}
                  </Link>
                );
              })}
            </div>
          )}

          <div className="nav-section-block" style={{ marginTop: query ? 0 : '10px' }}>
            {!query && <div className="nav-section-title">Department Navigation</div>}
            {filteredDepartments.map((item) => {
              const activeClass = isItemActive(item) ? 'nav-link text-nav-link active' : 'nav-link text-nav-link';
              return (
                <Link
                  key={item.id}
                  className={activeClass}
                  href={item.href}
                  title={item.name}
                >
                  <span className="nav-label">{item.name}</span>
                </Link>
              );
            })}

          </div>
        </nav>

        {/* Sidebar Footer */}
        <div className="sidebar-foot">
          <span className="system-dot" />
          <div>
            <strong>Northern Fashions Live</strong>
            <span>Active Plant System</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main">
        <PagePrintHead title={[header.section?.name, header.page].filter(Boolean).join(': ')} />
        {/* Standardized Global Top Header */}
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
            {/* Hamburger toggle button (visible when sidebar is collapsed or on smaller screens) */}
            <button
              type="button"
              className="topbar-hamburger-btn"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              aria-label="Toggle Sidebar"
            >
              ☰
            </button>

            <div>
              <PagePath section={header.section} />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h1>{header.page}</h1>
                <button
                  type="button"
                  onClick={toggleFavoriteCurrent}
                  title={isCurrentFavorite ? 'Remove from Favorites' : 'Pin page to Favorites'}
                  aria-label="Toggle Favorite"
                  style={{
                    background: 'transparent',
                    border: 0,
                    cursor: 'pointer',
                    fontSize: '15px',
                    color: isCurrentFavorite ? '#f59e0b' : '#94a3b8',
                    padding: '2px 4px',
                  }}
                >
                  {isCurrentFavorite ? '★' : '☆'}
                </button>
              </div>
            </div>
          </div>

          <div className="top-actions">
            {/* Compact "My pending tasks" top button with count badge (Task 3e) */}
            <Link
              href="/my-pending-work"
              className="btn btn-secondary topbar-pending-btn"
              style={{
                display: 'inline-flex',
                flexShrink: 0,
                alignItems: 'center',
                gap: '6px',
                padding: '6px 10px',
                fontSize: '12px',
                fontWeight: 650,
                borderRadius: '8px',
                textDecoration: 'none',
              }}
              title="My pending tasks"
            >
              <span>My tasks</span>
              <span
                style={{
                  background: pendingTasksCount > 0 ? '#dc2626' : '#64748b',
                  color: '#ffffff',
                  borderRadius: '999px',
                  padding: '1px 6px',
                  fontSize: '10.5px',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {pendingTasksCount}
              </span>
            </Link>


            {/* Global Jump To Job Search Box */}
            <div ref={searchContainerRef} className="topbar-search" style={{ position: 'relative' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                background: 'var(--card-bg, #ffffff)',
                border: '1px solid var(--border, #cbd5e1)',
                borderRadius: '8px',
                padding: '2px 8px',
                height: '36px'
              }}>
                <span style={{ fontSize: '12px', color: '#64748b', marginRight: '6px' }}>🔍</span>
                <input
                  type="text"
                  placeholder="Job No"
                  value={jobJumpNo}
                  onChange={(e) => setJobJumpNo(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && jobJumpNo.trim()) {
                      window.location.href = `/jobs?q=${encodeURIComponent(jobJumpNo.trim())}`;
                    }
                  }}
                  style={{
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    fontSize: '12px',
                    width: '120px',
                    color: 'inherit'
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    if (jobJumpNo.trim()) {
                      window.location.href = `/jobs?q=${encodeURIComponent(jobJumpNo.trim())}`;
                    }
                  }}
                  style={{
                    background: '#2563eb',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '2px 8px',
                    fontSize: '11px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  GO
                </button>
              </div>

              {/* Autocomplete suggestions dropdown */}
              {showSearchDropdown && (
                <div style={{
                  position: 'absolute',
                  top: '105%',
                  left: 0,
                  width: '320px',
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.5)',
                  zIndex: 55,
                  overflow: 'hidden'
                }}>
                  <div style={{ padding: '6px 10px', background: '#1e293b', borderBottom: '1px solid #334155', fontSize: '10px', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Matching Jobs ({searchHits.length})</span>
                    <span>Enter to Go</span>
                  </div>
                  {searchHits.map((h: any) => (
                    <Link
                      key={h.id || h.jobNo}
                      href={`/jobs/${encodeURIComponent(h.jobNo)}`}
                      onClick={() => setShowSearchDropdown(false)}
                      style={{
                        display: 'block',
                        padding: '8px 10px',
                        borderBottom: '1px solid rgba(255,255,255,0.06)',
                        textDecoration: 'none',
                        color: '#fff',
                        transition: 'background 0.1s ease'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.08)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '12px', color: '#60a5fa' }}>{displayJobNo(h.jobNo, h.buyer)}</strong>
                        <span style={{ fontSize: '10px', background: 'rgba(59,130,246,0.2)', color: '#93c5fd', padding: '1px 5px', borderRadius: '3px' }}>{h.buyer}</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#cbd5e1', marginTop: '2px', display: 'flex', justifyContent: 'space-between' }}>
                        <span>Style: {h.styleNo || '—'}</span>
                        <span style={{ color: '#94a3b8' }}>Order: {Number(h.orderQty || 0).toLocaleString()} pcs</span>
                      </div>
                    </Link>
                  ))}
                  {searchHits.length === 0 && (
                    <div style={{ padding: '10px', fontSize: '11px', color: '#94a3b8', textAlign: 'center' }}>
                      No jobs matching &quot;{jobJumpNo}&quot;
                    </div>
                  )}
                  <Link
                    href={`/jobs?q=${encodeURIComponent(jobJumpNo.trim())}`}
                    onClick={() => setShowSearchDropdown(false)}
                    style={{
                      display: 'block',
                      padding: '7px',
                      textAlign: 'center',
                      background: '#1e293b',
                      fontSize: '11px',
                      fontWeight: 700,
                      color: '#38bdf8',
                      textDecoration: 'none'
                    }}
                  >
                    View All Results in All Jobs →
                  </Link>
                </div>
              )}
            </div>



            {/* Signed-in user: name and role, opens the own settings. The role preview list shows only when no server is running. */}
            <div ref={personaRef} style={{ position: 'relative' }}>
              <button
                type="button"
                className="user-badge"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'none',
                  border: '1px solid var(--border, #cbd5e1)',
                  borderRadius: '8px',
                  padding: '4px 8px',
                  cursor: 'pointer'
                }}
                onClick={() => (serverUser ? router.push('/settings') : setPersonaOpen(!personaOpen))}
                title={serverUser ? 'My settings' : 'Account'}
                aria-label={serverUser ? 'My settings' : 'Account'}
                aria-expanded={serverUser ? undefined : personaOpen}
              >
                <div className="user-avatar" style={{ background: '#2563eb', color: '#fff', width: '24px', height: '24px', borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: '11px', fontWeight: 700 }}>
                  {shownName[0]}
                </div>
                <div style={{ textAlign: 'left', lineHeight: 1.1 }}>
                  <div style={{ fontSize: '11px', fontWeight: 700 }}>{shownName}{serverUser ? '' : ' ▾'}</div>
                  <div style={{ fontSize: '9px', color: '#64748b' }}>{shownRole}</div>
                </div>
              </button>

              {personaOpen && (
                <div style={{
                  position: 'absolute',
                  top: '110%',
                  right: 0,
                  width: '280px',
                  background: '#0f172a',
                  border: '1px solid #334155',
                  borderRadius: '8px',
                  boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                  zIndex: 55,
                  padding: '6px 0',
                  color: '#fff'
                }}>
                  {!serverUser && PERSONAS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => switchPersona(p.id)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '8px 12px',
                        background: p.id === activePersonaId ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
                        border: 'none',
                        color: '#fff',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '2px',
                        borderBottom: '1px solid rgba(255,255,255,0.04)'
                      }}
                    >
                      <div style={{ fontSize: '12px', fontWeight: 700 }}>{p.tag}</div>
                      <div style={{ fontSize: '10px', color: '#94a3b8' }}>{p.desc}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Theme Day / Night Toggle at Extreme Right Corner */}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={toggleTheme}
              title="Toggle Day / Night mode"
              style={{ padding: '6px 12px', fontSize: '13px', fontWeight: 650, borderRadius: '6px' }}
            >
              {theme === 'dark' ? '☀️ Day' : '🌙 Night'}
            </button>

            {/* Always in sight, so that another user can sign in on the same PC, phone or TV */}
            <button type="button" className="btn btn-secondary topbar-logout" onClick={signOut}><LogOut size={15} aria-hidden />Logout</button>
          </div>
        </header>

        {/* Standardized Global Department Top Sub-Navigation Bar */}
        {activeTopNavConfig && activeTopNavConfig.subItems && activeTopNavConfig.subItems.length > 0 && (
          <nav className="global-dept-subnav" aria-label={`${activeTopNavConfig.deptName} sub-navigation`}>
            {activeTopNavConfig.subItems.map((sub) => {
              const isActiveSub = pathname === sub.href;
              return (
                <Link
                  key={sub.href}
                  href={sub.href}
                  className={`dept-subnav-btn ${isActiveSub ? 'active' : ''}`}
                >
                  {sub.name}
                </Link>
              );
            })}
          </nav>
        )}

        <div key={`${pathname} ${limitsRound}`} className="erp-page-entrance erp-stagger-container">
          <PageNameContext.Provider value={setPageName}>{children}</PageNameContext.Provider>
        </div>
      </main>
    </div>
  );
}
