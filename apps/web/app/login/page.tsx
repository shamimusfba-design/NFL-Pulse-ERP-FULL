'use client';

import { AlertCircle, ArrowRight, CalendarDays, ChartColumnIncreasing, CheckCircle2, CircleCheckBig, Eye, EyeOff, LoaderCircle, Lock, Settings, ShieldCheck, UserRound, WifiOff, X, ZoomIn } from 'lucide-react';
import React, { FormEvent, KeyboardEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { forgetOpening, openNext, OpeningScene } from '../../components/shell/Opening';
import { Alert, Button } from '../../components/ui';
import { SIGNED_OUT } from '../../lib/api';
import { homeOf } from '../../lib/navigation';
import { forgetNflLive, isEmployeeId, signInNflLive } from '../../lib/nfl-live';
import { loadDisplay, syncSettings } from '../../lib/settings';
import { isTv, tvBoardOf } from '../../lib/tv';
import { Scene, Style } from './Scene';
import './login.css';

const FEATURES = [['Plan', CalendarDays], ['Produce', Settings], ['Track', ChartColumnIncreasing], ['Analyse', ZoomIn], ['Improve', CircleCheckBig]] as const;
const LOGO = <img className="np-logo" src="/branding/login/northern-group.webp" alt="Northern Group" width={800} height={526} />;

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ email?: string; password?: string }>({});
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [offline, setOffline] = useState(false);
  const page = useRef<HTMLElement>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);

  const [showForgotModal, setShowForgotModal] = useState(false);

  useEffect(() => {
    const check = () => setOffline(!navigator.onLine);
    check();
    window.addEventListener('online', check); window.addEventListener('offline', check);
    return () => { window.removeEventListener('online', check); window.removeEventListener('offline', check); };
  }, []);

  // The picture and the card follow the mouse a little. Not on a touch screen, a weak TV, or when the person wants less motion.
  useEffect(() => {
    const el = page.current!;
    if ((navigator as { deviceMemory?: number }).deviceMemory! <= 2) { el.dataset.calm = ''; return; }
    if (!matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) return;
    let frame = 0;
    const move = (e: globalThis.PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        el.style.setProperty('--mx', (e.clientX / innerWidth * 2 - 1).toFixed(3));
        el.style.setProperty('--my', (e.clientY / innerHeight * 2 - 1).toFixed(3));
      });
    };
    window.addEventListener('pointermove', move, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('pointermove', move); };
  }, []);

  const seeCapsLock = (e: KeyboardEvent) => setCapsLock(e.getModifierState('CapsLock'));

  useEffect(forgetOpening, []);
  // Remember me persistence
  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem('nfl_saved_login_email');
      if (savedEmail) {
        setEmail(savedEmail.replace(/@nfl\.local$/i, '@nflbd.com')); // the logins' domain until December 2026
        setRememberMe(true);
        passwordField.current?.focus();
      }
    } catch {}
  }, []);

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    const empty = { email: email.trim() ? undefined : 'Enter your email or employee ID', password: password ? undefined : 'Enter your password' };
    setMissing(empty);
    if (empty.email || empty.password) {
      setError(null);
      (empty.email ? emailField : passwordField).current?.focus();
      return;
    }

    setLoading(true);
    setError(null);

    if (rememberMe) {
      try {
        localStorage.setItem('nfl_saved_login_email', email.trim());
      } catch {}
    } else {
      try {
        localStorage.removeItem('nfl_saved_login_email');
      } catch {}
    }

    try {
      // The ERP's own logins (…@nflbd.com) are not known to NFL Live, which knows people by their employee ID.
      const nflLive = /@nflbd\.com$/i.test(email.trim()) ? Promise.resolve(null) : signInNflLive(email, password);
      if (isEmployeeId(email)) {
        const answer = await nflLive;
        if (!answer || 'refused' in answer) {
          setLoading(false);
          setError(answer?.refused || 'NFL Live does not answer, so the employee ID could not be checked. Try again.');
          return;
        }
      }

      let data: any = null;
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password })
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const parsed = await res.json().catch(() => null);
          if (res.ok && parsed?.accessToken) {
            data = parsed;
          } else {
            // The server answered and refused: never open a session, in NFL Live neither.
            void nflLive.then(forgetNflLive);
            setLoading(false);
            setError(parsed?.message || 'Invalid email or password');
            return;
          }
        }
      } catch {
        // No connection: data stays empty
      }

      // Only an answer of the sign-in service opens the ERP
      if (!data) {
        void nflLive.then(forgetNflLive);
        setLoading(false);
        setError('The sign-in service does not answer. Try again, or tell the IT department.');
        return;
      }

      await nflLive;
      await openWorkspace(data);
    } catch (err: any) {
      setLoading(false);
      setError(err?.message || 'Authentication service unreachable.');
    }
  }

  async function openWorkspace(data: any) {
    setOpened(true);
    localStorage.setItem('nfl_access_token', data.accessToken || 'session-token');
    localStorage.setItem('nfl_refresh_token', data.refreshToken || 'session-refresh-token');
    localStorage.setItem('nfl_user', JSON.stringify(data.user));
    localStorage.removeItem(SIGNED_OUT);

    const userRoles: string[] = (data.user.roles || []).map((r: any) => String(r).toUpperCase());
    const isDirectorOrAdmin = userRoles.some(r => ['DIRECTOR', 'OWNER', 'ADMIN', 'SUPER ADMIN'].includes(r));

    const persona = {
      id: data.user.id,
      name: data.user.name || 'Managing Director / Factory Owner',
      role: data.user.roles?.[0] || 'DIRECTOR',
      assignedBuyer: 'ALL',
      email: data.user.email,
      avatar: (data.user.name || 'MD').split(' ').map((p: string) => p[0]).join('').slice(0, 2).toUpperCase(),
      department: isDirectorOrAdmin ? 'Executive Management' : 'Operations'
    };
    localStorage.setItem('nos_active_persona', JSON.stringify(persona));
    localStorage.setItem('nos-active-persona-id', data.user.id);
    localStorage.setItem('nos-user-role', persona.role);

    const wanted = syncSettings(true).then(() => loadDisplay().startPage).catch(() => '');
    const startPage = await Promise.race([wanted, new Promise<string>((r) => setTimeout(() => r(''), 2000))]);
    if (!userRoles.includes('BUYER') && !isTv()) openNext();
    window.location.href = userRoles.includes('BUYER') ? '/buyer' : (isTv() && tvBoardOf(userRoles)) || startPage || homeOf(userRoles);
  }

  function startRipple(e: PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    setRipple({ x: e.clientX - box.left, y: e.clientY - box.top, key: Date.now() });
  }

  return (
    <main className="np" ref={page}>
      <Scene />
      <header className="np-brand">
        <div className="np-ground">{LOGO}</div>
        <h1>Northern Pulse <span>ERP</span></h1>
        <p>Clothing the <span>world in <Style /></span></p>
      </header>
      <div className="np-place">
        <form className="np-card" onSubmit={handleFormSubmit} noValidate aria-busy={loading}>
          <i className="np-ring" aria-hidden />
          <div className="np-glass">
            <svg className="np-corners" viewBox="0 0 520 690" preserveAspectRatio="none" aria-hidden>
              <path d="M320 0C420 10 480 60 520 170V0Z" /><path d="M0 560C40 640 110 670 210 690H0Z" />
              <path d="M280 0C410 20 480 90 520 215M0 520C40 625 130 675 250 690" />
            </svg>
            {LOGO}
            <h2>Welcome Back</h2>
            <p className="np-sub">Sign in to continue</p>
            {offline && <p className="np-note" role="status"><WifiOff size={17} aria-hidden />No network. Check the Wi-Fi or cable.</p>}
            {error && <p className="np-note" role="alert"><AlertCircle size={17} aria-hidden />{error}</p>}
            {opened && <p className="np-note np-good" role="status"><CheckCircle2 size={17} aria-hidden />Signed in. Opening Northern Pulse ERP.</p>}
            <div className="np-field">
              <UserRound size={20} aria-hidden />
              <input id="login-email" ref={emailField} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus placeholder=" " value={email} onChange={(e) => { setEmail(e.target.value); setMissing((m) => ({ ...m, email: undefined })); }} disabled={loading} aria-invalid={!!missing.email} aria-describedby={missing.email ? 'login-email-missing' : undefined} />
              <label htmlFor="login-email">Email or Employee ID</label>
            </div>
            {missing.email && <small id="login-email-missing" className="np-missing" role="alert">{missing.email}</small>}
            <div className="np-field">
              <Lock size={20} aria-hidden />
              <input id="login-password" ref={passwordField} type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder=" " value={password} onChange={(e) => { setPassword(e.target.value); setMissing((m) => ({ ...m, password: undefined })); }} onKeyDown={seeCapsLock} onKeyUp={seeCapsLock} onBlur={() => setCapsLock(false)} disabled={loading} aria-invalid={!!missing.password} aria-describedby={missing.password ? 'login-password-missing' : capsLock ? 'login-caps' : undefined} />
              <label htmlFor="login-password">Password</label>
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <Eye size={20} /> : <EyeOff size={20} />}</button>
            </div>
            {missing.password && <small id="login-password-missing" className="np-missing" role="alert">{missing.password}</small>}
            {capsLock && <small id="login-caps" className="np-caps" role="status">Caps Lock is on</small>}
            <div className="np-row">
              <label><input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />Remember me</label>
              <button type="button" onClick={() => setShowForgotModal(true)}>Forgot password?</button>
            </div>
            <button type="submit" id="btn-login-submit" className="np-submit" disabled={loading} onPointerDown={startRipple}>
              {ripple && <i key={ripple.key} className="np-ripple" style={{ left: ripple.x, top: ripple.y }} />}
              <span>{opened ? <CheckCircle2 size={24} aria-hidden /> : loading ? <LoaderCircle className="np-wait" size={24} aria-hidden /> : <b><ArrowRight size={18} strokeWidth={2.6} aria-hidden /></b>}{opened ? 'Signed in' : loading ? 'Signing in…' : 'Sign In'}</span>
            </button>
            <p className="np-trust"><ShieldCheck size={22} aria-hidden />Secure &amp; Trusted</p>
          </div>
        </form>
      </div>
      <ul className="np-features">{FEATURES.map(([name, Icon]) => <li key={name}><i><Icon size={24} aria-hidden /></i>{name}</li>)}</ul>
      <footer className="np-foot">© 2026 Northern Group. All rights reserved.</footer>
      {opened && !isTv() && <div className="open-full"><OpeningScene /></div>}
      {showForgotModal && <ForgotPassword email={email} onClose={() => setShowForgotModal(false)} />}
    </main>
  );
}

/** Asks the administrator for a new password: it becomes a task on their list. */
function ForgotPassword({ email: typed, onClose }: { email: string; onClose: () => void }) {
  const [email, setEmail] = useState(typed);
  const [state, setState] = useState<'ask' | 'busy' | 'sent'>('ask');
  const [error, setError] = useState('');
  useEffect(() => {
    const close = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [onClose]);
  async function send(e: FormEvent) {
    e.preventDefault(); setState('busy'); setError('');
    try {
      const res = await fetch('/api/auth/forgot', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) });
      const body = await res.json().catch(() => null);
      if (!res.ok || body?.sent !== true) throw new Error(body?.message ? String(body.message) : 'The ERP server is not connected');
      setState('sent');
    } catch (err: any) { setError(err.message); setState('ask'); }
  }
  return (
    <div className="login-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="login-box" onSubmit={send} role="dialog" aria-modal="true" aria-label="Forgot password">
        <header><h2>Forgot password</h2><button type="button" className="login-link" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        {state === 'sent'
          ? <p className="login-sent"><CheckCircle2 size={18} aria-hidden />Request sent to the administrator.</p>
          : <label>Work email<input className="login-input" type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
        {error && <Alert tone="danger">{error}</Alert>}
        <footer><Button type="button" onClick={onClose}>Close</Button>{state !== 'sent' && <Button type="submit" variant="primary" disabled={state === 'busy'}>Send request</Button>}</footer>
      </form>
    </div>
  );
}
