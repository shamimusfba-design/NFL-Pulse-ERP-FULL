/** The TVs of the stores and the sample room: their login opens its board in full screen; Back on the remote leads to the menus. */
const BOARDS: Record<string, string> = { TRIMS_STORE: '/modules/trims?tab=TV&full=1', FINISHED_FABRIC_STORE: '/modules/finished-fabric/entry?tab=TV&full=1', SAMPLE: '/modules/sample-room/tv?full=1' };

/** A TV by its name, or a weak device without touch. demo-site/page.js uses the same test. */
export const isTv = (nav: { userAgent: string; deviceMemory?: number; maxTouchPoints?: number } = navigator) => /\bTV\b|SmartTV|SMART-TV|GoogleTV|BRAVIA|AFT[A-Z]/i.test(nav.userAgent) || (nav.deviceMemory! <= 2 && !nav.maxTouchPoints);
export const tvBoardOf = (roles: string[]): string => roles.map((r) => BOARDS[r]).find(Boolean) || '';
