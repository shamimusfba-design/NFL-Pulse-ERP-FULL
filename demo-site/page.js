/* Added to every page of the demo site. Requests to /api wait until the demo's server in this browser is there. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var here = location.pathname;
  // Pages with data of their own: they need no database
  var ownData = /^\/(modules\/trims|nfl-live)/;
  // Weak and without touch: a TV. Its browser stops responding when it has to run the database.
  var tv = /\bTV\b|SmartTV|SMART-TV|GoogleTV|BRAVIA|AFT[A-Z]/i.test(navigator.userAgent) || (navigator.deviceMemory <= 2 && !navigator.maxTouchPoints);
  // Boards whose figures sw.ts has in a small file: page and the day they were published, or '' when the board does not say it
  var days = JSON.parse('__TV_DAYS__'), page = here.replace(/(.)\/$/, '$1');
  var smallDevice = tv || (/Android/i.test(navigator.userAgent) && /[?&]full=1/.test(location.search)), boardTv = smallDevice && page in days;
  if (smallDevice) document.documentElement.dataset.tvDays = '__TV_DAYS__';
  var who = function () { try { return JSON.parse(localStorage.getItem('nfl_user')) || {}; } catch (e) { return {}; } };
  // After signing in, the ERP opens the own section. When a page asked for the sign-in, go back to it, but never to the page of the person before:
  // who signs out or signs in with another login gets the own section. On a TV the start page is the board of the login.
  if (window.top === window) {
    var go = function (to) { window.fetch = function () { return new Promise(function () {}); }; location.replace(to); };
    var boards = JSON.parse('__BOARDS__'), board = tv && (who().roles || []).map(function (r) { return boards[r]; }).find(Boolean);
    // A TV that is switched on, whatever page its browser opens: straight to the board of the login it has. Back leads to the sign-in for another one.
    if (board && !sessionStorage.getItem('demo-who') && !document.referrer && !/[?&]full=1/.test(location.search)) { sessionStorage.setItem('demo-who', who().email); go(board); return; }
    if (here === '/login') {
      var from = document.referrer ? new URL(document.referrer) : null;
      if (from && from.origin === location.origin && from.pathname !== '/login' && from.pathname !== '/') { sessionStorage.setItem('demo-back', from.pathname + from.search); sessionStorage.setItem('demo-back-of', who().email || ''); }
      if (sessionStorage.getItem('demo-who') && !who().email) sessionStorage.removeItem('demo-back'); // signed out by hand; a session that ran out keeps the name
    } else {
      var back = sessionStorage.getItem('demo-back'), of = sessionStorage.getItem('demo-back-of');
      sessionStorage.removeItem('demo-back');
      if (!/\/login\/?$/.test(document.referrer) || (of && of !== who().email)) back = null;
      if (!back && here === '/') back = board;
      if (who().email) sessionStorage.setItem('demo-who', who().email);
      if (back && back !== here + location.search) { go(back); return; }
    }
  }
  // The Trims Store keeps its own data in this browser (see sw.ts). This mark would make it wait for a server instead.
  localStorage.removeItem('nfl-trims-server');
  var worker = navigator.serviceWorker;
  // Ready when the worker of this very release answers. One of an earlier release is not asked for data: it is about to go.
  var ready = new Promise(function (done) {
    var ask = function () { if (worker.controller) worker.controller.postMessage('DEMO_BUILD'); };
    worker.addEventListener('message', function (e) { if (e.data && e.data.demoBuild === '__BUILD__') done(); });
    worker.startMessages();
    worker.addEventListener('controllerchange', ask);
    ask();
    worker.register('/sw.js', { updateViaCache: 'none' }).then(function () { return worker.ready; }).then(function (r) {
      // After a forced reload the page has no service worker until it asks for one
      if (!worker.controller) r.active.postMessage('DEMO_CLAIM');
    }).catch(done);
    setTimeout(done, 30000);
  });
  // Demo mode (Settings). The pages read it from <html> before they draw, so it is kept beside the service worker's own note.
  var MODE = 'nfl_demo_mode', off = localStorage.getItem(MODE) === 'off';
  document.documentElement.dataset.demo = off ? 'off' : 'on';
  var setMode = function (on) { if (on === !off) return; localStorage.setItem(MODE, on ? 'on' : 'off'); location.reload(); };
  worker.addEventListener('message', function (e) { if (e.data && typeof e.data.demoMode === 'boolean') setMode(e.data.demoMode); });
  if (window.top === window) ready.then(function () { return fetch('/api/demo-mode'); }).then(function (r) { return r.json(); }).then(function (m) { if (typeof m.on === 'boolean') setMode(m.on); }).catch(function () {});
  // Not on a TV: the browser then ends the service worker, and every page after it says "Failed to fetch"
  var start = function () { if (worker.controller && !(tv && !/Windows|Macintosh|CrOS/.test(navigator.userAgent))) worker.controller.postMessage('DEMO_START'); };
  var realFetch = window.fetch, real = '__REAL__';
  window.fetch = function (input, init) {
    var url = new URL(typeof input === 'string' ? input : input.url || input, location.href);
    if (url.origin !== location.origin || url.pathname.indexOf('/api/') !== 0) return realFetch.call(window, input, init);
    var whole = new Request(input, init);
    var ask = function () {
      var request = whole.clone();
      request.headers.set('x-demo-page', window.top === window ? location.pathname : here);
      if (tv || boardTv) request.headers.set('x-demo-tv', '1');
      return realFetch.call(window, request).then(function (res) {
        if (res.status !== 423 || window.top.location.pathname === '/login' || ownData.test(window.top.location.pathname)) return res;
        // The factory's own data opens with the password of the sign-in, and this device has not had it yet. The sign-in leads back here.
        window.top.location.assign('/login');
        return new Promise(function () {});
      });
    };
    return ready.then(ask).then(function (res) {
      if (res.ok && url.pathname === '/api/auth/login' && !tv && !/^\/modules\/trims/.test(sessionStorage.getItem('demo-back') || '')) start();
      // A sign-in from before this release may not be known any more. Any password opens the sample, so the same person is
      // signed in again: a TV or phone that was open stays on its page. The factory's own data refuses this one.
      if (res.ok || url.pathname !== '/api/auth/refresh') return res;
      var email;
      try { email = JSON.parse(localStorage.getItem('nfl_user')).email; } catch (e) { return res; }
      return realFetch.call(window, '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, password: 'demo' }) });
    });
  };
  if (window.top !== window) return;
  // The big files come while the person types the password. Not for a TV, nor for who goes on to the Trims Store.
  if (here === '/login' && !tv && !/^\/modules\/trims/.test(sessionStorage.getItem('demo-back') || '')) ready.then(function () { if (worker.controller) worker.controller.postMessage('DEMO_PREPARE'); });
  if (here !== '/' && here !== '/login' && !ownData.test(here) && !boardTv) ready.then(start);
  // The entries of an earlier release could not be opened (sw.ts)
  worker.addEventListener('message', function (e) {
    if (e.data !== 'DEMO_LOST' || document.querySelector('.demo-lost')) return;
    var note = document.createElement('div'), ok = document.createElement('button');
    note.className = 'demo-mark demo-lost'; note.setAttribute('role', 'alert');
    note.textContent = 'The new version could not open the entries made in this browser. It has started again with the published data. The Trims Store keeps its data. ';
    note.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;width:min(560px,calc(100vw - 24px));box-sizing:border-box;padding:12px 14px;border-radius:8px;background:#7f1d1d;color:#fff;font:500 14px/1.45 system-ui,sans-serif';
    ok.type = 'button'; ok.textContent = 'OK'; ok.style.cssText = 'margin-left:6px;padding:6px 16px;border:0;border-radius:6px;background:#fff;color:#7f1d1d;font:700 14px/1 system-ui,sans-serif;cursor:pointer';
    ok.onclick = function () { note.remove(); if (worker.controller) worker.controller.postMessage('DEMO_LOST_SEEN'); };
    note.appendChild(ok); document.documentElement.appendChild(note);
  });
  document.addEventListener('DOMContentLoaded', function () {
    if (off) return;
    // Outside <body>, so React does not remove it
    var mark = document.createElement('button');
    mark.type = 'button'; mark.className = 'demo-mark'; // never on paper
    // Room under the menu, so the mark covers no link
    var room = document.createElement('style'); room.textContent = '.sidebar{padding-bottom:24px}@media print{.sidebar{padding:0}.demo-mark{display:none}}'; document.head.appendChild(room);
    mark.textContent = 'Demo';
    mark.title = 'Entries stay in this browser only.';
    mark.style.cssText = 'position:fixed;left:6px;bottom:5px;z-index:2147483647;font:500 10px/1 system-ui,sans-serif;padding:4px 6px;border:0;border-radius:4px;background:transparent;color:#94a3b8;cursor:pointer';
    mark.onclick = function () {
      if (!confirm((real ? '' : 'Demo with sample data. ') + 'Entries stay in this browser only and are not saved on a server.\n\nStart again with ' + (real ? 'the data as it was published' : 'fresh sample data') + '? The Trims Store keeps its data.')) return;
      mark.textContent = 'Demo …';
      worker.addEventListener('message', function (e) { if (e.data === 'DEMO_RESET_DONE') { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('nfl_trims') !== 0 && k !== MODE) localStorage.removeItem(k); }); location.href = '/login'; } });
      worker.ready.then(function (r) { r.active.postMessage('DEMO_RESET'); });
    };
    document.documentElement.appendChild(mark);
    // NFL Live shows real data, so the mark would be wrong there; on a full-screen board it would cover something
    setInterval(function () { mark.hidden = /^\/nfl-live/.test(location.pathname) || document.documentElement.classList.contains('tv-is-full'); }, 500);
  });
})();
