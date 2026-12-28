import {
  BadgeCheck, Cable, CalendarRange, ClipboardCheck, Droplets, FileSpreadsheet, FlaskConical, Gauge, Grid3x3, LayoutDashboard, ListTodo, LucideIcon, MonitorCog, Package, PackageCheck, RadioTower, RefreshCw,
  Paintbrush, Printer, Ruler, Scissors, SearchCheck, Settings, Shirt, ShoppingBag, Smartphone, Spool, TestTubes, UserCog, Users, Warehouse, Wrench,
} from 'lucide-react';

export const SECTION_ICON: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, 'nfl-live': RadioTower, RefreshCw, jobs: SearchCheck, tasks: ListTodo,
  merchandising: ShoppingBag, 'sample-room': Shirt, cad: Ruler, technical: Wrench,
  'central-planning': CalendarRange,
  'yarn-store': Spool, 'greige-store': Warehouse, 'dyeing-lab': FlaskConical, dyeing: Droplets, 'testing-lab': TestTubes, 'fabric-quality': BadgeCheck, 'finished-fabric': PackageCheck, trims: Package,
  knitting: Grid3x3, cutting: Scissors, printing: Paintbrush, embroidery: Cable, sewing: Shirt,
  'floor-entry': Smartphone, quality: ClipboardCheck, ie: Gauge,
  'mis-it': MonitorCog, 'hr-compliance': Users, 'forms-print': Printer, 'data-import': FileSpreadsheet, 'nfl-live-data': RefreshCw, 'admin-access': UserCog, settings: Settings,
};
