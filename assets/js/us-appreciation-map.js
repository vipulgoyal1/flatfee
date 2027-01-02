/* U.S. home appreciation map (Flat Fee Realtor).
   Values:    assets/data/us_metro_city_data.js  (the file the U.S. city ranking uses; the monthly refresh flows through)
   Locations: assets/data/us_city_points.js      (one point per city)
   Outlines:  assets/data/city-shapes/t_*.js     (2-degree tiles, fetched only for the area on screen)
   Zoomed out, every city is a dot. From zoom level 9 the cities on screen are drawn as outlines.
   "City size" sets how large a city must be to appear; on Auto the bar drops as the visitor zooms in.
   The base map is Google Maps; this script draws the dots and outlines on a canvas laid over it. */
(function () {
  'use strict';

  var DATA_URL = 'assets/data/us_metro_city_data.js';
  var POINTS_URL = 'assets/data/us_city_points.js';
  var TILE_URL = 'assets/data/city-shapes/t_{id}.js';
  var SHAPE_ZOOM = 9;          // outlines from this zoom level, dots below it
  var MAX_TILES = 40;          // outline tiles kept in memory
  var MARGIN = 0.3;            // the canvas extends this far beyond the map on every side, so short drags need no redraw
  var FILL_OPACITY = 0.68;

  // "City size". The data has no population figures, so like the U.S. city ranking this goes by Zillow's size rank,
  // with the same approximate table as assets/js/us_city_rankings_flexible.js: [population level, largest size rank that still counts].
  var POP_LEVELS = [[10000, 3179], [20000, 1894], [30000, 1329], [50000, 801], [75000, 499], [100000, 333], [150000, 179],
    [200000, 124], [300000, 69], [500000, 38], [1000000, 9]];
  // Auto: the further out the map is, the larger a city must be to show. [highest zoom level the step covers, population level].
  // Closer in than the last step, every city shows.
  var AUTO_STEPS = [[4, 100000], [5, 50000], [6, 20000], [8, 10000]];
  var NARROW = 600;            // a map narrower than this (a phone) shows the same area one zoom level further out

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

  var STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware',
    DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
    KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi',
    MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
    NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
    SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
    WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
  var US_CENTER = { lat: 38, lng: -96.35 };   // middle of the lower 48 states as the map draws them

  // California city pages on this site (file names without .html). Add a name here when a new city page goes live.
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
    { featureType: 'administrative.neighborhood', stylers: [{ visibility: 'off' }] },
    // water in pale gray: the default blue would read as one more rising city
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dde2e6' }] },
    { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#7f8a93' }] }
  ];

  var S = {
    pi: DEFAULT_PERIOD, sel: null, hover: null, shown: 15,
    pop: 'auto', level: AUTO_STEPS[0][1], lim: Infinity, pools: {},
    rows: [], byKey: {}, located: [], nat: {}, stateBox: {}, tileSet: {}, tiles: {}, tileQueue: [], tileBusy: 0,
    view: [], viewIsAll: true, viewSig: '', med: null, cur: null, ordView: [], rankView: {},
    map: null, layer: null, R: null, mapReady: false, dataReady: false, mapFailed: false, legendInMap: false, pending: null, dirty: true
  };

  /* ---------- small helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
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
  // Web Mercator "world" coordinates (0..256), the same space Google Maps uses.
  function worldX(lng) { return (lng + 180) / 360 * 256; }
  function worldY(lat) { var s = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256; }
  function place(r) { return r.city + ', ' + r.st; }

  /* ---------- which cities are shown ---------- */
  function narrow() { var box = $('ffr-map'); return !!box && box.offsetWidth > 0 && box.offsetWidth < NARROW; }
  function levelAt(zoom) {
    // the population level in force: the visitor's own choice, or the Auto step for this zoom (0 means every city)
    if (S.pop !== 'auto') return S.pop;
    if (zoom == null) return AUTO_STEPS[0][1];
    var z = zoom + (narrow() ? 1 : 0);
    for (var i = 0; i < AUTO_STEPS.length; i++) if (z <= AUTO_STEPS[i][0]) return AUTO_STEPS[i][1];
    return 0;
  }
  function limitOf(level) {
    for (var i = 0; level && i < POP_LEVELS.length; i++) if (POP_LEVELS[i][0] === level) return POP_LEVELS[i][1];
    return Infinity;
  }
  function levelText(level) { return num(level) + '+'; }
  function pool(level) {
    if (!level) return S.rows;
    if (!S.pools[level]) { var lim = limitOf(level); S.pools[level] = S.rows.filter(function (r) { return r.size <= lim; }); }
    return S.pools[level];
  }
  function mapZoom() { return S.mapReady && S.map && S.map.getZoom ? S.map.getZoom() : null; }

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
  function classOf(v) {
    var b = S.cur.cls.breaks, n = 0;
    for (var i = 0; i < b.length; i++) if (v >= b[i]) n++;
    return n;
  }
  function colorOf(v) { return v == null || !S.cur ? null : S.cur.cls.colors[classOf(v)]; }

  /* ---------- data ---------- */
  function loadScript(src, done) {
    var s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = function () { if (s.parentNode) s.parentNode.removeChild(s); done(null); };
    s.onerror = function () { if (s.parentNode) s.parentNode.removeChild(s); done(new Error('could not load ' + src)); };
    document.head.appendChild(s);
  }
  function buildRows() {
    var D = window.US_METRO_CITY_DATA || {}, PT = window.US_CITY_POINTS || { states: {} };
    var PP = PT.precision || 1e4, TS = PT.tile || 2, rows = [], pts = {};
    Object.keys(PT.states).forEach(function (st) {
      var list = PT.states[st], box = null;
      for (var i = 0; i < list.length; i++) {
        var p = list[i], lat = p[1] / PP, lng = p[2] / PP;
        pts[st + '|' + p[0]] = p;
        if (!box) box = [lng, lat, lng, lat];
        else { if (lng < box[0]) box[0] = lng; if (lng > box[2]) box[2] = lng; if (lat < box[1]) box[1] = lat; if (lat > box[3]) box[3] = lat; }
      }
      if (box) S.stateBox[st] = box;
    });
    Object.keys(D).forEach(function (metro) {
      (D[metro] || []).forEach(function (r) {
        if (!r || !r.city || !r.state) return;
        var key = r.state + '|' + r.city + '|' + r.county;
        var row = {
          key: key, st: r.state, city: r.city, county: String(r.county || ''), size: typeof r.sizeRank === 'number' ? r.sizeRank : 1e9,
          price: typeof r.typical_price === 'number' ? r.typical_price : 0,
          r: PERIODS.map(function (p) { var v = r['total_return_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
          c: PERIODS.map(function (p) { var v = r['cagr_' + p.k]; return typeof v === 'number' && isFinite(v) ? v : null; }),
          lat: null, lng: null, wx: 0, wy: 0, tile: '', shape: null, page: ''
        };
        var p = pts[key];
        if (p) {
          row.lat = p[1] / PP; row.lng = p[2] / PP; row.wx = worldX(row.lng); row.wy = worldY(row.lat);
          if (p[3]) { row.tile = Math.floor(row.lng / TS) * TS + '_' + Math.floor(row.lat / TS) * TS; S.tileSet[row.tile] = true; }
        }
        rows.push(row);
      });
    });
    rows.sort(function (a, b) { return a.size - b.size || (a.key < b.key ? -1 : 1); });
    rows.forEach(function (r) { S.byKey[r.key] = r; });
    CITY_PAGES.forEach(function (slug) {
      var name = slug.replace(/-/g, ' ');
      for (var i = 0; i < rows.length; i++) if (rows[i].st === 'CA' && rows[i].city === name) { rows[i].page = slug + '.html'; break; }
    });
    S.rows = rows;
    // drawn smallest first so that the larger cities end up on top
    S.located = rows.filter(function (r) { return r.lat != null; }).reverse();
  }
  function national(pi, level) {
    // country-wide order, ranks and color classes for one period, among the cities of one population level (0 = all)
    var k = pi + ':' + (level || 0);
    if (!S.nat[k]) {
      var withVal = pool(level).filter(function (r) { return r.r[pi] != null; });
      var vals = withVal.map(function (r) { return r.r[pi]; });
      var neg = vals.filter(function (v) { return v < 0; }).length;
      // red for falling values is decided once per period, from all cities, so the colors do not flip while zooming
      var div = level ? national(pi, 0).div : vals.length > 0 && neg / vals.length >= 0.05;
      var ord = withVal.slice().sort(function (a, b) { return b.r[pi] - a.r[pi] || a.size - b.size; });
      var rank = {};
      ord.forEach(function (r, i) { rank[r.key] = i + 1; });
      S.nat[k] = { n: vals.length, div: div, ord: ord, rank: rank,
        cls: vals.length ? classify(vals, div) : { breaks: [0, 0, 0, 0, 0], colors: SEQ, ticks: ['', '', '', '', ''] } };
    }
    return S.nat[k];
  }

  /* ---------- what is in view, and the color scale that goes with it ---------- */
  function computeView() {
    var pi = S.pi, level = levelAt(mapZoom()), lim = limitOf(level), nat = national(pi, level);
    var b = S.mapReady && S.map.getBounds ? S.map.getBounds() : null, withVal;
    S.level = level; S.lim = lim;
    if (!b) {
      var all = pool(level);
      if (!S.viewIsAll || S.view !== all) S.med = null;
      S.view = all; S.viewIsAll = true; S.ordView = nat.ord; S.rankView = nat.rank;
      S.cur = { cls: nat.cls, local: false, n: nat.n };
      return;
    }
    var ne = b.getNorthEast(), sw = b.getSouthWest();
    var n = ne.lat(), e = ne.lng(), s = sw.lat(), w = sw.lng(), sig = [n, e, s, w, lim].join(',');
    if (e < w) e += 360;
    if (sig !== S.viewSig || S.viewIsAll) {
      S.view = S.located.filter(function (r) { if (r.size > lim) return false; var x = r.lng < w ? r.lng + 360 : r.lng; return x >= w && x <= e && r.lat >= s && r.lat <= n; });
      S.viewSig = sig; S.med = null;
    }
    S.viewIsAll = false;
    withVal = S.view.filter(function (r) { return r.r[pi] != null; });
    S.ordView = withVal.slice().sort(function (a, c) { return c.r[pi] - a.r[pi] || a.size - c.size; });
    S.rankView = {};
    S.ordView.forEach(function (r, i) { S.rankView[r.key] = i + 1; });
    if (withVal.length >= 12) S.cur = { cls: classify(withVal.map(function (r) { return r.r[pi]; }), nat.div), local: true, n: withVal.length };
    else S.cur = { cls: nat.cls, local: false, n: nat.n };
  }

  /* ---------- outline tiles ---------- */
  function decodeTile(id) {
    var T = window.FFR_SHAPE_TILES && window.FFR_SHAPE_TILES[id], list = [];
    if (!T) return list;
    var P = T.precision || 1e5;
    T.features.forEach(function (f) {
      var row = S.byKey[f[0] + '|' + f[1]];
      if (!row) return;
      var polys = f[3].map(function (poly) {
        return poly.map(function (ring) {
          var out = new Float64Array(ring.length), x = 0, y = 0;
          for (var i = 0; i < ring.length; i += 2) { x += ring[i]; y += ring[i + 1]; out[i] = worldX(x / P); out[i + 1] = worldY(y / P); }
          return out;
        });
      });
      // world-space box: [west, north, east, south] because world y grows southwards
      row.shape = { box: [worldX(f[2][0] / P), worldY(f[2][3] / P), worldX(f[2][2] / P), worldY(f[2][1] / P)], ll: [f[2][0] / P, f[2][1] / P, f[2][2] / P, f[2][3] / P], polys: polys };
      list.push(row);
    });
    delete window.FFR_SHAPE_TILES[id];
    return list;
  }
  function pumpTiles() {
    while (S.tileBusy < 4 && S.tileQueue.length) {
      (function (id) {
        S.tileBusy++;
        loadScript(TILE_URL.replace('{id}', id), function (err) {
          S.tileBusy--;
          if (err) S.tiles[id] = { state: 'failed', rows: [] };
          else { S.tiles[id] = { state: 'ready', rows: decodeTile(id), used: Date.now() }; S.dirty = true; redraw(); }
          pumpTiles();
        });
      })(S.tileQueue.shift());
    }
  }
  function wantTiles() {
    if (!S.mapReady || S.map.getZoom() < SHAPE_ZOOM) return;
    var b = S.map.getBounds();
    if (!b) return;
    var ne = b.getNorthEast(), sw = b.getSouthWest(), pad = 0.6, now = Date.now(), ids = [], x, y;
    for (x = Math.floor((sw.lng() - pad) / 2) * 2; x <= ne.lng() + pad; x += 2) {
      for (y = Math.floor((sw.lat() - pad) / 2) * 2; y <= ne.lat() + pad; y += 2) {
        var id = x + '_' + y;
        if (!S.tileSet[id]) continue;
        if (!S.tiles[id]) { S.tiles[id] = { state: 'loading', rows: [] }; ids.push(id); }
        else S.tiles[id].used = now;
      }
    }
    if (ids.length) { S.tileQueue = ids.concat(S.tileQueue); pumpTiles(); }
    var ready = Object.keys(S.tiles).filter(function (k) { return S.tiles[k].state === 'ready'; });
    if (ready.length > MAX_TILES) {
      ready.sort(function (a, c) { return S.tiles[a].used - S.tiles[c].used; });
      ready.slice(0, ready.length - MAX_TILES).forEach(function (k) {
        S.tiles[k].rows.forEach(function (r) { r.shape = null; });
        delete S.tiles[k];
      });
    }
  }

  /* ---------- drawing ---------- */
  function dotRadius(z, level) {
    var r = z <= 3 ? 1.6 : z <= 4 ? 2 : z <= 5 ? 2.6 : z <= 6 ? 3.3 : z <= 7 ? 4.2 : z <= 8 ? 5 : 6;
    if (!level) return r;
    // with only the larger cities on the map there is room for bigger dots
    var roomy = level >= 300000 ? 5.5 : level >= 100000 ? 4.5 : level >= 50000 ? 4 : level >= 20000 ? 3.6 : 3.3;
    return Math.max(r, narrow() ? roomy * 0.8 : roomy);
  }
  function tracePolys(ctx, shape, ox, oy, sc) {
    for (var p = 0; p < shape.polys.length; p++) {
      var rings = shape.polys[p];
      for (var q = 0; q < rings.length; q++) {
        var a = rings[q], lx = (a[0] - ox) * sc, ly = (a[1] - oy) * sc;
        ctx.moveTo(lx, ly);
        for (var i = 2; i < a.length; i += 2) {
          var x = (a[i] - ox) * sc, y = (a[i + 1] - oy) * sc;
          if (Math.abs(x - lx) + Math.abs(y - ly) < 0.7 && i < a.length - 2) continue;   // skip detail finer than the screen can show
          ctx.lineTo(x, y); lx = x; ly = y;
        }
        ctx.closePath();
      }
    }
  }
  function frame() {
    // where the map is right now, in the overlay's pixel space and in world coordinates
    var proj = S.layer && S.layer.getProjection && S.layer.getProjection(), b = S.map.getBounds();
    if (!proj || !b) return null;
    var ne = b.getNorthEast(), sw = b.getSouthWest();
    var pNE = proj.fromLatLngToDivPixel(ne), pSW = proj.fromLatLngToDivPixel(sw);
    if (!pNE || !pSW) return null;
    var vw = pNE.x - pSW.x, vh = pSW.y - pNE.y;
    var wW = worldX(sw.lng()), wE = worldX(ne.lng());
    if (wE <= wW) wE += 256;
    if (!(vw > 1 && vh > 1)) return null;
    return { left: pSW.x, top: pNE.y, vw: vw, vh: vh, wW: wW, wN: worldY(ne.lat()), scale: vw / (wE - wW), zoom: S.map.getZoom(), nw: new google.maps.LatLng(ne.lat(), sw.lng()) };
  }
  function render() {
    var f = frame(), L = S.layer, t0 = window.performance && performance.now ? performance.now() : 0;
    if (!f || !L || !L.base) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var mx = Math.round(f.vw * MARGIN), my = Math.round(f.vh * MARGIN);
    var W = Math.round(f.vw + 2 * mx), H = Math.round(f.vh + 2 * my);
    var ox = f.wW - mx / f.scale, oy = f.wN - my / f.scale, sc = f.scale;
    [L.base, L.top].forEach(function (c) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      c.style.width = W + 'px'; c.style.height = H + 'px';
      c.style.left = (f.left - mx) + 'px'; c.style.top = (f.top - my) + 'px';
    });
    var level = levelAt(f.zoom), lim = limitOf(level), rad = dotRadius(f.zoom, level);
    S.R = { zoom: f.zoom, scale: sc, ox: ox, oy: oy, W: W, H: H, mx: mx, my: my, dpr: dpr, anchor: f.nw, rad: rad, lim: lim };
    S.dirty = false;
    var ctx = L.base.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!S.dataReady || !S.cur) return;
    var pi = S.pi, shapes = f.zoom >= SHAPE_ZOOM, x0 = ox, y0 = oy, x1 = ox + W / sc, y1 = oy + H / sc;
    var dots = [], i, r, v;
    for (i = 0; i < S.located.length; i++) {
      r = S.located[i];
      if (r.size > lim && r.key !== S.sel) continue;      // smaller than the level in force; a selected city always shows
      if (shapes && r.shape) {
        var bx = r.shape.box;
        if (bx[2] < x0 || bx[0] > x1 || bx[3] < y0 || bx[1] > y1) continue;
        v = r.r[pi];
        ctx.beginPath();
        tracePolys(ctx, r.shape, ox, oy, sc);
        if (v != null) { ctx.globalAlpha = FILL_OPACITY; ctx.fillStyle = S.cur.cls.colors[classOf(v)]; ctx.fill('evenodd'); ctx.globalAlpha = 0.95; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.8; }
        else { ctx.globalAlpha = 0.7; ctx.strokeStyle = '#7d7d7d'; ctx.lineWidth = 0.6; }
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        if (r.wx < x0 || r.wx > x1 || r.wy < y0 || r.wy > y1) continue;
        if (r.r[pi] == null) continue;
        dots.push(r);
      }
    }
    // dots: batched by color in a few size bands, so big cities still land on top without thousands of separate fills
    var bands = 12, per = Math.ceil(dots.length / bands) || 1, ring = rad >= 3.2;
    ctx.globalAlpha = 0.9;
    for (var bnd = 0; bnd < bands; bnd++) {
      var from = bnd * per, to = Math.min(dots.length, from + per), nc = S.cur.cls.colors.length, groups = [];
      for (var gi = 0; gi < nc; gi++) groups.push([]);
      if (from >= to) break;
      for (i = from; i < to; i++) groups[classOf(dots[i].r[pi])].push(dots[i]);
      for (var g = 0; g < nc; g++) {
        if (!groups[g].length) continue;
        ctx.beginPath();
        for (i = 0; i < groups[g].length; i++) {
          var px = (groups[g][i].wx - ox) * sc, py = (groups[g][i].wy - oy) * sc;
          ctx.moveTo(px + rad, py); ctx.arc(px, py, rad, 0, 6.2832);
        }
        ctx.fillStyle = S.cur.cls.colors[g]; ctx.fill();
        if (ring) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.7; ctx.stroke(); }
      }
    }
    ctx.globalAlpha = 1;
    renderTop();
    S.renderMs = t0 ? Math.round((performance.now() - t0) * 10) / 10 : 0;
    S.renders = (S.renders || 0) + 1;
  }
  function renderTop() {
    var L = S.layer, R = S.R;
    if (!L || !L.top || !R) return;
    var ctx = L.top.getContext('2d');
    ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    ctx.clearRect(0, 0, R.W, R.H);
    var shapes = R.zoom >= SHAPE_ZOOM, rad = R.rad;
    [[S.hover, 2], [S.sel, 3]].forEach(function (it) {
      var r = it[0] && S.byKey[it[0]];
      if (!r || r.lat == null || (it[1] === 2 && it[0] === S.sel)) return;
      ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = it[1]; ctx.lineJoin = 'round';
      ctx.beginPath();
      if (shapes && r.shape) tracePolys(ctx, r.shape, R.ox, R.oy, R.scale);
      else { var px = (r.wx - R.ox) * R.scale, py = (r.wy - R.oy) * R.scale; ctx.arc(px, py, rad + 2.5, 0, 6.2832); }
      ctx.stroke();
    });
  }
  function redraw() {
    // called by Google whenever the map moves or zooms, and by us when colors or data change
    if (!S.mapReady || !S.layer || !S.layer.base) return;
    var R = S.R, f = frame();
    if (!f) return;
    if (!R || S.dirty || f.zoom !== R.zoom || Math.abs(f.scale - R.scale) > R.scale * 1e-6) { render(); return; }
    var a = S.layer.getProjection().fromLatLngToDivPixel(R.anchor), left = a.x - R.mx, top = a.y - R.my;
    // still inside the buffered canvas? then only keep it pinned to the map; otherwise paint a fresh one around the new position
    if (f.left < left - 1 || f.top < top - 1 || f.left + f.vw > left + R.W + 1 || f.top + f.vh > top + R.H + 1) { render(); return; }
    [S.layer.base, S.layer.top].forEach(function (c) { c.style.left = left + 'px'; c.style.top = top + 'px'; });
  }
  function inShape(shape, wx, wy) {
    var inside = false;
    for (var p = 0; p < shape.polys.length; p++) {
      var rings = shape.polys[p];
      for (var q = 0; q < rings.length; q++) {
        var a = rings[q], n = a.length;
        for (var i = 0, j = n - 2; i < n; j = i, i += 2) {
          var yi = a[i + 1], yj = a[j + 1];
          if ((yi > wy) !== (yj > wy) && wx < (a[j] - a[i]) * (wy - yi) / (yj - yi) + a[i]) inside = !inside;
        }
      }
    }
    return inside;
  }
  function hitTest(latLng) {
    if (!S.dataReady || !latLng) return null;
    var z = S.map.getZoom(), cur = S.R && S.R.zoom === z ? S.R : null, sc = cur ? cur.scale : Math.pow(2, z);
    var lim = cur ? cur.lim : limitOf(levelAt(z)), rad = cur ? cur.rad : dotRadius(z, levelAt(z));
    var wx = worldX(latLng.lng()), wy = worldY(latLng.lat()), pi = S.pi, shapes = z >= SHAPE_ZOOM;
    var reach = (rad + 3) / sc, on = (rad + 0.5) / sc, best = null, bd = reach * reach, top = null, i, r;
    var list = S.view, picked = S.sel ? S.byKey[S.sel] : null;
    if (picked && picked.lat != null && picked.size > lim) list = list.concat([picked]);     // drawn although below the level
    on = on * on;
    for (i = list.length - 1; i >= 0; i--) {
      r = list[i];
      if (r.size > lim && r !== picked) continue;
      if (shapes && r.shape) continue;
      if (r.r[pi] == null) continue;
      var dx = r.wx - wx, dy = r.wy - wy, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = r; }
      if (d <= on && (!top || r.size < top.size)) top = r;      // directly under the pointer: the largest city wins
    }
    if (top) return top;
    if (best || !shapes) return best;
    for (i = S.located.length - 1; i >= 0; i--) {
      r = S.located[i];
      if (!r.shape || (r.size > lim && r !== picked)) continue;
      var bx = r.shape.box;
      if (wx < bx[0] || wx > bx[2] || wy < bx[1] || wy > bx[3]) continue;
      if (inShape(r.shape, wx, wy)) return r;
    }
    return null;
  }

  /* ---------- map ---------- */
  function createMap() {
    if (S.map || !window.google || !google.maps || !google.maps.Map || !google.maps.OverlayView) return;
    var g = google.maps, box = $('ffr-map');
    try {
      S.map = new g.Map(box, {
        center: US_CENTER, zoom: countryZoom(), minZoom: 3, maxZoom: 15,
        mapTypeControl: false, streetViewControl: false, fullscreenControl: false, clickableIcons: false,
        zoomControl: true, cameraControl: false,
        // the box is centered on the lower 48: when the map is zoomed out further than the box, Google settles on the middle of it
        restriction: { latLngBounds: { north: 74, south: -28, west: -179, east: -13.7 }, strictBounds: false },
        styles: MAP_STYLE
      });
      var Layer = function () {};
      Layer.prototype = new g.OverlayView();
      Layer.prototype.onAdd = function () {
        var pane = this.getPanes().overlayLayer, self = this;
        ['base', 'top'].forEach(function (k) {
          var c = document.createElement('canvas');
          c.style.position = 'absolute'; c.style.pointerEvents = 'none';
          pane.appendChild(c); self[k] = c;
        });
        S.dirty = true;
      };
      Layer.prototype.draw = function () { redraw(); };
      Layer.prototype.onRemove = function () {
        var self = this;
        ['base', 'top'].forEach(function (k) { if (self[k] && self[k].parentNode) self[k].parentNode.removeChild(self[k]); self[k] = null; });
      };
      S.layer = new Layer();
      S.layer.setMap(S.map);
    } catch (err) {
      if (window.console && console.error) console.error('Appreciation map could not start:', err);
      S.map = null; S.layer = null; mapsFailed('error'); return;
    }
    S.mapReady = true; S.mapFailed = false;
    setMsg('');
    var legend = $('ffr-legend');
    if (legend && g.ControlPosition && S.map.controls && box.offsetWidth >= 760) {
      legend.classList.add('ffr-legend-in');
      S.map.controls[g.ControlPosition.LEFT_BOTTOM].push(legend);
      S.legendInMap = true;
    }
    S.map.addListener('idle', function () { refresh(true); });
    var waiting = false, last = null;
    S.map.addListener('mousemove', function (e) {
      last = e;
      if (waiting) return;
      waiting = true;
      (window.requestAnimationFrame || window.setTimeout)(function () {
        waiting = false;
        var r = hitTest(last.latLng), key = r ? r.key : null;
        if (key !== S.hover) { S.hover = key; renderTop(); if (S.map.setOptions) S.map.setOptions({ draggableCursor: key ? 'pointer' : null }); }
        if (r) showTip(r, last); else hideTip();
      });
    });
    S.map.addListener('mouseout', function () { if (S.hover) { S.hover = null; renderTop(); } hideTip(); });
    S.map.addListener('click', function (e) {
      var r = hitTest(e.latLng);
      if (!r) { hideTip(); return; }
      select(r.key === S.sel ? null : r.key, false);
      if (S.sel) showTip(r, e);
    });
    S.map.addListener('zoom_changed', hideTip);
    if (S.dataReady) startView();
    refresh(false);
  }
  function mapsReady() {
    var g = window.google && google.maps;
    if (!g) return;
    if (g.importLibrary) Promise.all([g.importLibrary('maps'), g.importLibrary('core')]).then(createMap, createMap);
    else createMap();
  }
  function mapsFailed(why) {
    if (S.mapReady && why !== 'auth') return;
    S.mapFailed = true;
    setMsg(why === 'auth'
      ? 'Google Maps did not accept the map key for this web address, so the map cannot be shown here. The rankings below still work.'
      : 'The map could not be loaded. The rankings below cover the whole country.');
    if (why === 'auth') S.mapReady = false;
    refresh(false);
    if (S.pending && S.dataReady) startView();
  }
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
    var d = e && e.domEvent, pi = S.pi, v = r.r[pi], tk = r.key + '|' + pi + '|' + S.level;
    if (tip.getAttribute('data-k') !== tk) {
      clear(tip);
      tip.appendChild(el('div', 'ffr-tip-name', place(r)));
      tip.appendChild(el('div', 'ffr-tip-val', v == null ? 'No data' : pct(v)));
      tip.appendChild(el('div', 'ffr-tip-sub', v == null ? 'for ' + PERIODS[pi].l : 'over ' + PERIODS[pi].l + (pi === 0 || r.c[pi] == null ? '' : ', ' + pct(r.c[pi]) + ' a year')));
      if (v != null) tip.appendChild(el('div', 'ffr-tip-sub', rankText(r, pi) + (r.price ? ' · ' + shortUsd(r.price) : '')));
      tip.setAttribute('data-k', tk);
    }
    tip.hidden = false;
    var b = wrap.getBoundingClientRect(), x = b.width / 2, y = 60;
    if (d && typeof d.clientX === 'number') { x = d.clientX - b.left; y = d.clientY - b.top; }
    else if (d && d.changedTouches && d.changedTouches[0]) { x = d.changedTouches[0].clientX - b.left; y = d.changedTouches[0].clientY - b.top; }
    var tw = tip.offsetWidth || 204, th = tip.offsetHeight || 96;
    var left = x + 14, top = y + 16;
    if (left + tw > b.width - 6) left = x - tw - 14;
    if (top + th > b.height - 6) top = y - th - 12;
    tip.style.left = Math.max(6, left) + 'px';
    tip.style.top = Math.max(6, top) + 'px';
  }
  function hideTip() { var tip = $('ffr-tip'); if (tip) tip.hidden = true; }
  function rankText(r, pi) {
    // ranked among the cities of the level on the map; a city below that level is ranked among all cities
    var nat = national(pi, S.level);
    if (S.level && nat.rank[r.key]) return 'Rank ' + num(nat.rank[r.key]) + ' of ' + num(nat.n) + ' U.S. cities of ' + levelText(S.level);
    nat = national(pi, 0);
    return 'Rank ' + num(nat.rank[r.key]) + ' of ' + num(nat.n) + ' in the U.S.';
  }

  /* ---------- actions ---------- */
  function setPeriod(pi) { if (pi === S.pi) return; S.pi = pi; hideTip(); refresh(false); }
  function goTo(r) {
    if (!S.mapReady || !r || r.lat == null) return;
    var b = r.shape ? r.shape.ll : null;
    if (b) {
      var px = Math.max(0.08, (b[2] - b[0]) * 0.9), py = Math.max(0.06, (b[3] - b[1]) * 0.9);
      S.map.fitBounds({ west: b[0] - px, south: b[1] - py, east: b[2] + px, north: b[3] + py });
    } else {
      S.map.setCenter({ lat: r.lat, lng: r.lng });
      S.map.setZoom(Math.max(S.map.getZoom(), 10));
    }
  }
  function select(key, move) {
    var before = S.sel ? S.byKey[S.sel] : null;
    S.sel = key && S.byKey[key] ? key : null;
    var now = S.sel ? S.byKey[S.sel] : null, lim = S.R ? S.R.lim : S.lim;
    if (S.sel && move) goTo(now);
    if ((before && before.size > lim) || (now && now.size > lim)) { S.dirty = true; redraw(); }
    renderTop();
    renderCard(); renderLists(); renderTable();
  }
  function matches(text, limit) {
    var q = String(text || '').trim().toLowerCase(), out = [], i, r;
    if (!q) return out;
    var name = q.split(',')[0].trim(), st = (q.split(',')[1] || '').trim().toUpperCase();
    for (var pass = 0; pass < 3 && out.length < limit; pass++) {
      for (i = 0; i < S.rows.length && out.length < limit; i++) {
        r = S.rows[i];
        if (st && r.st.indexOf(st) !== 0) continue;
        var c = r.city.toLowerCase(), at = c.indexOf(name);
        if (pass === 0 ? c === name : pass === 1 ? (at === 0 && c !== name) : at > 0) out.push(r);
      }
    }
    return out;
  }
  function pick(r) {
    var note = $('ffr-search-note'), input = $('ffr-search');
    if (input) input.value = place(r);
    hideSuggest();
    if (note) note.textContent = r.lat == null ? place(r) + ' is in the data but we have no location for it, so it is shown in the panel only.' : '';
    select(r.key, true);
  }
  function findAndGo(text) {
    var hit = matches(text, 1)[0], note = $('ffr-search-note');
    if (!hit) { if (note) note.textContent = 'No city by that name in the data.'; return false; }
    pick(hit);
    return true;
  }
  function goState(st) {
    var b = S.stateBox[st];
    if (!S.mapReady) return;
    if (st === 'US') { showCountry(); return; }
    if (!b) return;
    var px = Math.max(0.3, (b[2] - b[0]) * 0.06), py = Math.max(0.3, (b[3] - b[1]) * 0.06);
    S.map.fitBounds({ west: b[0] - px, south: b[1] - py, east: b[2] + px, north: b[3] + py });
  }
  function startView() {
    // opening position: a ?city= or ?state= link if there is one, otherwise the lower 48 states
    var want = S.pending; S.pending = null;
    if (want && want.city && findAndGo(want.city)) return;
    if (!S.mapReady) return;
    if (want && want.state && S.stateBox[want.state]) { goState(want.state); return; }
    showCountry();
  }
  function countryZoom() {
    // the lower 48 need about 600px of width at zoom level 4; narrower maps (phones) step out one level
    var box = $('ffr-map'), w = box && box.offsetWidth ? box.offsetWidth : window.innerWidth;
    return w >= NARROW ? 4 : 3;
  }
  function showCountry() { S.map.setZoom(countryZoom()); S.map.setCenter(US_CENTER); }

  /* ---------- rendering of the page parts ---------- */
  function refresh(fromIdle) {
    if (!S.dataReady) return;
    var t0 = window.performance && performance.now ? performance.now() : 0;
    computeView();
    if (S.mapReady) { wantTiles(); S.dirty = true; redraw(); }
    renderButtons(); renderPop(); renderLegend(); renderCard(); renderLists(); renderTable();
    S.refreshMs = t0 ? Math.round(performance.now() - t0) : 0;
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
    if (note) note.textContent = S.pop !== 'auto' ? '' : S.level ? 'Showing cities of ' + levelText(S.level) : 'Showing every city';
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
    box.appendChild(el('div', 'ffr-lg-note', S.cur.local ? 'Colors compare the ' + num(S.cur.n) + ' cities in view.'
      : S.level ? 'Colors compare all ' + num(S.cur.n) + ' U.S. cities of ' + levelText(S.level) + '.' : 'Colors compare all ' + num(S.cur.n) + ' cities in the data.'));
  }
  function renderCard() {
    var box = $('ffr-card');
    if (!box) return;
    clear(box);
    var pi = S.pi, p = PERIODS[pi], ofLevel = S.level ? ' of ' + levelText(S.level) + ' people' : '';
    var r = S.sel ? S.byKey[S.sel] : null;
    if (!r) {
      if (!S.ordView.length) {
        box.appendChild(el('div', 'ffr-kicker', 'Nothing in view'));
        box.appendChild(el('p', 'ffr-card-empty', !S.level ? 'No cities with ' + p.a + ' data in this part of the map. Zoom out, or jump to a state above.'
          : 'No cities' + ofLevel + ' with ' + p.a + ' data in this part of the map. ' + (S.pop === 'auto' ? 'Zoom in and smaller cities appear.' : 'Choose a lower level under City size, or move the map.')));
        return;
      }
      var med = S.med || (S.med = PERIODS.map(function (q, j) {
        var vals = [];
        for (var i = 0; i < S.view.length; i++) if (S.view[i].r[j] != null) vals.push(S.view[i].r[j]);
        vals.sort(function (a, b) { return a - b; });
        return vals.length ? quant(vals, 0.5) : null;
      }));
      var count = S.ordView.length;
      box.appendChild(el('div', 'ffr-kicker', S.viewIsAll ? 'Across the U.S.' : 'In this view'));
      box.appendChild(el('h2', 'ffr-card-name', num(count) + (count === 1 ? ' city' : ' cities')));
      box.appendChild(el('div', 'ffr-card-county', (ofLevel ? ofLevel.slice(1) + ', ' : '') + 'with ' + p.a + ' data' + (S.viewIsAll ? '' : ' in the part of the map you are looking at')));
      var bigm = el('div', 'ffr-card-big');
      bigm.appendChild(el('div', 'ffr-card-val', pct(med[pi])));
      bigm.appendChild(el('div', 'ffr-card-sub', count === 1 ? 'over ' + p.l : 'median change over ' + p.l));
      box.appendChild(bigm);
      var gridm = el('div', 'ffr-card-grid');
      PERIODS.forEach(function (q, j) {
        var t = el('button', 'ffr-tile' + (j === pi ? ' is-on' : ''));
        t.type = 'button';
        t.setAttribute('aria-label', q.l + ': median ' + pct(med[j]) + '. Show this period on the map.');
        t.appendChild(el('span', 'ffr-tile-l', q.s));
        t.appendChild(el('span', 'ffr-tile-v', pct(med[j])));
        t.addEventListener('click', function () { setPeriod(j); });
        gridm.appendChild(t);
      });
      box.appendChild(gridm);
      box.appendChild(el('p', 'ffr-card-cash', 'Half of these cities gained more than the median and half gained less. Select a city on the map, in the lists or in the table for its own numbers.'));
      return;
    }
    var v = r.r[pi];
    box.appendChild(el('div', 'ffr-kicker', 'Selected city'));
    box.appendChild(el('h2', 'ffr-card-name', place(r)));
    box.appendChild(el('div', 'ffr-card-county', r.county + (r.price ? ' · typical home value ' + usd(r.price) : '')));
    var big = el('div', 'ffr-card-big');
    big.appendChild(el('div', 'ffr-card-val', v == null ? 'No data' : pct(v)));
    big.appendChild(el('div', 'ffr-card-sub', v == null ? 'for ' + p.l : 'over ' + p.l + (pi === 0 || r.c[pi] == null ? '' : ', ' + pct(r.c[pi]) + ' a year')));
    box.appendChild(big);
    var rankLine = v == null ? 'Zillow has no ' + p.a + ' history for this city.' : rankText(r, pi);
    if (v != null && !S.viewIsAll && S.rankView[r.key]) rankLine += ' · ' + num(S.rankView[r.key]) + ' of ' + num(S.ordView.length) + ' in view';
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
    if (r.st === 'CA') {
      // cashback applies where we work: California
      var cash = r.price ? cashback(r.price) : 0, line = el('p', 'ffr-card-cash');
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
  }
  function listInto(box, title, items, maxAbs) {
    var wrap = el('div');
    wrap.appendChild(el('h3', 'ffr-list-title', title));
    var ul = el('div', 'ffr-list');
    items.forEach(function (r) {
      var v = r.r[S.pi];
      var b = el('button', 'ffr-list-row' + (r.key === S.sel ? ' is-on' : ''));
      b.type = 'button';
      b.appendChild(el('span', 'ffr-list-rank', num(S.rankView[r.key])));
      var mid = el('span', 'ffr-list-mid');
      mid.appendChild(el('span', 'ffr-list-name', place(r)));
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
    var n = Math.min(5, Math.floor(ord.length / 2));
    var maxAbs = Math.max(Math.abs(ord[0].r[S.pi]), Math.abs(ord[ord.length - 1].r[S.pi]));
    listInto(box, 'Fastest, ' + p.l, ord.slice(0, n), maxAbs);
    listInto(box, 'Slowest, ' + p.l, ord.slice(-n).reverse(), maxAbs);      // slowest first
  }
  function renderTable() {
    var head = $('ffr-table-head'), body = $('ffr-table-body'), sub = $('ffr-table-sub'), more = $('ffr-table-more'), less = $('ffr-table-less'), title = $('ffr-table-title');
    if (!head || !body) return;
    var pi = S.pi, p = PERIODS[pi], ord = S.ordView;
    var ofLevel = S.level ? ' of ' + levelText(S.level) + ' people' : '';
    if (title) title.textContent = S.viewIsAll ? (S.level ? 'U.S. cities of ' + levelText(S.level) + ', ranked' : 'All U.S. cities, ranked') : 'Cities in this view, ranked';
    if (sub) {
      sub.textContent = num(ord.length) + (ord.length === 1 ? ' city' : S.level ? ' cities' : ' cities and towns') + ofLevel + (S.viewIsAll ? ' across the country' : ' in the part of the map you are looking at') +
        ', ranked by ' + p.a + ' change in typical home value. Choose a period heading to re-rank' + (S.mapReady ? ', or a city to mark it on the map.' : '.') +
        (S.viewIsAll ? '' : ' Move the map and this list follows.');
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
    var shown = ord.slice(0, S.shown);
    var frag = document.createDocumentFragment();
    shown.forEach(function (r) {
      var tr = el('tr', r.key === S.sel ? 'is-on' : '');
      tr.appendChild(el('td', 'ffr-num ffr-rank', num(S.rankView[r.key])));
      var th = el('th'); th.scope = 'row';
      var b = el('button', 'ffr-row-btn'); b.type = 'button';
      var dot = el('span', 'ffr-dot'); dot.style.background = colorOf(r.r[pi]) || '#ffffff';
      b.appendChild(dot);
      var nm = el('span');
      nm.appendChild(document.createTextNode(place(r)));
      nm.appendChild(el('span', 'ffr-row-cur', pct(r.r[pi]) + ' over ' + p.l));
      b.appendChild(nm);
      b.addEventListener('click', function () { select(r.key === S.sel ? null : r.key, false); });
      th.appendChild(b); tr.appendChild(th);
      tr.appendChild(el('td', 'ffr-county', r.county.replace(/ County$/, '')));
      PERIODS.forEach(function (q, j) { tr.appendChild(el('td', 'ffr-num ffr-col-' + j, pct(r.r[j]))); });
      tr.appendChild(el('td', 'ffr-num', r.price ? usd(r.price) : '–'));
      frag.appendChild(tr);
    });
    body.appendChild(frag);
    if (more) {
      var left = ord.length - shown.length;
      more.hidden = left <= 0;
      more.textContent = 'Show ' + Math.min(50, left) + ' more';
    }
    if (less) less.hidden = S.shown <= 15;
  }

  /* ---------- search box ---------- */
  var sugIndex = -1, sugRows = [];
  function hideSuggest() { var box = $('ffr-suggest'); if (box) { box.hidden = true; clear(box); } sugIndex = -1; sugRows = []; var i = $('ffr-search'); if (i) i.setAttribute('aria-expanded', 'false'); }
  function showSuggest(text) {
    var box = $('ffr-suggest'), input = $('ffr-search');
    if (!box) return;
    sugRows = matches(text, 8); sugIndex = -1;
    clear(box);
    if (!sugRows.length) { box.hidden = true; if (input) input.setAttribute('aria-expanded', 'false'); return; }
    sugRows.forEach(function (r, i) {
      var b = el('button', 'ffr-sug', place(r));
      b.type = 'button'; b.setAttribute('role', 'option'); b.id = 'ffr-sug-' + i;
      b.appendChild(el('span', 'ffr-sug-co', r.county));
      b.addEventListener('mousedown', function (e) { e.preventDefault(); pick(r); });
      box.appendChild(b);
    });
    box.hidden = false;
    if (input) input.setAttribute('aria-expanded', 'true');
  }
  function moveSuggest(step) {
    var box = $('ffr-suggest');
    if (!box || box.hidden || !sugRows.length) return;
    sugIndex = (sugIndex + step + sugRows.length) % sugRows.length;
    Array.prototype.forEach.call(box.children, function (b, i) { b.classList.toggle('is-on', i === sugIndex); });
    var input = $('ffr-search');
    if (input) input.setAttribute('aria-activedescendant', 'ffr-sug-' + sugIndex);
  }

  /* ---------- start ---------- */
  function wireControls() {
    var form = $('ffr-search-form'), input = $('ffr-search'), region = $('ffr-region'), more = $('ffr-table-more'), less = $('ffr-table-less'), pop = $('ffr-pop');
    if (pop) {
      clear(pop);
      [['auto', 'Auto'], ['0', 'All cities']].concat(POP_LEVELS.map(function (l) { return [String(l[0]), levelText(l[0]) + ' people']; })).forEach(function (o) {
        var opt = el('option', null, o[1]); opt.value = o[0]; pop.appendChild(opt);
      });
      pop.value = String(S.pop);
      pop.addEventListener('change', function () { S.pop = pop.value === 'auto' ? 'auto' : Number(pop.value); S.shown = 15; hideTip(); refresh(false); });
    }
    if (region) {
      var o0 = el('option', null, 'Whole country'); o0.value = 'US'; region.appendChild(o0);
      Object.keys(STATES).sort(function (a, b) { return STATES[a] < STATES[b] ? -1 : 1; }).forEach(function (st) {
        if (!S.stateBox[st]) return;
        var o = el('option', null, STATES[st]); o.value = st; region.appendChild(o);
      });
      region.addEventListener('change', function () { if (region.value) goState(region.value); region.value = ''; });
    }
    if (form && input) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (sugIndex >= 0 && sugRows[sugIndex]) pick(sugRows[sugIndex]);
        else if (findAndGo(input.value)) input.blur();
      });
      input.addEventListener('input', function () { showSuggest(input.value); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggest(1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggest(-1); }
        else if (e.key === 'Escape') hideSuggest();
      });
      input.addEventListener('blur', function () { window.setTimeout(hideSuggest, 150); });
    }
    if (more) more.addEventListener('click', function () { S.shown += 50; renderTable(); });
    if (less) less.addEventListener('click', function () { S.shown = 15; renderTable(); });
  }
  function dataLoaded() {
    buildRows();
    S.dataReady = true;
    var app = $('ffr-map-app');
    if (app) app.classList.add('is-ready');
    wireControls();
    try {
      var q = new URLSearchParams(window.location.search), st = (q.get('state') || '').toUpperCase();
      if (q.get('city') || st) S.pending = { city: q.get('city'), state: st };
    } catch (err) { S.pending = null; }
    if (S.mapReady || S.mapFailed) startView();
    refresh(false);
  }
  function start() {
    var left = 2, failed = false;
    function done(err) {
      if (err) failed = true;
      if (--left) return;
      if (failed || !window.US_METRO_CITY_DATA || !window.US_CITY_POINTS) { setMsg('The city data could not be loaded. Please reload the page.'); return; }
      dataLoaded();
    }
    if (window.US_METRO_CITY_DATA) done(null); else loadScript(DATA_URL, done);
    if (window.US_CITY_POINTS) done(null); else loadScript(POINTS_URL, done);
    if (window.__ffrMapsAuthFailed) mapsFailed('auth');
    else if (window.__ffrMapsReady) mapsReady();
    window.setTimeout(function () { if (!S.mapReady && !S.mapFailed) mapsFailed('timeout'); }, 12000);
  }

  window.FFRAppreciationMap = { mapsReady: mapsReady, mapsFailed: mapsFailed, state: S };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
