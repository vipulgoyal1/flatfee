/* City pages: the small appreciation map beside the intro, and the neighborhood ranking (Flat Fee Realtor).
   Numbers come from the page's own data file (window.CITY_PAGE_DATA, refreshed monthly), so nothing here is typed by hand.
   The small map reuses the California map script and loads only when it scrolls near the screen.
   Page parts and colors come from assets/js/ffr-common.js, the same ones the appreciation maps use. */
(function () {
  'use strict';
  var F = window.FFR, data = window.CITY_PAGE_DATA;
  if (!F || !data) return;
  var P = F.PERIODS;
  var S = { pi: F.DEFAULT_PERIOD, sel: null, marks: [], mapAsked: false, rows: [] };

  function $(id) { return document.getElementById(id); }

  S.rows = (data.neighborhoods || []).map(function (r, i) {
    return {
      i: i, name: String(r.name || ''), price: typeof r.typical_price === 'number' ? r.typical_price : 0,
      r: P.map(function (p) { var v = r['total_return_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
      c: P.map(function (p) { var v = r['cagr_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; })
    };
  });

  function setPeriod(pi, fromMap) {
    if (pi === S.pi) return;
    S.pi = pi;
    render();
    var m = window.FFRAppreciationMap;
    if (!fromMap && m && m.setPeriod) m.setPeriod(pi);       // the small map follows the page's period buttons
  }
  function render() {
    var pi = S.pi, p = P[pi];
    S.marks.forEach(function (mark) { mark(pi); });
    if (!S.rows.length) return;
    var withVal = S.rows.filter(function (r) { return r.r[pi] != null; });
    var ord = withVal.slice().sort(function (a, b) { return b.r[pi] - a.r[pi] || a.i - b.i; });
    var rank = {};
    ord.forEach(function (r, i) { rank[r.i] = i + 1; });
    var vals = withVal.map(function (r) { return r.r[pi]; });
    var cls = F.classify(vals, F.diverges(vals));
    var pick = function (r) { S.sel = r.i === S.sel ? null : r.i; render(); };
    var color = function (v) { return F.colorOf(cls, v); };
    F.fastSlow($('ffr-hood-lists'), ord, p.l, {
      value: function (r) { return r.r[pi]; }, name: function (r) { return r.name; }, rank: function (r) { return rank[r.i]; },
      color: color, isOn: function (r) { return r.i === S.sel; }, onPick: pick
    });
    var lg = $('ffr-hood-legend');
    if (lg) { lg.hidden = ord.length < 2; F.legend(lg, 'Change in typical home value, ' + p.l, cls, 'Colors compare the ' + ord.length + ' neighborhoods listed.'); }
    // every neighborhood stays in the table; the ones without history for this period follow the ranked ones, unranked
    var rest = S.rows.filter(function (r) { return r.r[pi] == null; });
    F.rankTable($('ffr-hood-head'), $('ffr-hood-body'), ord.concat(rest), {
      pi: pi, nameTitle: 'Neighborhood', second: null,
      rank: function (r) { return rank[r.i]; }, name: function (r) { return r.name; }, values: function (r) { return r.r; }, rates: function (r) { return r.c; },
      price: function (r) { return r.price; }, color: color, isOn: function (r) { return r.i === S.sel; }, onPick: pick, onPeriod: function (j) { setPeriod(j); }
    });
  }

  /* ---------- small map: loaded on demand ---------- */
  function loadMap() {
    var box = $('ffr-mini');
    if (!box || S.mapAsked) return;
    S.mapAsked = true;
    if (!window.FFR_MAPS_URL) { mapFailed(box); return; }
    window.FFR_MAP_OPTIONS = { embed: true, city: box.getAttribute('data-city'), onPeriod: function (pi) { setPeriod(pi, true); } };
    window.ffrMapsReady = function () { window.__ffrMapsReady = true; var m = window.FFRAppreciationMap; if (m && m.mapsReady) m.mapsReady(); };
    window.gm_authFailure = function () { window.__ffrMapsAuthFailed = true; var m = window.FFRAppreciationMap; if (m && m.mapsFailed) m.mapsFailed('auth'); };
    var engine = document.createElement('script');
    engine.src = box.getAttribute('data-engine');
    engine.onerror = function () { mapFailed(box); };
    engine.onload = function () { var m = window.FFRAppreciationMap; if (m && m.setPeriod) m.setPeriod(S.pi); };      // a period chosen before the map loaded
    document.body.appendChild(engine);
    var google = document.createElement('script');
    google.async = true; google.src = window.FFR_MAPS_URL;
    document.body.appendChild(google);
  }
  function mapFailed(box) {
    var msg = $('ffr-mapmsg');
    box.classList.add('is-failed');
    if (msg) { msg.textContent = 'The map could not be loaded.'; msg.hidden = false; }
  }
  function watchMap() {
    var box = $('ffr-mini');
    if (!box) return;
    if (!('IntersectionObserver' in window)) { loadMap(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); loadMap(); }
    }, { rootMargin: '300px' });
    io.observe(box);
  }

  function start() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ffr-periods]'), function (box) {
      S.marks.push(F.periodButtons(box, function (pi) { setPeriod(pi); }));
    });
    render();
    watchMap();
  }

  window.FFRCityPage = { state: S, setPeriod: setPeriod };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
