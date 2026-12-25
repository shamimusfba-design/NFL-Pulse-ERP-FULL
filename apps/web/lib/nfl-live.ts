import { NFL_LIVE_SIGN_OUT } from './api';

export const NFL_LIVE = 'https://nfllive.web.app';

/** An NFL Live employee ID. Only NFL Live knows these people, so its answer decides; other names are the ERP's own. */
export const isEmployeeId = (name: string) => /^\d{3,}$/.test(name.trim());

/** NFL Live signs out at its next opening. */
export function forgetNflLive() { try { localStorage.setItem(NFL_LIVE_SIGN_OUT, '1'); } catch { /* storage is off */ } }

export type NflLiveAnswer = { user: string } | { refused: string } | null;

/**
 * One sign-in for both: NFL Live is opened unseen and signs the person in itself, with its own checks (useErpSignIn there).
 * Its sign-in stays in this browser, so the NFL Live page is open afterwards. null when NFL Live does not answer.
 */
export function signInNflLive(id: string, password: string): Promise<NflLiveAnswer> {
  // Until this person is in, whoever used NFL Live here before must not stay signed in there.
  forgetNflLive();
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    let timer = 0;
    const done = (answer: NflLiveAnswer) => {
      window.clearTimeout(timer); window.removeEventListener('message', onMessage); frame.remove();
      if (answer && 'user' in answer) try { localStorage.removeItem(NFL_LIVE_SIGN_OUT); } catch { /* storage is off */ }
      resolve(answer);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== NFL_LIVE || e.source !== frame.contentWindow) return;
      if (e.data?.nflLive === 'signInReady') {
        window.clearTimeout(timer); timer = window.setTimeout(() => done(null), 15_000);
        frame.contentWindow?.postMessage({ erp: 'signIn', id: id.trim(), password }, NFL_LIVE);
      }
      if (e.data?.nflLive === 'signIn') done(typeof e.data.user === 'string' ? { user: e.data.user } : { refused: String(e.data.refused || '') });
    };
    window.addEventListener('message', onMessage);
    timer = window.setTimeout(() => done(null), 8_000);
    frame.src = `${NFL_LIVE}/?in=erp&signout=1&opened=${Date.now()}`;
    frame.title = 'NFL Live sign-in'; frame.tabIndex = -1; frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:0;bottom:0;border:0;opacity:0;pointer-events:none';
    document.body.append(frame);
  });
}
