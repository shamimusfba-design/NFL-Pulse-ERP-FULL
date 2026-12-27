/** Says "something was saved" to the other open tabs of the ERP in this browser, so that their figures follow at once (components/ui/useFresh.ts). */
const NAME = 'nfl-erp-saved';
let channel: BroadcastChannel | null | undefined;
const open = () => (channel === undefined ? (channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME)) : channel);
export const isWrite = (path: string, method?: string) => !!method && !['GET', 'HEAD'].includes(method.toUpperCase()) && !path.startsWith('/auth/');
export function tellSaved() { try { open()?.postMessage(1); } catch { /* a closed channel: the pages still read again by themselves */ } }
export function onSaved(f: () => void) { const c = open(); c?.addEventListener('message', f); return () => c?.removeEventListener('message', f); }
