/* Neighborhood appreciation ranking (Flat Fee Realtor).
   Data: assets/data/us_neighborhoods_data.js (window.US_NEIGHBORHOOD_DATA: "City, ST" -> its neighborhoods), refreshed monthly.
   The visitor picks a city; its neighborhoods are ranked by the change in typical home value over the chosen period.
   Page parts and colors come from assets/js/ffr-common.js, the same ones the appreciation maps use. */
(function () {
  'use strict';
  var F = window.FFR;
  if (!F) return;
  var P = F.PERIODS, el = F.el, clear = F.clear, num = F.num, pct = F.pct, usd = F.usd;

  var DEFAULT_CITY = 'San Jose, CA';
  var QUICK = ['San Jose, CA', 'San Francisco, CA', 'Oakland, CA', 'Los Angeles, CA', 'San Diego, CA', 'Sacramento, CA'];
  // "Neighborhood size": small neighborhoods have the jumpiest figures, so the page starts with the larger ones.
  var SHOW = [[10, 'Largest 10'], [25, 'Largest 25'], [50, 'Largest 50'], [0, 'All']];
  // California city pages on this site (file names without .html). Add a name here when a new city page goes live.
  var CITY_PAGES = ['Anaheim', 'Bakersfield', 'Berkeley', 'Chula-Vista', 'Concord', 'Cupertino', 'Dublin', 'Elk-Grove', 'Fremont', 'Fresno',
    'Glendale', 'Hayward', 'Huntington-Beach', 'Irvine', 'Livermore', 'Long-Beach', 'Los-Angeles', 'Los-Gatos', 'Milpitas', 'Modesto',
    'Oakland', 'Palo-Alto', 'Pasadena', 'Pleasanton', 'Riverside', 'Roseville', 'Sacramento', 'Salinas', 'San-Diego', 'San-Francisco',
    'San-Jose', 'San-Luis-Obispo', 'San-Mateo', 'San-Ramon', 'Santa-Ana', 'Santa-Barbara', 'Santa-Clara', 'Santa-Clarita', 'Santa-Cruz',
    'Santa-Rosa', 'Stockton', 'Sunnyvale', 'Ventura'];

  var S = { pi: F.DEFAULT_PERIOD, key: null, show: 25, sel: -1, more: 15, keys: [], cache: {}, nat: {}, mark: null };

  function $(id) { return document.getElementById(id); }
  function data() { return window.US_NEIGHBORHOOD_DATA || {}; }
  function cityOf(key) { var at = key.lastIndexOf(', '); return at < 0 ? { name: key, st: '' } : { name: key.slice(0, at), st: key.slice(at + 2) }; }

  /* ---------- data ---------- */
  function rowsOf(key) {
    if (!S.cache[key]) {
      S.cache[key] = (data()[key] || []).map(function (r, i) {
        return {
          i: i, name: String(r.city || ''), size: typeof r.sizeRank === 'number' ? r.sizeRank : 1e9,
          price: typeof r.typical_price === 'number' ? r.typical_price : 0,
          r: P.map(function (p) { var v = r['total_return_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
          c: P.map(function (p) { var v = r['cagr_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; })
        };
      }).sort(function (a, b) { return a.size - b.size || a.i - b.i; });      // largest neighborhoods first
    }
    return S.cache[key];
  }
  function national(pi) {
    // every neighborhood in the country for one period: decides the color ramp, and colors cities with few neighborhoods
    if (!S.nat[pi]) {
      var vals = [], d = data(), k = 'total_return_' + P[pi].k;
      Object.keys(d).forEach(function (key) {
        var list = d[key];
        for (var j = 0; j < list.length; j++) { var v = list[j][k]; if (typeof v === 'number' && isFinite(v)) vals.push(v); }
      });
      var div = F.diverges(vals);
      S.nat[pi] = { div: div, cls: F.classify(vals, div), n: vals.length };
    }
    return S.nat[pi];
  }
  function view() {
    var all = rowsOf(S.key), pi = S.pi, nat = national(pi), name = cityOf(S.key).name;
    var shown = S.show ? all.slice(0, S.show) : all;
    var withVal = shown.filter(function (r) { return r.r[pi] != null; });
    var ord = withVal.slice().sort(function (a, b) { return b.r[pi] - a.r[pi] || a.size - b.size; });
    var rank = {};
    ord.forEach(function (r, i) { rank[r.i] = i + 1; });
    var cityVals = all.filter(function (r) { return r.r[pi] != null; }).map(function (r) { return r.r[pi]; });
    var cls, note;
    if (withVal.length >= 12) { cls = F.classify(withVal.map(function (r) { return r.r[pi]; }), nat.div); note = 'Colors compare the ' + withVal.length + ' neighborhoods shown.'; }
    else if (cityVals.length >= 12) { cls = F.classify(cityVals, nat.div); note = 'Colors compare all ' + cityVals.length + ' ' + name + ' neighborhoods.'; }
    else { cls = nat.cls; note = 'Colors compare all ' + num(nat.n) + ' U.S. neighborhoods in the data.'; }
    return { all: all, shown: shown, ord: ord, rank: rank, cls: cls, note: note };
  }

  /* ---------- actions ---------- */
  function setPeriod(pi) { if (pi === S.pi) return; S.pi = pi; render(); }
  function select(i) { S.sel = i === S.sel ? -1 : i; render(); }
  function setCity(key, quiet) {
    if (!data()[key]) return false;
    S.key = key; S.sel = -1; S.more = 15;
    var input = $('ffr-search'), note = $('ffr-search-note');
    if (input) input.value = key;
    if (note && !quiet) note.textContent = '';
    setAddress(key);
    render();
    return true;
  }
  function setAddress(key) {
    // keep the chosen city in the address so the page can be shared; every other part of the address (ad and campaign tags included) stays
    try {
      var q = new URLSearchParams(window.location.search), parts = ['city=' + encodeURIComponent(key)];
      q.forEach(function (v, k) { if (k !== 'city' && k !== 'state') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v)); });
      window.history.replaceState(null, '', window.location.pathname + '?' + parts.join('&') + window.location.hash);
    } catch (err) { /* address stays as it is */ }
  }
  function matches(text, limit) {
    // exact names first, then names that start with the text, then names that contain it; within each, cities with more neighborhoods first
    var q = String(text || '').trim().toLowerCase(), out = [], d = data();
    if (!q) return out;
    for (var pass = 0; pass < 3 && out.length < limit; pass++) {
      var hits = [];
      for (var i = 0; i < S.keys.length; i++) {
        var k = S.keys[i].toLowerCase(), name = cityOf(k).name, at = k.indexOf(q);
        var hit = pass === 0 ? (k === q || name === q) : pass === 1 ? (at === 0 && k !== q && name !== q) : at > 0;
        if (hit) hits.push(S.keys[i]);
      }
      hits.sort(function (a, b) { return d[b].length - d[a].length || (a < b ? -1 : 1); });
      out = out.concat(hits.slice(0, limit - out.length));
    }
    return out;
  }
  function findAndGo(text) {
    var hit = matches(text, 1)[0], note = $('ffr-search-note');
    if (!hit) { if (note) note.textContent = 'No city by that name in the neighborhood data.'; return false; }
    hideSuggest();
    return setCity(hit);
  }

  /* ---------- rendering ---------- */
  function mapLink(c) {
    return c.st === 'CA' ? 'California-Appreciation-Map.html?city=' + encodeURIComponent(c.name) : 'US-Appreciation-Map.html?city=' + encodeURIComponent(c.name + ', ' + c.st);
  }
  function renderCard(v) {
    var box = $('ffr-card');
    if (!box) return;
    clear(box);
    var pi = S.pi, p = P[pi], c = cityOf(S.key), r = null, i;
    for (i = 0; i < v.all.length; i++) if (v.all[i].i === S.sel) r = v.all[i];
    if (r) {
      var val = r.r[pi];
      box.appendChild(el('div', 'ffr-kicker', 'Selected neighborhood'));
      box.appendChild(el('h2', 'ffr-card-name', r.name));
      box.appendChild(el('div', 'ffr-card-county', S.key + (r.price ? ' · typical home value ' + usd(r.price) : '')));
      var big = el('div', 'ffr-card-big');
      big.appendChild(el('div', 'ffr-card-val', val == null ? 'No data' : pct(val)));
      big.appendChild(el('div', 'ffr-card-sub', val == null ? 'for ' + p.l : 'over ' + p.l + (pi === 0 || r.c[pi] == null ? '' : ', ' + pct(r.c[pi]) + ' a year')));
      box.appendChild(big);
      box.appendChild(el('div', 'ffr-card-rank', val == null ? 'Zillow has no ' + p.a + ' history for this neighborhood.'
        : v.rank[r.i] ? 'Rank ' + v.rank[r.i] + ' of ' + v.ord.length + ' neighborhoods shown' : 'Not among the neighborhoods shown.'));
      F.periodTiles(box, r.r, pi, r.name, setPeriod);
      if (c.st === 'CA') {
        // cashback applies where we work: California
        var cash = r.price ? F.cashback(r.price) : 0, line = el('p', 'ffr-card-cash');
        if (cash >= 2000) {
          line.appendChild(document.createTextNode('Estimated buyer cashback on a typical ' + r.name + ' home: about '));
          line.appendChild(el('strong', null, usd(cash)));
          line.appendChild(document.createTextNode('. That is the 2.5% seller-paid commission less our flat fee.'));
        } else {
          line.appendChild(document.createTextNode('Buying in ' + c.name + '? We charge a flat fee and rebate the rest of the commission. Selling? Same flat fee.'));
        }
        box.appendChild(line);
        var acts = el('div', 'ffr-card-actions');
        var a1 = el('a', 'ffr-btn ffr-btn-solid', 'See how cashback works'); a1.href = 'process.html'; acts.appendChild(a1);
        box.appendChild(acts);
      }
      return;
    }
    var count = v.all.length, some = S.show && count > S.show;
    box.appendChild(el('div', 'ffr-kicker', 'Neighborhoods in'));
    box.appendChild(el('h2', 'ffr-card-name', S.key));
    box.appendChild(el('div', 'ffr-card-county', (some ? 'The ' + S.show + ' largest of ' + count + ' neighborhoods' : count + (count === 1 ? ' neighborhood' : ' neighborhoods')) +
      (v.ord.length < v.shown.length ? ', ' + v.ord.length + ' with ' + p.a + ' data' : '')));
    var med = P.map(function (q, j) { return F.median(v.shown.filter(function (x) { return x.r[j] != null; }).map(function (x) { return x.r[j]; })); });
    var bigm = el('div', 'ffr-card-big');
    bigm.appendChild(el('div', 'ffr-card-val', med[pi] == null ? 'No data' : pct(med[pi])));
    bigm.appendChild(el('div', 'ffr-card-sub', med[pi] == null ? 'for ' + p.l : v.ord.length === 1 ? 'over ' + p.l : 'median change over ' + p.l));
    box.appendChild(bigm);
    F.periodTiles(box, med, pi, 'median', setPeriod);
    box.appendChild(el('p', 'ffr-card-cash', 'Half of these neighborhoods gained more than the median and half gained less. Select a neighborhood for its own numbers.'));
    var links = el('div', 'ffr-card-actions');
    var m = el('a', 'ffr-btn ffr-btn-line', 'See ' + c.name + ' on the map'); m.href = mapLink(c); links.appendChild(m);
    var slug = c.st === 'CA' ? c.name.replace(/ /g, '-') : '';
    if (slug && CITY_PAGES.indexOf(slug) >= 0) { var pg = el('a', 'ffr-btn ffr-btn-line', 'Open the ' + c.name + ' page'); pg.href = slug + '.html'; links.appendChild(pg); }
    box.appendChild(links);
  }
  function renderTable(v) {
    var title = $('ffr-table-title'), sub = $('ffr-table-sub'), more = $('ffr-table-more'), less = $('ffr-table-less'), p = P[S.pi];
    if (title) title.textContent = cityOf(S.key).name + ' neighborhoods, ranked';
    if (sub) sub.textContent = v.ord.length + (v.ord.length === 1 ? ' neighborhood' : ' neighborhoods') + ' ranked by ' + p.a +
      ' change in typical home value, with the average yearly rate (CAGR) under each total. Choose a period heading to re-rank, or a neighborhood for its numbers.';
    var rows = v.ord.slice(0, S.more);
    F.rankTable($('ffr-table-head'), $('ffr-table-body'), rows, {
      pi: S.pi, nameTitle: 'Neighborhood', second: null,
      rank: function (r) { return v.rank[r.i]; }, name: function (r) { return r.name; }, values: function (r) { return r.r; }, rates: function (r) { return r.c; }, price: function (r) { return r.price; },
      color: function (x) { return F.colorOf(v.cls, x); }, isOn: function (r) { return r.i === S.sel; }, onPick: function (r) { select(r.i); }, onPeriod: setPeriod
    });
    if (more) { var left = v.ord.length - rows.length; more.hidden = left <= 0; more.textContent = 'Show ' + Math.min(50, left) + ' more'; }
    if (less) less.hidden = S.more <= 15;
  }
  function render() {
    if (!S.key) return;
    var v = view(), p = P[S.pi];
    if (S.mark) S.mark(S.pi);
    var show = $('ffr-show');
    if (show && show.value !== String(S.show)) show.value = String(S.show);
    renderCard(v);
    F.fastSlow($('ffr-lists'), v.ord, p.l, {
      value: function (r) { return r.r[S.pi]; }, name: function (r) { return r.name; }, rank: function (r) { return v.rank[r.i]; },
      color: function (x) { return F.colorOf(v.cls, x); }, isOn: function (r) { return r.i === S.sel; }, onPick: function (r) { select(r.i); }
    });
    var lg = $('ffr-legend');
    if (lg) { lg.hidden = v.ord.length < 2; F.legend(lg, 'Change in typical home value, ' + p.l, v.cls, v.note); }
    var empty = $('ffr-empty');
    if (empty) { empty.hidden = v.ord.length >= 2; empty.textContent = v.ord.length >= 2 ? '' : 'Too few ' + cityOf(S.key).name + ' neighborhoods have ' + p.a + ' data to rank. Try a shorter period.'; }
    renderTable(v);
  }

  /* ---------- search box ---------- */
  var sugIndex = -1, sugKeys = [];
  function hideSuggest() { var box = $('ffr-suggest'); if (box) { box.hidden = true; clear(box); } sugIndex = -1; sugKeys = []; var i = $('ffr-search'); if (i) i.setAttribute('aria-expanded', 'false'); }
  function showSuggest(text) {
    var box = $('ffr-suggest'), input = $('ffr-search');
    if (!box) return;
    sugKeys = matches(text, 8); sugIndex = -1;
    clear(box);
    if (!sugKeys.length) { box.hidden = true; if (input) input.setAttribute('aria-expanded', 'false'); return; }
    sugKeys.forEach(function (key, i) {
      var b = el('button', 'ffr-sug', key), n = (data()[key] || []).length;
      b.type = 'button'; b.setAttribute('role', 'option'); b.id = 'ffr-sug-' + i;
      b.appendChild(el('span', 'ffr-sug-co', n + (n === 1 ? ' neighborhood' : ' neighborhoods')));
      b.addEventListener('mousedown', function (e) { e.preventDefault(); hideSuggest(); setCity(key); });
      box.appendChild(b);
    });
    box.hidden = false;
    if (input) input.setAttribute('aria-expanded', 'true');
  }
  function moveSuggest(step) {
    var box = $('ffr-suggest');
    if (!box || box.hidden || !sugKeys.length) return;
    sugIndex = (sugIndex + step + sugKeys.length) % sugKeys.length;
    Array.prototype.forEach.call(box.children, function (b, i) { b.classList.toggle('is-on', i === sugIndex); });
    var input = $('ffr-search');
    if (input) input.setAttribute('aria-activedescendant', 'ffr-sug-' + sugIndex);
  }

  /* ---------- start ---------- */
  function wire() {
    S.mark = F.periodButtons($('ffr-periods'), setPeriod);
    var form = $('ffr-search-form'), input = $('ffr-search'), show = $('ffr-show'), quick = $('ffr-quick'), more = $('ffr-table-more'), less = $('ffr-table-less');
    if (show) {
      clear(show);
      SHOW.forEach(function (o) { var opt = el('option', null, o[1]); opt.value = String(o[0]); show.appendChild(opt); });
      show.value = String(S.show);
      show.addEventListener('change', function () { S.show = Number(show.value); S.sel = -1; S.more = 15; render(); });
    }
    if (quick) {
      clear(quick);
      QUICK.forEach(function (key) {
        if (!data()[key]) return;
        var b = el('button', 'ffr-chip', cityOf(key).name); b.type = 'button';
        b.addEventListener('click', function () { setCity(key); });
        quick.appendChild(b);
      });
    }
    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (sugIndex >= 0 && sugKeys[sugIndex]) { var k = sugKeys[sugIndex]; hideSuggest(); setCity(k); }
        else if (findAndGo(input.value)) input.blur();
      });
      input.addEventListener('input', function () { showSuggest(input.value); });
      input.addEventListener('focus', function () { input.select(); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggest(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggest(-1); }
        else if (e.key === 'Escape') hideSuggest();
      });
      input.addEventListener('blur', function () { window.setTimeout(hideSuggest, 150); });
    }
    if (more) more.addEventListener('click', function () { S.more += 50; render(); });
    if (less) less.addEventListener('click', function () { S.more = 15; render(); });
  }
  function start() {
    var card = $('ffr-card'), note = $('ffr-search-note');
    S.keys = Object.keys(data()).sort();
    if (!S.keys.length) { if (card) { clear(card); card.appendChild(el('p', 'ffr-card-empty', 'The neighborhood data could not be loaded. Please reload the page.')); } return; }
    wire();
    var want = '';
    try {
      var q = new URLSearchParams(window.location.search);
      want = (q.get('city') || '').trim();
      if (want && q.get('state') && want.indexOf(',') < 0) want += ', ' + q.get('state').trim();
    } catch (err) { want = ''; }
    var hit = want ? matches(want, 1)[0] : null;
    if (want && !hit && note) note.textContent = 'No city called "' + want + '" in the neighborhood data, so this shows ' + cityOf(DEFAULT_CITY).name + '.';
    setCity(hit || (data()[DEFAULT_CITY] ? DEFAULT_CITY : S.keys[0]), true);
  }

  window.FFRNeighborhoods = { state: S, setCity: setCity };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
