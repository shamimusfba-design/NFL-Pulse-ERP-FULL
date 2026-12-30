/** The TVs of the stores, the sample room and the sewing and finishing floors: their login opens its board in full screen; Back on the remote leads to the menus. */
export const BOARDS: Record<string, string> = { TRIMS_STORE: '/modules/trims?tab=TV&full=1', FINISHED_FABRIC_STORE: '/modules/finished-fabric/entry?tab=TV&full=1', SAMPLE: '/modules/sample-room/tv?full=1', SEWING: '/floor-display?full=1', FINISHING: '/modules/finished-goods?full=1' };

/** A TV by its name, or a weak device without touch. demo-site/page.js uses the same test. */
export const isTv = (nav: { userAgent: string; deviceMemory?: number; maxTouchPoints?: number } = navigator) => /\bTV\b|SmartTV|SMART-TV|GoogleTV|BRAVIA|AFT[A-Z]/i.test(nav.userAgent) || (nav.deviceMemory! <= 2 && !nav.maxTouchPoints);
export const tvBoardOf = (roles: string[]): string => roles.map((r) => BOARDS[r]).find(Boolean) || '';
/** On the TV of the free site some boards show the figures of the day they were published (demo-site/page.js). That day, or '' where the figures are live. */
export const publishedDay = (): string => { const days = typeof document === 'undefined' ? '' : document.documentElement.dataset.tvDays; return (days && JSON.parse(days)[window.location.pathname]) || ''; };
