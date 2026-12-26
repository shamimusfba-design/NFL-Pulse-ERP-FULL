/* Added to every page of the demo site. Requests to /api wait until the demo's server in this browser is there. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  var here = location.pathname;
  // Pages with real data of their own: they need no sample database
  var ownData = /^\/(modules\/trims|nfl-live)/;
  // Weak and without touch: a TV. Its browser stops responding when it has to run the database.
  var tv = /\bTV\b|SmartTV|SMART-TV|GoogleTV|BRAVIA|AFT[A-Z]/i.test(navigator.userAgent) || (navigator.deviceMemory <= 2 && !navigator.maxTouchPoints);
  // The finished fabric store on its TV: sw.ts has its figures in a small file
  var storeTv = (tv || (/Android/i.test(navigator.userAgent) && /[?&]full=1/.test(location.search))) && /^\/modules\/finished-fabric\/entry/.test(here);
  // After signing in, the ERP opens the dashboard. Go back to the page that asked for the sign-in, and on a TV to the board of the store.
  if (window.top === window) {
    if (here === '/login') {
      var from = document.referrer ? new URL(document.referrer) : null;
      if (from && from.origin === location.origin && from.pathname !== '/login' && from.pathname !== '/') sessionStorage.setItem('demo-back', from.pathname + from.search);
    } else if (here === '/' || here === '/management') {
      var back = sessionStorage.getItem('demo-back');
      sessionStorage.removeItem('demo-back');
      if (tv && (!back || back === '/management')) back = /FINISHED_FABRIC_STORE/.test(localStorage.getItem('nfl_user')) ? '/modules/finished-fabric/entry?tab=TV&full=1' : '/modules/trims?tab=TV&full=1'; // full=1: full screen at once
      if (back && back !== here) { window.fetch = function () { return new Promise(function () {}); }; location.replace(back); return; }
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
  var start = function () { if (worker.controller) worker.controller.postMessage('DEMO_START'); };
  var realFetch = window.fetch, real = '__REAL__', unlocking = null;
  // The factory's own data opens with its password, once on each device. What the page asked for waits meanwhile.
  var unlock = function () {
    return unlocking || (unlocking = new Promise(function (done) {
      var box = document.createElement('form');
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Data password');
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-content:center;gap:12px;padding:20px;background:#0f1b33;color:#fff;font:400 16px/1.4 system-ui,sans-serif';
      box.innerHTML = '<b style="font-size:22px">Factory data is locked</b><label style="display:grid;gap:6px">Password<input name="password" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" style="font:600 18px/1 ui-monospace,monospace;padding:14px 12px;border:0;border-radius:8px;width:min(340px,80vw);box-sizing:border-box;color:#0f1b33;background:#fff"></label><span role="alert" style="min-height:22px;color:#ffb4b4"></span><button style="font:700 16px/1 system-ui,sans-serif;padding:15px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer">Open</button><a href="/modules/trims" style="color:#9cc4ff;padding:10px 0">Trims Store</a>';
      var input = box.querySelector('input'), says = box.querySelector('span'), button = box.querySelector('button');
      box.onsubmit = function (e) {
        e.preventDefault(); says.textContent = ''; button.disabled = true; button.textContent = 'Opening …';
        realFetch.call(window, '/api/demo-lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: input.value }) }).then(function (r) {
          if (r.ok) { box.remove(); unlocking = null; done(); return; }
          says.textContent = r.status === 403 ? 'Wrong password' : 'Could not open. Reload the page.'; button.disabled = false; button.textContent = 'Open'; input.select();
        }).catch(function () { says.textContent = 'Could not open. Reload the page.'; button.disabled = false; button.textContent = 'Open'; });
      };
      document.documentElement.appendChild(box); input.focus();
    }));
  };
  window.__demoUnlock = unlock;
  window.fetch = function (input, init) {
    var url = new URL(typeof input === 'string' ? input : input.url || input, location.href);
    if (url.origin !== location.origin || url.pathname.indexOf('/api/') !== 0) return realFetch.call(window, input, init);
    var whole = new Request(input, init);
    var ask = function () {
      var request = whole.clone();
      request.headers.set('x-demo-page', window.top === window ? location.pathname : here);
      if (tv || storeTv) request.headers.set('x-demo-tv', '1');
      return realFetch.call(window, request).then(function (res) { return res.status === 423 ? (window.top.__demoUnlock || unlock)().then(ask) : res; });
    };
    return ready.then(ask).then(function (res) {
      if (res.ok && url.pathname === '/api/auth/login' && !tv && !/^\/modules\/trims/.test(sessionStorage.getItem('demo-back') || '')) start();
      // A sign-in from before this release may not be known any more. Any password opens the demo, so the same person is
      // signed in again: a TV or phone that was open stays on its page.
      if (res.ok || url.pathname !== '/api/auth/refresh') return res;
      var email;
      try { email = JSON.parse(localStorage.getItem('nfl_user')).email; } catch (e) { return res; }
      return realFetch.call(window, '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, password: 'demo' }) });
    });
  };
  if (window.top !== window) return;
  if (here !== '/' && here !== '/login' && !ownData.test(here) && !storeTv) ready.then(start);
  document.addEventListener('DOMContentLoaded', function () {
    // Outside <body>, so React does not remove it
    var mark = document.createElement('button');
    mark.type = 'button';
    // Room under the menu, so the mark covers no link
    var room = document.createElement('style'); room.textContent = '.sidebar{padding-bottom:38px}@media print{.sidebar{padding:0}}'; document.head.appendChild(room);
    mark.textContent = 'DEMO';
    mark.title = (real ? '' : 'Sample data. ') + 'Entries stay in this browser only.';
    mark.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;font:700 11px/1 system-ui,sans-serif;letter-spacing:.08em;padding:6px 9px;border:0;border-radius:6px;background:#b45309;color:#fff;cursor:pointer;opacity:.92';
    mark.onclick = function () {
      if (!confirm((real ? '' : 'Demo with sample data. ') + 'Entries stay in this browser only and are not saved on a server.\n\nStart again with ' + (real ? 'the data as it was published' : 'fresh sample data') + '? The Trims Store keeps its data.')) return;
      mark.textContent = 'DEMO …';
      worker.addEventListener('message', function (e) { if (e.data === 'DEMO_RESET_DONE') { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('nfl_trims') !== 0) localStorage.removeItem(k); }); location.href = '/login'; } });
      worker.ready.then(function (r) { r.active.postMessage('DEMO_RESET'); });
    };
    document.documentElement.appendChild(mark);
    // These pages show real data, so the mark would be wrong there; on a full-screen board it would cover something
    setInterval(function () { mark.hidden = ownData.test(location.pathname) || document.documentElement.classList.contains('tv-is-full'); }, 500);
  });
})();
