/* Added to every page of the demo site. Requests to /api wait until the demo's server in this browser is there. */
(function () {
  if (!('serviceWorker' in navigator)) return;
  // The Trims Store keeps its own data in this browser (see sw.ts). This mark would make it wait for a server instead.
  localStorage.removeItem('nfl-trims-server');
  var worker = navigator.serviceWorker;
  var ready = worker.controller ? Promise.resolve() : new Promise(function (done) {
    worker.addEventListener('controllerchange', function () { done(); });
    // After a forced reload the page has no service worker until it asks for one
    worker.register('/sw.js').then(function () { return worker.ready; }).then(function (r) { r.active.postMessage('DEMO_CLAIM'); }).catch(done);
    setTimeout(done, 30000);
  });
  var realFetch = window.fetch;
  window.fetch = function (input, init) {
    var url = new URL(typeof input === 'string' ? input : input.url || input, location.href);
    if (url.origin !== location.origin || url.pathname.indexOf('/api/') !== 0) return realFetch.call(window, input, init);
    return ready.then(function () { return realFetch.call(window, input, init); }).then(function (res) {
      // A new release starts with a new database that does not know the old sign-in. Any password opens the demo, so the
      // same person is signed in again: a TV or phone that was open stays on its page.
      if (res.ok || url.pathname !== '/api/auth/refresh') return res;
      var email;
      try { email = JSON.parse(localStorage.getItem('nfl_user')).email; } catch (e) { return res; }
      return realFetch.call(window, '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email, password: 'demo' }) });
    });
  };
  ready.then(function () { if (worker.controller) worker.controller.postMessage('DEMO_START'); });
  if (window.top !== window) return;
  document.addEventListener('DOMContentLoaded', function () {
    // Outside <body>, so React does not remove it
    var mark = document.createElement('button');
    mark.type = 'button';
    mark.textContent = 'DEMO';
    mark.title = 'Sample data. Entries stay in this browser only.';
    mark.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483647;font:700 11px/1 system-ui,sans-serif;letter-spacing:.08em;padding:6px 9px;border:0;border-radius:6px;background:#b45309;color:#fff;cursor:pointer;opacity:.92';
    mark.onclick = function () {
      if (!confirm('Demo with sample data. Entries stay in this browser only and are not saved on a server.\n\nStart again with fresh sample data? The Trims Store keeps its data.')) return;
      mark.textContent = 'DEMO …';
      worker.addEventListener('message', function (e) { if (e.data === 'DEMO_RESET_DONE') { Object.keys(localStorage).forEach(function (k) { if (k.indexOf('nfl_trims') !== 0) localStorage.removeItem(k); }); location.href = '/login'; } });
      worker.ready.then(function (r) { r.active.postMessage('DEMO_RESET'); });
    };
    document.documentElement.appendChild(mark);
    // The Trims Store shows real jobs, so the mark would be wrong there
    setInterval(function () { mark.hidden = location.pathname.indexOf('/modules/trims') === 0; }, 500);
  });
})();
