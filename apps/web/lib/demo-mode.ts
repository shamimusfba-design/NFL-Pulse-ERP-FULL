/**
 * Demo mode of the free site (Settings). page.js of the site writes it on <html> before a page draws. "off" is real entry from an empty
 * start. On the factory's own server it is not there, so nothing made up can show.
 */
export const demoMode = (): 'on' | 'off' | null => { const m = typeof document === 'undefined' ? undefined : document.documentElement.dataset.demo; return m === 'on' || m === 'off' ? m : null; };
