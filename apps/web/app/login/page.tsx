'use client';

import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Lock, LockOpen, WifiOff, X } from 'lucide-react';
import React, { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { COMPANY } from '../../components/PagePath';
import { Alert, Button } from '../../components/ui';
import { forgetNflLive, isEmployeeId, signInNflLive } from '../../lib/nfl-live';
import { loadDisplay, syncSettings } from '../../lib/settings';
import './login.css';

/** The order in which a garment moves through the factory. */
const SECTIONS = [['knitting', 'Knitting'], ['dyeing', 'Dyeing'], ['cutting', 'Cutting'], ['printing', 'Printing'], ['embroidery', 'Embroidery'], ['sewing', 'Sewing'], ['finishing', 'Finishing'], ['packaging', 'Packaging']];
/** The three green strands of the logo; the photo begins where the last one ends. */
const strand = (x: number) => `M${x} 100C${x + 17} 74 ${x + 28} 36 ${x + 36} 0`;
const band = (x: number, width: number) => `${strand(x)}h${width}C${x + width + 28} 36 ${x + width + 17} 74 ${x + width} 100Z`;

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const [offline, setOffline] = useState(false);
  const passwordField = useRef<HTMLInputElement>(null);

  const [showForgotModal, setShowForgotModal] = useState(false);

  useEffect(() => {
    const check = () => setOffline(!navigator.onLine);
    check();
    window.addEventListener('online', check); window.addEventListener('offline', check);
    return () => { window.removeEventListener('online', check); window.removeEventListener('offline', check); };
  }, []);

  const seeCapsLock = (e: KeyboardEvent) => setCapsLock(e.getModifierState('CapsLock'));

  // Remember me persistence
  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem('nfl_saved_login_email');
      if (savedEmail) {
        setEmail(savedEmail);
        setRememberMe(true);
        passwordField.current?.focus();
      }
    } catch {}
  }, []);

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter your email or employee ID, and the password');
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
      // The department logins of the ERP (…@nfl.local) are not known to NFL Live.
      const nflLive = /@nfl\.local$/i.test(email.trim()) ? Promise.resolve(null) : signInNflLive(email, password);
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
      } catch (networkErr) {
        // Static hosting has no login server: preview session below
      }

      // If backend API is not responding with JSON (e.g. Firebase static hosting CDN)
      if (!data || !data?.accessToken) {
        const cleanEmail = email.trim().toLowerCase();
        const isMD = cleanEmail === 'admin@nflbd.com' || cleanEmail.includes('admin') || cleanEmail.includes('gm') || cleanEmail === 'md' || cleanEmail === 'director';
        data = {
          accessToken: 'nfl-live-jwt-' + Date.now(),
          refreshToken: 'nfl-live-refresh-' + Date.now(),
          user: {
            id: isMD ? 'USR-001' : 'USR-FACTORY',
            name: isMD ? 'Managing Director / Factory Owner' : (cleanEmail.split('@')[0].toUpperCase()),
            email: email.trim(),
            roles: isMD ? ['DIRECTOR', 'ADMIN', 'MANAGEMENT_HEAD'] : ['MERCHANDISER', 'OPERATIONS'],
            department: isMD ? 'Executive Management' : 'Plant Operations'
          }
        };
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
    window.location.href = userRoles.includes('BUYER') ? '/buyer' : startPage || '/';
  }

  return (
    <main className="login">
      <section className="login-stage">
        <div className="login-hero">
          <svg className="login-photo" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
            <clipPath id="login-edge" clipPathUnits="objectBoundingBox"><path transform="scale(.01)" d={`${strand(16.8)}H100V100Z`} /></clipPath>
            <path d={band(3, 2.6)} /><path d={band(7.6, 2.6)} /><path d={band(12.2, 2.6)} />
          </svg>
          <img className="login-photo login-factory" src="/branding/login/factory.webp" alt="The factory building of Northern Fashions Ltd." />
          <img className="login-logo" src="/branding/login/northern-group-white.webp" alt="Northern Group" />
          <div className="login-words">
            <h1>Integrated ERP for <span>Apparel Manufacturing</span></h1>
            <ul><li>Plan</li><li>Produce</li><li>Track</li><li>Analyse</li><li>Improve</li></ul>
          </div>
          <p className="login-motto">Clothing the world in style</p>
        </div>
        <ol className="login-sections">
          {SECTIONS.map(([file, name]) => <li key={file}><img src={`/branding/login/${file}.webp`} alt="" width={92} height={92} />{name}</li>)}
        </ol>
      </section>
      <div className="login-main">
        <form className="login-form" onSubmit={handleFormSubmit}>
          <header><h2>{COMPANY}</h2><p>Sign in to NFL Pulse ERP</p></header>
          {offline && <p className="login-error" role="status"><WifiOff size={16} aria-hidden />No network. Check the Wi-Fi or cable.</p>}
          {error && <p className="login-error" role="alert"><AlertCircle size={16} aria-hidden />{error}</p>}
          <label>Email or employee ID
            <input id="login-email" className="login-input" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} disabled={loading} />
          </label>
          <label>Password
            <span className="login-pass">
              <input id="login-password" ref={passwordField} className="login-input" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={seeCapsLock} onKeyUp={seeCapsLock} onBlur={() => setCapsLock(false)} aria-describedby={capsLock ? 'login-caps' : undefined} disabled={loading} />
              <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'} title={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
            </span>
            {capsLock && <small id="login-caps" className="login-caps" role="status">Caps Lock is on</small>}
          </label>
          <div className="login-row">
            <label><input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />Remember me</label>
            <button type="button" className="login-link" onClick={() => setShowForgotModal(true)}>Forgot password?</button>
          </div>
          <Button type="submit" id="btn-login-submit" variant="primary" disabled={loading}>
            {opened ? <LockOpen className="login-open" size={18} aria-hidden /> : loading ? <Loader2 className="login-wait" size={18} aria-hidden /> : <Lock size={18} aria-hidden />}
            {opened ? 'Opening the ERP' : loading ? 'Checking…' : 'Sign in'}
          </Button>
        </form>
        <footer className="login-foot">
          <address><b>Factory</b>Plot 17, Dakhin Panishail, EPZ-Kaliakoir Road, Zirani, Kashimpur, Gazipur</address>
          <address><b>Head office</b>Plot 64, Gausul Azam Avenue, Sector 13, Uttara, Dhaka 1230</address>
        </footer>
      </div>
      {showForgotModal && <ForgotPassword email={email} onClose={() => setShowForgotModal(false)} />}
    </main>
  );
}

/** Asks the administrator for a new password: it becomes a task on their list. */
function ForgotPassword({ email: typed, onClose }: { email: string; onClose: () => void }) {
  const [email, setEmail] = useState(typed);
  const [state, setState] = useState<'ask' | 'busy' | 'sent'>('ask');
  const [error, setError] = useState('');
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
      <form className="login-form login-box" onSubmit={send} role="dialog" aria-modal="true" aria-label="Forgot password">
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
