/* Shared helpers and page parts for the appreciation pages (Flat Fee Realtor): number formats, color classes,
   period buttons, Fastest/Slowest bars, the legend and the ranked table.
   Used by the neighborhood ranking and the city pages so they look and behave like the appreciation maps. */
(function () {
  'use strict';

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
  // Falling values use red, rising values blue; both ramps go light to dark. Same colors as the maps.
  var DIV = ['#8d1a19', '#d6423c', '#f09a90', '#84b9f3', '#257de0', '#0f4a96'];
  var SEQ = ['#84b9f3', '#569fee', '#2b83e6', '#1f6ac6', '#1452a4', '#0e3d7e'];
  // The one red for a decline on the all-blue scale (used when too few places declined for the red-to-blue scale)
  var NEG = DIV[1];

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); }
  function num(n) { return Number(n).toLocaleString('en-US'); }
  function pct(v) {
    if (v == null) return '–';
    var a = Math.abs(v).toFixed(1);
    if (Number(a) === 0) return '0.0%';
    return (v < 0 ? '−' : '+') + a + '%';
  }
  function usd(v) { return '$' + Math.round(v).toLocaleString('en-US'); }
  // Same formula as the calculator on the home page: 2.5% commission less the flat fee.
  function cashback(price) {
    var fee = price <= 1e6 ? 6895 : Math.min(7895, 6895 + Math.ceil((price - 1e6) / 1e5) * 100);
    return Math.round(price * 0.025 - fee);
  }
  function quant(sorted, p) {
    var k = (sorted.length - 1) * p, f = Math.floor(k);
    return sorted[f] + (sorted[Math.min(f + 1, sorted.length - 1)] - sorted[f]) * (k - f);
  }
  function median(vals) {
    if (!vals.length) return null;
    return quant(vals.slice().sort(function (a, b) { return a - b; }), 0.5);
  }
  // true when at least 5% of the values are negative: falling values then get their own color ramp
  function diverges(vals) {
    var neg = 0;
    for (var i = 0; i < vals.length; i++) if (vals[i] < 0) neg++;
    return vals.length > 0 && neg / vals.length >= 0.05;
  }
  // six color classes for a list of values (same rule as the maps)
  function classify(vals, diverging) {
    var s = vals.slice().sort(function (a, b) { return a - b; });
    var breaks, colors, ticks, i;
    if (!s.length) return { breaks: [0, 0, 0, 0, 0], colors: SEQ, ticks: ['', '', '', '', ''] };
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
  function colorOf(cls, v) {
    if (v == null || !cls) return null;
    var n = 0;
    for (var i = 0; i < cls.breaks.length; i++) if (v >= cls.breaks[i]) n++;
    return cls.colors[n];
  }

  /* ---------- page parts ---------- */
  // One button per period. Returns a function that marks the active period.
  function periodButtons(box, onPick) {
    if (!box) return function () {};
    clear(box);
    PERIODS.forEach(function (p, i) {
      var b = el('button', 'ffr-pbtn', p.s);
      b.type = 'button';
      b.addEventListener('click', function () { onPick(i); });
      box.appendChild(b);
    });
    return function (pi) {
      Array.prototype.forEach.call(box.children, function (b, i) {
        b.classList.toggle('is-on', i === pi);
        b.setAttribute('aria-pressed', i === pi ? 'true' : 'false');
      });
    };
  }
  function legend(box, title, cls, note) {
    if (!box || !cls) return;
    clear(box);
    box.appendChild(el('div', 'ffr-lg-title', title));
    var sw = el('div', 'ffr-lg-sw');
    cls.colors.forEach(function (c) { var d = el('div'); d.style.background = c; sw.appendChild(d); });
    box.appendChild(sw);
    var tk = el('div', 'ffr-lg-tk');
    cls.ticks.forEach(function (t) { var d = el('div'); d.appendChild(el('span', null, t)); tk.appendChild(d); });
    tk.appendChild(el('div'));
    box.appendChild(tk);
    if (note) box.appendChild(el('div', 'ffr-lg-note', note));
  }
  // A titled list of rows with a bar each. o: { value(r), name(r), rank(r), color(v), isOn(r), onPick(r), maxAbs }
  function barList(box, title, items, o) {
    var wrap = el('div');
    wrap.appendChild(el('h3', 'ffr-list-title', title));
    var ul = el('div', 'ffr-list');
    items.forEach(function (r) {
      var v = o.value(r);
      var b = el('button', 'ffr-list-row' + (o.isOn && o.isOn(r) ? ' is-on' : ''));
      b.type = 'button';
      b.appendChild(el('span', 'ffr-list-rank', num(o.rank(r))));
      var mid = el('span', 'ffr-list-mid');
      mid.appendChild(el('span', 'ffr-list-name', o.name(r)));
      var bar = el('span', 'ffr-list-bar');
      bar.style.width = Math.max(2, Math.round(Math.abs(v) / (o.maxAbs || 1) * 100)) + '%';
      bar.style.background = o.color(v) || '#cccccc';
      mid.appendChild(bar);
      b.appendChild(mid);
      b.appendChild(el('span', 'ffr-list-val', pct(v)));
      if (o.onPick) b.addEventListener('click', function () { o.onPick(r); });
      ul.appendChild(b);
    });
    wrap.appendChild(ul);
    box.appendChild(wrap);
  }
  // Fastest and slowest five (fewer when the list is short). ord is sorted fastest first; each list leads with its extreme.
  function fastSlow(box, ord, periodLabel, o) {
    if (!box) return;
    clear(box);
    if (ord.length < 2) { box.hidden = true; return; }
    box.hidden = false;
    var n = Math.min(5, Math.floor(ord.length / 2));
    o.maxAbs = Math.max(Math.abs(o.value(ord[0])), Math.abs(o.value(ord[ord.length - 1])));
    barList(box, 'Fastest, ' + periodLabel, ord.slice(0, n), o);
    barList(box, 'Slowest, ' + periodLabel, ord.slice(-n).reverse(), o);      // slowest first
  }
  // The ranked table. o: { pi, nameTitle, second: {title, text(r)} | null, rank(r), name(r), values(r), price(r), color(v), isOn(r), onPick(r), onPeriod(j) }
  function rankTable(head, body, rows, o) {
    if (!head || !body) return;
    if (!head.firstChild) {
      var tr = el('tr');
      var cols = [['Rank', 'ffr-num'], [o.nameTitle, '']];
      if (o.second) cols.push([o.second.title, '']);
      cols.forEach(function (c) { var th = el('th', c[1], c[0]); th.scope = 'col'; tr.appendChild(th); });
      PERIODS.forEach(function (q, j) {
        var th = el('th', 'ffr-num ffr-col-' + j); th.scope = 'col';
        var b = el('button', 'ffr-th-btn', q.s); b.type = 'button';
        b.setAttribute('aria-label', 'Rank by ' + q.a + ' change');
        b.addEventListener('click', function () { o.onPeriod(j); });
        th.appendChild(b); tr.appendChild(th);
      });
      var tv = el('th', 'ffr-num', 'Typical value'); tv.scope = 'col'; tr.appendChild(tv);
      head.appendChild(tr);
    }
    if (head.parentNode) head.parentNode.className = 'ffr-table ffr-p' + o.pi;
    clear(body);
    var frag = document.createDocumentFragment();
    rows.forEach(function (r) {
      var vals = o.values(r), row = el('tr', o.isOn && o.isOn(r) ? 'is-on' : '');
      var rk = o.rank(r);      // rows without a figure for the period carry no rank
      row.appendChild(el('td', 'ffr-num ffr-rank', rk == null ? '–' : num(rk)));
      var th = el('th'); th.scope = 'row';
      var b = el('button', 'ffr-row-btn'); b.type = 'button';
      var dot = el('span', 'ffr-dot'); dot.style.background = o.color(vals[o.pi]) || '#ffffff';
      b.appendChild(dot);
      var nm = el('span');
      nm.appendChild(document.createTextNode(o.name(r)));
      nm.appendChild(el('span', 'ffr-row-cur', vals[o.pi] == null ? 'No ' + PERIODS[o.pi].a + ' data' : pct(vals[o.pi]) + ' over ' + PERIODS[o.pi].l));
      b.appendChild(nm);
      if (o.onPick) b.addEventListener('click', function () { o.onPick(r); });
      th.appendChild(b); row.appendChild(th);
      if (o.second) row.appendChild(el('td', 'ffr-county', o.second.text(r)));
      var rates = o.rates ? o.rates(r) : null;
      PERIODS.forEach(function (q, j) {
        var td = el('td', 'ffr-num ffr-col-' + j, pct(vals[j]));
        // the yearly rate sits under the total; for one year the two are the same number, so the line is left empty
        if (rates) td.appendChild(el('span', 'ffr-rate', j > 0 && vals[j] != null && rates[j] != null ? pct(rates[j]) + '/yr' : '\u00a0'));
        row.appendChild(td);
      });
      var p = o.price(r);
      row.appendChild(el('td', 'ffr-num', p ? usd(p) : '–'));
      frag.appendChild(row);
    });
    body.appendChild(frag);
  }
  // The six period tiles inside a card. vals[j] is the figure for period j.
  function periodTiles(box, vals, pi, label, onPick) {
    var grid = el('div', 'ffr-card-grid');
    PERIODS.forEach(function (q, j) {
      var t = el('button', 'ffr-tile' + (j === pi ? ' is-on' : ''));
      t.type = 'button';
      t.setAttribute('aria-label', q.l + ': ' + label + ' ' + pct(vals[j]) + '. Show this period.');
      t.appendChild(el('span', 'ffr-tile-l', q.s));
      t.appendChild(el('span', 'ffr-tile-v', pct(vals[j])));
      t.addEventListener('click', function () { onPick(j); });
      grid.appendChild(t);
    });
    box.appendChild(grid);
  }

  window.FFR = {
    PERIODS: PERIODS, DEFAULT_PERIOD: DEFAULT_PERIOD, el: el, clear: clear, num: num, pct: pct, usd: usd, cashback: cashback, quant: quant, median: median,
    diverges: diverges, classify: classify, colorOf: colorOf,
    periodButtons: periodButtons, legend: legend, barList: barList, fastSlow: fastSlow, rankTable: rankTable, periodTiles: periodTiles
  };
})();
