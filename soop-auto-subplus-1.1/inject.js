(() => {
  const hit = u => /\/(vods?|catch)(\/|\?|$)/.test(String(u));
  const send = text => window.postMessage({ soopPlusList: text }, location.origin);
  const f = window.fetch;
  window.fetch = function (...a) {
    const p = f.apply(this, a);
    if (hit(a[0]?.url ?? a[0])) p.then(r => r.clone().text().then(send)).catch(() => {});
    return p;
  };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (...a) {
    if (hit(a[1])) this.addEventListener('load', () => {
      try { send(this.responseType === 'json' ? JSON.stringify(this.response) : this.responseText); } catch {}
    });
    return open.apply(this, a);
  };
})();
