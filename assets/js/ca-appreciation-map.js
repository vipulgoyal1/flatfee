/* California home appreciation map (Flat Fee Realtor).
   Values come from assets/data/ca_metro_city_data.js: the California rows of the national city file
   (assets/data/us_metro_city_data.js), written by the same monthly update, so the refresh flows through.
   If that file is missing the script loads the national file instead. Boundaries come from assets/data/ca_city_shapes.js.
   The map itself is Google Maps; this script only draws the city colors on top of it.
   "City size" sets how large a city must be to appear; on Auto the bar drops as the visitor zooms in.
   A city page can embed a small version: it sets window.FFR_MAP_OPTIONS = { embed: true, city: 'San Jose', onPeriod: fn }
   before loading this script, provides only the map, tooltip, message and legend elements, and drives the period itself. */
(function () {
  'use strict';

  var OPT = window.FFR_MAP_OPTIONS || {};
  var DATA_URL = 'assets/data/ca_metro_city_data.js';             // California rows only: about 60 KB to download
  var NATIONAL_DATA_URL = 'assets/data/us_metro_city_data.js';    // the whole country, about 1.1 MB: used only if the file above is missing
  function cityData() { return window.CA_METRO_CITY_DATA || window.US_METRO_CITY_DATA || null; }
  var SHAPES_URL = 'assets/data/ca_city_shapes.js';

  var PERIODS = [
    { k: '1y', s: '1 yr', l: '1 year', a: '1-year' },
    { k: '3y', s: '3 yr', l: '3 years', a: '3-year' },
    { k: '5y', s: '5 yr', l: '5 years', a: '5-year' },
    { k: '10y', s: '10 yr', l: '10 years', a: '10-year' },
    { k: '20y', s: '20 yr', l: '20 years', a: '20-year' },
    { k: '25y', s: '25 yr', l: '25 years', a: '25-year' }
  ];
  // The period every page opens on: 0 = 1 yr, 1 = 3 yr, 2 = 5 yr, 3 = 10 yr, 4 = 20 yr, 5 = 25 yr. Keep it the same in every appreciation script.
  var DEFAULT_PERIOD = 0;
  // Falling values use red, rising values blue; both ramps go light to dark and the two arms match in lightness.
  var DIV = ['#8d1a19', '#d6423c', '#f09a90', '#84b9f3', '#257de0', '#0f4a96'];
  var SEQ = ['#84b9f3', '#569fee', '#2b83e6', '#1f6ac6', '#1452a4', '#0e3d7e'];
  // The one red for a decline on the all-blue scale (used when too few places declined for the red-to-blue scale)
  var NEG = DIV[1];
  var FILL_OPACITY = 0.68;

  // "City size". The data has no population figures, so like the U.S. city ranking this goes by Zillow's size rank,
  // with the same approximate table as assets/js/us_city_rankings_flexible.js: [population level, largest size rank that still counts].
  var POP_LEVELS = [[10000, 3179], [20000, 1894], [30000, 1329], [50000, 801], [75000, 499], [100000, 333], [150000, 179],
    [200000, 124], [300000, 69], [500000, 38], [1000000, 9]];
  // Auto: the further out the map is, the larger a city must be to show. [highest zoom level the step covers, population level].
  // Closer in than the last step, every city shows.
  var AUTO_STEPS = [[5, 50000], [6, 20000], [7, 10000]];
  var NARROW = 600;            // a map narrower than this (a phone) shows the same area one zoom level further out

  // [name, west, south, east, north]
  var REGIONS = [
    ['Bay Area', -123.05, 36.95, -121.55, 38.55],
    ['Sacramento area', -121.95, 38.2, -120.85, 39.0],
    ['Central Valley', -121.6, 35.0, -118.6, 38.1],
    ['Central Coast', -122.2, 34.3, -119.4, 37.1],
    ['Southern California', -120.7, 32.5, -115.9, 35.05],
    ['Los Angeles', -118.95, 33.65, -117.65, 34.4],
    ['Orange County', -118.15, 33.4, -117.4, 33.95],
    ['Inland Empire', -117.8, 33.4, -116.2, 34.3],
    ['San Diego', -117.45, 32.5, -116.7, 33.35],
    ['All of California', -124.5, 32.5, -114.1, 42.05]
  ];

  // City pages on this site (file names without .html). Add a name here when a new city page goes live.
  var CITY_PAGES = ['Anaheim', 'Bakersfield', 'Berkeley', 'Chula-Vista', 'Concord', 'Cupertino', 'Dublin', 'Elk-Grove', 'Fremont', 'Fresno',
    'Glendale', 'Hayward', 'Huntington-Beach', 'Irvine', 'Livermore', 'Long-Beach', 'Los-Angeles', 'Los-Gatos', 'Milpitas', 'Modesto',
    'Oakland', 'Palo-Alto', 'Pasadena', 'Pleasanton', 'Riverside', 'Roseville', 'Sacramento', 'Salinas', 'San-Diego', 'San-Francisco',
    'San-Jose', 'San-Luis-Obispo', 'San-Mateo', 'San-Ramon', 'Santa-Ana', 'Santa-Barbara', 'Santa-Clara', 'Santa-Clarita', 'Santa-Cruz',
    'Santa-Rosa', 'Stockton', 'Sunnyvale', 'Ventura'];

  // Quieter base map so the city colors stay readable.
  var MAP_STYLE = [
    { stylers: [{ saturation: -55 }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    { featureType: 'transit', stylers: [{ visibility: 'off' }] },
    { featureType: 'road', elementType: 'labels.icon', stylers: [{ lightness: 20 }] },
    { featureType: 'administrative.neighborhood', stylers: [{ visibility: 'off' }] },
    // water in pale gray: the default blue would read as one more rising city
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dde2e6' }] },
    { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#7f8a93' }] }
  ];

  var S = {
    pi: DEFAULT_PERIOD, sel: null, all: false,
    pop: 'auto', level: 0, lim: Infinity, pools: {}, pendingRegion: null, settled: false, settling: false, styleDue: false,
    rows: [], byKey: {}, mapped: [], shapes: {}, state: {},
    view: [], viewIsState: true, cur: null, ordView: [], rankView: {},
    sig: '', map: null, mapReady: false, dataReady: false, featuresAdded: false, mapFailed: false, legendInMap: false, pendingCity: null
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function pct(v) {
    if (v == null) return '–';
    var a = Math.abs(v).toFixed(1);
    if (Number(a) === 0) return '0.0%';
    return (v < 0 ? '−' : '+') + a + '%';
  }
  function usd(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
  function shortUsd(v) { return v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : '$' + Math.round(v / 1e3) + 'K'; }
  // Same formula as the calculator on the home page: 2.5% commission less the flat fee.
  function cashback(price) {
    var fee = price <= 1e6 ? 6895 : Math.min(7895, 6895 + Math.ceil((price - 1e6) / 1e5) * 100);
    return Math.round(price * 0.025 - fee);
  }
  function quant(sorted, p) {
    var k = (sorted.length - 1) * p, f = Math.floor(k);
    return sorted[f] + (sorted[Math.min(f + 1, sorted.length - 1)] - sorted[f]) * (k - f);
  }

  /* ---------- which cities are shown ---------- */
  function narrow() { var box = $('ffr-map'); return !!box && box.offsetWidth > 0 && box.offsetWidth < NARROW; }
  function levelAt(zoom) {
    // the population level in force: the visitor's own choice, or the Auto step for this zoom (0 means every city)
    if (S.pop !== 'auto') return S.pop;
    if (zoom == null) return 0;                          // no map: the table lists every city
    var z = zoom + (narrow() ? 1 : 0);
    for (var i = 0; i < AUTO_STEPS.length; i++) if (z <= AUTO_STEPS[i][0]) return AUTO_STEPS[i][1];
    return 0;
  }
  function limitOf(level) {
    for (var i = 0; level && i < POP_LEVELS.length; i++) if (POP_LEVELS[i][0] === level) return POP_LEVELS[i][1];
    return Infinity;
  }
  function levelText(level) { return Number(level).toLocaleString('en-US') + '+'; }
  function pool(level) {
    if (!level) return S.rows;
    if (!S.pools[level]) { var lim = limitOf(level); S.pools[level] = S.rows.filter(function (r) { return r.size <= lim; }); }
    return S.pools[level];
  }
  function mapZoom() { return S.mapReady && S.map && S.map.getZoom ? S.map.getZoom() : null; }
  function slug(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  /* ---------- color classes ---------- */
  function classify(vals, diverging) {
    var s = vals.slice().sort(function (a, b) { return a - b; });
    var breaks, colors, ticks, i;
    if (diverging) {
      var abs = s.map(Math.abs).sort(function (a, b) { return a - b; });
      var p85 = quant(abs, 0.85), steps = [3, 6, 12, 18, 24, 30, 36, 48, 60, 90, 120], x2 = steps[0];
      for (i = 0; i < steps.length; i++) if (Math.abs(steps[i] - p85) < Math.abs(x2 - p85)) x2 = steps[i];
      breaks = [-x2, -x2 / 2, 0, x2 / 2, x2];
      colors = DIV;
      ticks = breaks.map(function (b) { return (b > 0 ? '+' : b < 0 ? '−' : '') + Math.abs(b) + '%'; });
    } else {
      // Declines get a red class of their own (below); the six blues are spread over the places that did not decline.
      var up = s.filter(function (v) { return v >= 0; }), hasNeg = up.length < s.length;
      if (!up.length) return classify(vals, true);
      var range = up[up.length - 1] - up[0];
      var u = range >= 150 ? 10 : range >= 60 ? 5 : range >= 25 ? 2 : 1;
      breaks = [1, 2, 3, 4, 5].map(function (n) { return Math.round(quant(up, n / 6) / u) * u; });
      if (hasNeg && breaks[0] <= 0) breaks[0] = u;
      for (i = 1; i < breaks.length; i++) if (breaks[i] <= breaks[i - 1]) breaks[i] = breaks[i - 1] + u;
      colors = SEQ;
      ticks = breaks.map(function (b) { return (b < 0 ? '−' : '') + Math.abs(b) + '%'; });
      if (hasNeg) {
        // A decline is always red: one more class below 0%, shown first in the legend.
        breaks = [0].concat(breaks);
        colors = [NEG].concat(SEQ);
        ticks = ['0%'].concat(ticks);
      }
    }
    return { breaks: breaks, colors: colors, ticks: ticks };
  }
  function colorOf(v) {
    if (v == null || !S.cur) return null;
    var b = S.cur.cls.breaks, n = 0;
    for (var i = 0; i < b.length; i++) if (v >= b[i]) n++;
    return S.cur.cls.colors[n];
  }

  /* ---------- data ---------- */
  function loadScript(src, done) {
    var s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = function () { done(null); };
    s.onerror = function () { done(new Error('could not load ' + src)); };
    document.head.appendChild(s);
  }
  function buildRows() {
    var D = cityData() || {}, SH = window.CA_CITY_SHAPES || { features: [] };
    var P = SH.precision || 1e5, rows = [];
    SH.features.forEach(function (f) { S.shapes[f[0]] = f; });
    Object.keys(D).forEach(function (metro) {
      (D[metro] || []).forEach(function (r) {
        if (!r || r.state !== 'CA') return;
        var key = r.city + '|' + r.county;
        var row = {
          key: key, city: r.city, county: String(r.county || '').replace(/ County$/, ''), size: typeof r.sizeRank === 'number' ? r.sizeRank : 1e9,
          price: typeof r.typical_price === 'number' ? r.typical_price : 0,
          r: PERIODS.map(function (p) { var v = r['total_return_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
          c: PERIODS.map(function (p) { var v = r['cagr_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
          bb: null, page: ''
        };
        var sh = S.shapes[key];
        if (sh) {
          row.bb = [sh[1][0] / P, sh[1][1] / P, sh[1][2] / P, sh[1][3] / P];
          row.cx = (row.bb[0] + row.bb[2]) / 2; row.cy = (row.bb[1] + row.bb[3]) / 2;
        }
        rows.push(row);
      });
    });
    rows.sort(function (a, b) { return a.size - b.size || (a.key < b.key ? -1 : 1); });
    rows.forEach(function (r) { S.byKey[r.key] = r; });
    CITY_PAGES.forEach(function (slug) {
      var name = slug.replace(/-/g, ' ');
      for (var i = 0; i < rows.length; i++) if (rows[i].city === name) { rows[i].page = slug + '.html'; break; }
    });
    S.rows = rows;
    S.mapped = rows.filter(function (r) { return !!r.bb; });
  }
  function statewide(pi, level) {
    // statewide ranks and color classes for one period, among the cities of one population level (0 = all)
    var k = pi + ':' + (level || 0);
    if (!S.state[k]) {
      var withVal = pool(level).filter(function (r) { return r.r[pi] != null; });
      var vals = withVal.map(function (r) { return r.r[pi]; });
      var neg = vals.filter(function (v) { return v < 0; }).length;
      // red for falling values is decided once per period, from all cities, so the colors do not flip while zooming
      var div = level ? statewide(pi, 0).div : vals.length > 0 && neg / vals.length >= 0.05;
      var ord = withVal.slice().sort(function (a, b) { return b.r[pi] - a.r[pi] || a.size - b.size; });
      var rank = {};
      ord.forEach(function (r, i) { rank[r.key] = i + 1; });
      S.state[k] = { n: vals.length, div: div, cls: vals.length ? classify(vals, div) : { breaks: [0, 0, 0, 0, 0], colors: SEQ, ticks: ['', '', '', '', ''] }, rank: rank };
    }
    return S.state[k];
  }

  /* ---------- what is in view, and the scale that goes with it ---------- */
  function computeView() {
    var pi = S.pi, level = levelAt(mapZoom()), lim = limitOf(level), st = statewide(pi, level);
    var b = S.mapReady && S.map && S.map.getBounds ? S.map.getBounds() : null;
    S.level = level; S.lim = lim;
    if (!b) { S.view = pool(level).slice(); S.viewIsState = true; }
    else {
      var ne = b.getNorthEast(), sw = b.getSouthWest();
      var n = ne.lat(), e = ne.lng(), s = sw.lat(), w = sw.lng();
      S.view = S.mapped.filter(function (r) { return r.size <= lim && r.cx >= w && r.cx <= e && r.cy >= s && r.cy <= n; });
      S.viewIsState = false;
    }
    var withVal = S.view.filter(function (r) { return r.r[pi] != null; });
    S.ordView = withVal.slice().sort(function (a, b) { return b.r[pi] - a.r[pi] || a.size - b.size; });
    S.rankView = {};
    S.ordView.forEach(function (r, i) { S.rankView[r.key] = i + 1; });
    if (!S.viewIsState && withVal.length >= 12) {
      S.cur = { cls: classify(withVal.map(function (r) { return r.r[pi]; }), st.div), local: true, n: withVal.length };
    } else {
      S.cur = { cls: st.cls, local: false, n: st.n };
    }
  }

  /* ---------- map ---------- */
  function styleFn(feature) {
    var r = S.byKey[feature.getId()], v = r ? r.r[S.pi] : null, c = colorOf(v);
    // smaller than the level in force: hidden, except while it is the selected city. Nothing is hidden until the map has settled (see restyle).
    if (S.settled && r && r.size > S.lim && r.key !== S.sel) return { visible: false };
    if (!c) return { fillOpacity: 0, strokeColor: '#7d7d7d', strokeWeight: 0.6, strokeOpacity: 0.7, zIndex: 1 };
    return { fillColor: c, fillOpacity: FILL_OPACITY, strokeColor: '#ffffff', strokeWeight: 0.8, strokeOpacity: 0.95, zIndex: 1 };
  }
  function restyle() {
    // Google's Data layer can come up blank if cities are hidden before the map has drawn for the first time
    // (a map that starts below the fold only starts once it scrolls into view). So changes wait for the first idle.
    if (!S.featuresAdded) return;
    if (!S.settled) { S.styleDue = true; return; }
    S.map.data.setStyle(styleFn);
  }
  function markSelected() {
    if (!S.featuresAdded) return;
    S.map.data.revertStyle();
    if (S.sel) {
      var f = S.map.data.getFeatureById(S.sel);
      if (f) S.map.data.overrideStyle(f, { strokeColor: '#1b1b1b', strokeWeight: 3, strokeOpacity: 1, zIndex: 4 });
    }
  }
  function decode(sh, P) {
    return sh[2].map(function (poly) {
      return poly.map(function (ring) {
        var x = 0, y = 0, out = [];
        for (var i = 0; i < ring.length; i += 2) { x += ring[i]; y += ring[i + 1]; out.push([x / P, y / P]); }
        out.push(out[0]);
        return out;
      });
    });
  }
  function addFeatures() {
    if (S.featuresAdded || !S.mapReady || !S.dataReady) return;
    var P = (window.CA_CITY_SHAPES && window.CA_CITY_SHAPES.precision) || 1e5;
    var fc = { type: 'FeatureCollection', features: S.mapped.map(function (r) {
      return { type: 'Feature', id: r.key, properties: {}, geometry: { type: 'MultiPolygon', coordinates: decode(S.shapes[r.key], P) } };
    }) };
    computeView();
    S.sig = S.pi + '|' + S.cur.cls.breaks.join(',') + '|' + S.cur.cls.colors[0] + '|' + S.lim;
    S.map.data.setStyle(styleFn);
    S.map.data.addGeoJson(fc);
    S.featuresAdded = true;
    var data = S.map.data;
    data.addListener('mouseover', function (e) {
      var key = e.feature.getId();
      if (key !== S.sel) data.overrideStyle(e.feature, { strokeColor: '#1b1b1b', strokeWeight: 2, strokeOpacity: 1, zIndex: 3 });
      showTip(S.byKey[key], e);
    });
    data.addListener('mousemove', function (e) { showTip(S.byKey[e.feature.getId()], e); });
    data.addListener('mouseout', function (e) {
      if (e.feature.getId() !== S.sel) data.revertStyle(e.feature);
      hideTip();
    });
    data.addListener('click', function (e) {
      var key = e.feature.getId();
      select(key === S.sel ? null : key, false);
      if (S.sel) showTip(S.byKey[key], e);
    });
    if (S.pendingCity) { var want = S.pendingCity; S.pendingCity = null; findAndGo(want); }
  }
  function createMap() {
    if (S.map || !window.google || !google.maps || !google.maps.Map) return;
    var g = google.maps, box = $('ffr-map');
    embedFailed(false);
    try {
      S.map = new g.Map(box, {
        center: { lat: 37.77, lng: -122.2 }, zoom: window.innerWidth < 700 ? 8 : 9, minZoom: 5, maxZoom: 15,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false,
        zoomControl: true, cameraControl: false,
        restriction: { latLngBounds: { north: 43.6, south: 30.9, west: -128.5, east: -110.5 }, strictBounds: false },
        styles: MAP_STYLE
      });
    } catch (err) { if (window.console && console.error) console.error('Appreciation map could not start:', err); S.map = null; mapsFailed('error'); return; }
    S.mapReady = true; S.mapFailed = false;
    setMsg('');
    var legend = $('ffr-legend');
    if (legend && !OPT.embed && g.ControlPosition && S.map.controls && box.offsetWidth >= 760) {
      legend.classList.add('ffr-legend-in');
      S.map.controls[g.ControlPosition.LEFT_BOTTOM].push(legend);
      S.legendInMap = true;
    }
    S.map.addListener('idle', function () {
      hideTip(); refresh(true);
      if (!S.settled && !S.settling) {
        S.settling = true;
        window.setTimeout(function () { S.settled = true; S.styleDue = false; restyle(); markSelected(); }, 80);
      }
    });
    S.map.addListener('click', function () { hideTip(); });
    S.map.addListener('zoom_changed', function () {
      // show or hide the smaller cities as soon as the zoom level changes; the panel and lists follow when the map settles
      var lim = limitOf(levelAt(mapZoom()));
      if (S.featuresAdded && lim !== S.lim) { S.lim = lim; restyle(); }
    });
    if (S.pendingRegion != null) { goRegion(S.pendingRegion); S.pendingRegion = null; }
    addFeatures();
    refresh(false);
  }
  function mapsReady() {
    var g = window.google && google.maps;
    if (!g) return;
    if (g.importLibrary) {
      Promise.all([g.importLibrary('maps'), g.importLibrary('core')]).then(createMap, createMap);
    } else createMap();
  }
  function mapsFailed(why) {
    if (S.mapReady && why !== 'auth') return;
    S.mapFailed = true;
    embedFailed(true);
    setMsg(why === 'auth'
      ? 'Google Maps did not accept the map key for this web address, so the map cannot be shown here.' + (OPT.embed ? '' : ' The rankings below still work.')
      : 'The map could not be loaded.' + (OPT.embed ? '' : ' The rankings below cover all of California.'));
    if (why === 'auth') S.mapReady = false;
    refresh(false);
    if (S.pendingCity && S.dataReady) { var w = S.pendingCity; S.pendingCity = null; findAndGo(w); }
  }
  // on a city page a map that cannot load leaves only its message behind, not an empty box
  function embedFailed(on) { var m = OPT.embed ? $('ffr-mini') : null; if (m) m.classList.toggle('is-failed', on); }
  function setMsg(text) {
    var m = $('ffr-mapmsg');
    if (!m) return;
    m.textContent = text;
    m.hidden = !text;
  }

  /* ---------- tooltip ---------- */
  function showTip(r, e) {
    var tip = $('ffr-tip'), wrap = $('ffr-mapwrap');
    if (!r || !tip || !wrap) return;
    var d = e && e.domEvent, pi = S.pi, v = r.r[pi];
    clear(tip);
    tip.appendChild(el('div', 'ffr-tip-name', r.city));
    tip.appendChild(el('div', 'ffr-tip-val', v == null ? 'No data' : pct(v)));
    tip.appendChild(el('div', 'ffr-tip-sub', v == null ? 'for ' + PERIODS[pi].l : 'over ' + PERIODS[pi].l + (pi === 0 || r.c[pi] == null ? '' : ', ' + pct(r.c[pi]) + ' a year')));
    if (v != null) tip.appendChild(el('div', 'ffr-tip-sub', rankText(r, pi) + (r.price ? ' · ' + shortUsd(r.price) : '')));
    tip.hidden = false;
    var b = wrap.getBoundingClientRect(), x = b.width / 2, y = 60;
    if (d && typeof d.clientX === 'number') { x = d.clientX - b.left; y = d.clientY - b.top; }
    else if (d && d.changedTouches && d.changedTouches[0]) { x = d.changedTouches[0].clientX - b.left; y = d.changedTouches[0].clientY - b.top; }
    var tw = tip.offsetWidth || 200, th = tip.offsetHeight || 96;
    var left = x + 14, top = y + 16;
    if (left + tw > b.width - 6) left = x - tw - 14;
    if (top + th > b.height - 6) top = y - th - 12;
    tip.style.left = Math.max(6, left) + 'px';
    tip.style.top = Math.max(6, top) + 'px';
  }
  function hideTip() { var tip = $('ffr-tip'); if (tip) tip.hidden = true; }
  function rankText(r, pi) {
    // ranked among the cities of the level on the map; a city below that level is ranked among all cities
    var st = statewide(pi, S.level);
    if (S.level && st.rank[r.key]) return 'Rank ' + st.rank[r.key] + ' of ' + st.n + ' California cities of ' + levelText(S.level);
    st = statewide(pi, 0);
    return 'Rank ' + st.rank[r.key] + ' of ' + st.n + ' in California';
  }

  /* ---------- actions ---------- */
  function setPeriod(pi) { if (pi === S.pi) return; S.pi = pi; hideTip(); refresh(false); if (OPT.onPeriod) OPT.onPeriod(pi); }
  function select(key, move) {
    var before = S.sel ? S.byKey[S.sel] : null;
    S.sel = key && S.byKey[key] ? key : null;
    var now = S.sel ? S.byKey[S.sel] : null;
    // a city below the level is drawn only while it is selected
    if ((before && before.size > S.lim) || (now && now.size > S.lim)) restyle();
    if (S.sel && move && S.mapReady && S.byKey[S.sel].bb && OPT.embed) embedView(S.byKey[S.sel]);
    else if (S.sel && move && S.mapReady && S.byKey[S.sel].bb) {
      var bb = S.byKey[S.sel].bb, padX = Math.max(0.06, (bb[2] - bb[0]) * 0.9), padY = Math.max(0.05, (bb[3] - bb[1]) * 0.9);
      S.map.fitBounds({ west: bb[0] - padX, south: bb[1] - padY, east: bb[2] + padX, north: bb[3] + padY });
    }
    markSelected();
    if (!OPT.embed) { renderCard(); renderLists(); renderTable(); }
  }
  // The box around a city's largest piece. Islands and far-off annexes (San Francisco's Farallon Islands) would otherwise pull the small map off the city.
  function mainBox(r) {
    var sh = S.shapes[r.key];
    if (!sh || !sh[2]) return r.bb;
    var P = (window.CA_CITY_SHAPES && window.CA_CITY_SHAPES.precision) || 1e5, best = null, bestArea = -1;
    decode(sh, P).forEach(function (poly) {
      var ring = poly[0], a = 0;
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
      if (Math.abs(a) > bestArea) { bestArea = Math.abs(a); best = ring; }
    });
    if (!best) return r.bb;
    var b = [Infinity, Infinity, -Infinity, -Infinity];
    best.forEach(function (p) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; });
    return b;
  }
  function embedView(r) {
    // a city page's small map: the city in the middle with its neighbors around it, set directly so it does not depend on when Google draws the map
    var box = $('ffr-map'), w = (box && box.offsetWidth) || 600, h = (box && box.offsetHeight) || 400, bb = mainBox(r);
    var padX = Math.max(0.05, (bb[2] - bb[0]) * 0.3), padY = Math.max(0.04, (bb[3] - bb[1]) * 0.3);
    var my = function (lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); };
    var zx = Math.log(w * 360 / (256 * (bb[2] - bb[0] + 2 * padX))) / Math.LN2;
    var zy = Math.log(h * 2 * Math.PI / (256 * (my(bb[3] + padY) - my(bb[1] - padY)))) / Math.LN2;
    S.map.setCenter({ lat: (bb[1] + bb[3]) / 2, lng: (bb[0] + bb[2]) / 2 });
    S.map.setZoom(Math.max(8, Math.min(10, Math.floor(Math.min(zx, zy)))));
  }
  function findAndGo(text) {
    var q = String(text || '').trim().toLowerCase();
    if (!q) return false;
    var name = q.split(',')[0].trim(), county = (q.split(',')[1] || '').replace(/county/, '').trim();
    var hit = null, i, r;
    for (i = 0; i < S.rows.length && !hit; i++) { r = S.rows[i]; if (r.city.toLowerCase() === name && (!county || r.county.toLowerCase() === county)) hit = r; }
    for (i = 0; i < S.rows.length && !hit; i++) { r = S.rows[i]; if (r.city.toLowerCase().indexOf(name) === 0) hit = r; }
    var note = $('ffr-search-note');
    if (!hit) { if (note) note.textContent = 'No California city by that name in the data.'; return false; }
    if (note) note.textContent = hit.bb ? '' : hit.city + ' is in the data but has no boundary to draw, so it is shown in the panel only.';
    select(hit.key, true);
    return true;
  }
  function goRegion(i) {
    var r = REGIONS[i];
    if (r && S.mapReady) S.map.fitBounds({ west: r[1], south: r[2], east: r[3], north: r[4] });
  }

  /* ---------- rendering ---------- */
  function refresh(fromIdle) {
    if (!S.dataReady) return;
    computeView();
    var sig = S.pi + '|' + S.cur.cls.breaks.join(',') + '|' + S.cur.cls.colors[0] + '|' + S.lim;
    if (S.featuresAdded && sig !== S.sig) { S.sig = sig; restyle(); }
    if (S.featuresAdded && !fromIdle) markSelected();
    renderLegend();
    if (!OPT.embed) { renderButtons(); renderPop(); renderCard(); renderLists(); renderTable(); }
  }
  function renderButtons() {
    var box = $('ffr-periods');
    if (!box) return;
    if (!box.firstChild) {
      PERIODS.forEach(function (p, i) {
        var b = el('button', 'ffr-pbtn', p.s);
        b.type = 'button';
        b.addEventListener('click', function () { setPeriod(i); });
        box.appendChild(b);
      });
    }
    Array.prototype.forEach.call(box.children, function (b, i) {
      b.classList.toggle('is-on', i === S.pi);
      b.setAttribute('aria-pressed', i === S.pi ? 'true' : 'false');
    });
  }
  function renderPop() {
    var sel = $('ffr-pop'), note = $('ffr-pop-note');
    if (sel && sel.options.length > 1 && sel.value !== String(S.pop)) sel.value = String(S.pop);
    if (note) note.textContent = S.pop !== 'auto' || !S.mapReady ? '' : S.level ? 'Showing cities of ' + levelText(S.level) : 'Showing every city';
  }
  function renderLegend() {
    var box = $('ffr-legend');
    if (!box || !S.cur) return;
    clear(box);
    box.appendChild(el('div', 'ffr-lg-title', 'Change in typical home value, ' + PERIODS[S.pi].l));
    var sw = el('div', 'ffr-lg-sw');
    S.cur.cls.colors.forEach(function (c) { var d = el('div'); d.style.background = c; sw.appendChild(d); });
    box.appendChild(sw);
    var tk = el('div', 'ffr-lg-tk');
    S.cur.cls.ticks.forEach(function (t) { var d = el('div'); d.appendChild(el('span', null, t)); tk.appendChild(d); });
    tk.appendChild(el('div'));
    box.appendChild(tk);
    box.appendChild(el('div', 'ffr-lg-note', S.cur.local ? 'Colors compare the ' + S.cur.n + ' cities in view.'
      : 'Colors compare all ' + S.cur.n + ' California cities' + (S.level ? ' of ' + levelText(S.level) : '') + '.'));
  }
  function renderCard() {
    var box = $('ffr-card');
    if (!box) return;
    clear(box);
    var pi = S.pi, p = PERIODS[pi];
    var r = S.sel ? S.byKey[S.sel] : S.ordView[0];
    if (!r) {
      box.appendChild(el('div', 'ffr-kicker', 'Nothing in view'));
      box.appendChild(el('p', 'ffr-card-empty', !S.level ? 'No cities with ' + p.a + ' data in this part of the map. Zoom out, or jump to a region above.'
        : 'No cities of ' + levelText(S.level) + ' people with ' + p.a + ' data in this part of the map. ' + (S.pop === 'auto' ? 'Zoom in and smaller cities appear.' : 'Choose a lower level under City size, or move the map.')));
      return;
    }
    var v = r.r[pi];
    box.appendChild(el('div', 'ffr-kicker', S.sel ? 'Selected city' : (S.viewIsState ? 'Fastest in California over ' : 'Fastest in view over ') + p.l));
    box.appendChild(el('h2', 'ffr-card-name', r.city));
    box.appendChild(el('div', 'ffr-card-county', r.county + ' County' + (r.price ? ' · typical home value ' + usd(r.price) : '')));
    var big = el('div', 'ffr-card-big');
    big.appendChild(el('div', 'ffr-card-val', v == null ? 'No data' : pct(v)));
    big.appendChild(el('div', 'ffr-card-sub', v == null ? 'for ' + p.l : 'over ' + p.l + (pi === 0 || r.c[pi] == null ? '' : ', ' + pct(r.c[pi]) + ' a year')));
    box.appendChild(big);
    var rankLine = v == null ? 'Zillow has no ' + p.a + ' history for this city.' : rankText(r, pi);
    if (v != null && !S.viewIsState && S.rankView[r.key]) rankLine += ' · ' + S.rankView[r.key] + ' of ' + S.ordView.length + ' in view';
    box.appendChild(el('div', 'ffr-card-rank', rankLine));
    var grid = el('div', 'ffr-card-grid');
    PERIODS.forEach(function (q, j) {
      var t = el('button', 'ffr-tile' + (j === pi ? ' is-on' : ''));
      t.type = 'button';
      t.setAttribute('aria-label', q.l + ': ' + pct(r.r[j]) + '. Show this period on the map.');
      t.appendChild(el('span', 'ffr-tile-l', q.s));
      t.appendChild(el('span', 'ffr-tile-v', pct(r.r[j])));
      t.addEventListener('click', function () { setPeriod(j); });
      grid.appendChild(t);
    });
    box.appendChild(grid);
    var cash = r.price ? cashback(r.price) : 0;
    var line = el('p', 'ffr-card-cash');
    if (cash >= 2000) {
      line.appendChild(document.createTextNode('Estimated buyer cashback on a typical ' + r.city + ' home: about '));
      line.appendChild(el('strong', null, usd(cash)));
      line.appendChild(document.createTextNode('. That is the 2.5% seller-paid commission less our flat fee.'));
    } else {
      line.appendChild(document.createTextNode('Buying in ' + r.city + '? We charge a flat fee and rebate the rest of the commission. Selling? Same flat fee.'));
    }
    box.appendChild(line);
    var acts = el('div', 'ffr-card-actions');
    var a1 = el('a', 'ffr-btn ffr-btn-solid', 'See how cashback works'); a1.href = 'process.html'; acts.appendChild(a1);
    if (r.page) { var a2 = el('a', 'ffr-btn ffr-btn-line', 'Open the ' + r.city + ' page'); a2.href = r.page; acts.appendChild(a2); }
    box.appendChild(acts);
  }
  function listInto(box, title, items, maxAbs) {
    var wrap = el('div');
    wrap.appendChild(el('h3', 'ffr-list-title', title));
    var ul = el('div', 'ffr-list');
    items.forEach(function (r) {
      var v = r.r[S.pi];
      var b = el('button', 'ffr-list-row' + (r.key === S.sel ? ' is-on' : ''));
      b.type = 'button';
      b.appendChild(el('span', 'ffr-list-rank', String(S.rankView[r.key])));
      var mid = el('span', 'ffr-list-mid');
      mid.appendChild(el('span', 'ffr-list-name', r.city));
      var bar = el('span', 'ffr-list-bar');
      bar.style.width = Math.max(2, Math.round(Math.abs(v) / (maxAbs || 1) * 100)) + '%';
      bar.style.background = colorOf(v) || '#cccccc';
      mid.appendChild(bar);
      b.appendChild(mid);
      b.appendChild(el('span', 'ffr-list-val', pct(v)));
      b.addEventListener('click', function () { select(r.key === S.sel ? null : r.key, false); });
      ul.appendChild(b);
    });
    wrap.appendChild(ul);
    box.appendChild(wrap);
  }
  function renderLists() {
    var box = $('ffr-lists');
    if (!box) return;
    clear(box);
    var ord = S.ordView, p = PERIODS[S.pi];
    if (ord.length < 2) { box.hidden = true; return; }
    box.hidden = false;
    var maxAbs = 0;
    ord.forEach(function (r) { var a = Math.abs(r.r[S.pi]); if (a > maxAbs) maxAbs = a; });
    var n = Math.min(5, Math.floor(ord.length / 2));
    listInto(box, 'Fastest, ' + p.l, ord.slice(0, n), maxAbs);
    listInto(box, 'Slowest, ' + p.l, ord.slice(-n).reverse(), maxAbs);      // slowest first
  }
  function renderTable() {
    var head = $('ffr-table-head'), body = $('ffr-table-body'), sub = $('ffr-table-sub'), more = $('ffr-table-more'), title = $('ffr-table-title');
    if (!head || !body) return;
    var pi = S.pi, p = PERIODS[pi], ord = S.ordView;
    var ofLevel = S.level ? ' of ' + levelText(S.level) + ' people' : '';
    if (title) title.textContent = S.viewIsState ? (S.level ? 'California cities of ' + levelText(S.level) + ', ranked' : 'All California cities, ranked') : 'Cities in this view, ranked';
    if (sub) {
      sub.textContent = ord.length + (ord.length === 1 ? ' city' : S.level ? ' cities' : ' cities and towns') + ofLevel + (S.viewIsState ? ' in California' : ' in the part of the map you are looking at') +
        ', ranked by ' + p.a + ' change in typical home value. Choose a period heading to re-rank' + (S.mapReady ? ', or a city to outline it on the map.' : '.') +
        (S.viewIsState ? '' : ' Move the map and this list follows.');
    }
    if (!head.firstChild) {
      var tr = el('tr');
      [['Rank', 'ffr-num'], ['City', ''], ['County', '']].forEach(function (c) { var th = el('th', c[1], c[0]); th.scope = 'col'; tr.appendChild(th); });
      PERIODS.forEach(function (q, j) {
        var th = el('th', 'ffr-num ffr-col-' + j); th.scope = 'col';
        var b = el('button', 'ffr-th-btn', q.s); b.type = 'button';
        b.setAttribute('aria-label', 'Rank by ' + q.a + ' change');
        b.addEventListener('click', function () { setPeriod(j); });
        th.appendChild(b); tr.appendChild(th);
      });
      var tv = el('th', 'ffr-num', 'Typical value'); tv.scope = 'col'; tr.appendChild(tv);
      head.appendChild(tr);
    }
    var table = head.parentNode;
    if (table) table.className = 'ffr-table ffr-p' + pi;
    clear(body);
    var shown = S.all ? ord : ord.slice(0, 15);
    var frag = document.createDocumentFragment();
    shown.forEach(function (r) {
      var tr = el('tr', r.key === S.sel ? 'is-on' : '');
      tr.appendChild(el('td', 'ffr-num ffr-rank', String(S.rankView[r.key])));
      var th = el('th'); th.scope = 'row';
      var b = el('button', 'ffr-row-btn'); b.type = 'button';
      var dot = el('span', 'ffr-dot'); dot.style.background = colorOf(r.r[pi]) || '#ffffff';
      b.appendChild(dot);
      var nm = el('span');
      nm.appendChild(document.createTextNode(r.city));
      nm.appendChild(el('span', 'ffr-row-cur', pct(r.r[pi]) + ' over ' + p.l));
      b.appendChild(nm);
      b.addEventListener('click', function () { select(r.key === S.sel ? null : r.key, false); });
      th.appendChild(b); tr.appendChild(th);
      tr.appendChild(el('td', 'ffr-county', r.county));
      PERIODS.forEach(function (q, j) { tr.appendChild(el('td', 'ffr-num ffr-col-' + j, pct(r.r[j]))); });
      tr.appendChild(el('td', 'ffr-num', r.price ? usd(r.price) : '–'));
      frag.appendChild(tr);
    });
    body.appendChild(frag);
    if (more) {
      more.hidden = ord.length <= 15;
      more.textContent = S.all ? 'Show the top 15 only' : 'Show all ' + ord.length;
    }
  }

  /* ---------- start ---------- */
  function wireControls() {
    var form = $('ffr-search-form'), input = $('ffr-search'), region = $('ffr-region'), more = $('ffr-table-more'), list = $('ffr-city-list'), pop = $('ffr-pop');
    if (pop) {
      clear(pop);
      [['auto', 'Auto'], ['0', 'All cities']].concat(POP_LEVELS.map(function (l) { return [String(l[0]), levelText(l[0]) + ' people']; })).forEach(function (o) {
        var opt = el('option', null, o[1]); opt.value = o[0]; pop.appendChild(opt);
      });
      pop.value = String(S.pop);
      pop.addEventListener('change', function () { S.pop = pop.value === 'auto' ? 'auto' : Number(pop.value); S.all = false; hideTip(); refresh(false); });
    }
    if (region) {
      REGIONS.forEach(function (r, i) { var o = el('option', null, r[0]); o.value = String(i); region.appendChild(o); });
      region.addEventListener('change', function () { if (region.value !== '') goRegion(Number(region.value)); region.value = ''; });
    }
    if (form && input) {
      form.addEventListener('submit', function (e) { e.preventDefault(); if (findAndGo(input.value)) input.blur(); });
      input.addEventListener('change', function () { if (input.value) findAndGo(input.value); });
    }
    if (list) {
      var seen = {}, frag = document.createDocumentFragment();
      S.rows.forEach(function (r) { seen[r.city] = (seen[r.city] || 0) + 1; });
      S.rows.forEach(function (r) { var o = el('option'); o.value = seen[r.city] > 1 ? r.city + ', ' + r.county + ' County' : r.city; frag.appendChild(o); });
      list.appendChild(frag);
    }
    if (more) more.addEventListener('click', function () { S.all = !S.all; renderTable(); });
  }
  function dataLoaded() {
    buildRows();
    S.dataReady = true;
    var app = $('ffr-map-app');
    if (app) app.classList.add('is-ready');
    if (!OPT.embed) wireControls();
    try { S.pendingCity = OPT.city || new URLSearchParams(window.location.search).get('city'); } catch (err) { S.pendingCity = OPT.city || null; }
    addFeatures();           // also opens the ?city= link once the shapes are on the map
    refresh(false);
    if (S.pendingCity && S.mapFailed) { var w = S.pendingCity; S.pendingCity = null; findAndGo(w); }
  }
  function start() {
    var left = 2, failed = false;
    function done(err) {
      if (err) failed = true;
      if (--left) return;
      if (failed || !cityData()) { setMsg('The city data could not be loaded. Please reload the page.'); return; }
      dataLoaded();
    }
    try {
      var want = OPT.embed ? '' : slug(new URLSearchParams(window.location.search).get('region') || '');
      REGIONS.forEach(function (r, i) { if (want && slug(r[0]) === want) S.pendingRegion = i; });
    } catch (err) { S.pendingRegion = null; }
    if (cityData()) done(null);
    else loadScript(DATA_URL, function (err) {
      if (!err && cityData()) { done(null); return; }
      loadScript(NATIONAL_DATA_URL, done);
    });
    if (window.CA_CITY_SHAPES) done(null); else loadScript(SHAPES_URL, done);
    if (window.__ffrMapsAuthFailed) mapsFailed('auth');
    else if (window.__ffrMapsReady) mapsReady();
    window.setTimeout(function () { if (!S.mapReady && !S.mapFailed) mapsFailed('timeout'); }, 12000);
  }

  window.FFRAppreciationMap = { mapsReady: mapsReady, mapsFailed: mapsFailed, state: S, setPeriod: setPeriod };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
