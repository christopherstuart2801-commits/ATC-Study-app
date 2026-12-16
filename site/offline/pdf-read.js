/* Inline publication window. Gesture math is pure so it can be tested
   without a PDF. The pages are drawn inside the existing Learn page window. */
(function (root) {
  'use strict';

  var MIN_SCALE = 1;
  var MAX_SCALE = 6;
  var TAP_ZOOM = 2.5;
  var GAP_RATIO = 0.018;
  var MAX_EDGE = 2048;
  var MAX_PIXELS = 2800000;

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function pinchScale(startScale, startDist, nowDist) {
    if (!(startDist > 0)) return startScale;
    return clamp(startScale * (nowDist / startDist), MIN_SCALE, MAX_SCALE);
  }

  function contentPoint(vx, vy, x, y, scale) {
    var s = scale || 1;
    return { x: (vx - x) / s, y: (vy - y) / s };
  }

  function placeAt(vx, vy, cx, cy, scale) {
    var s = scale || 1;
    return { x: vx - cx * s, y: vy - cy * s };
  }

  function limits(viewW, viewH, worldW, worldH) {
    return {
      minX: Math.min(0, viewW - worldW),
      maxX: 0,
      minY: Math.min(0, viewH - worldH),
      maxY: 0
    };
  }

  function rubber(value, min, max, dim) {
    var span = dim > 0 ? dim : 1;
    if (value < min) {
      var over = min - value;
      return min - (span * over) / (span + over);
    }
    if (value > max) {
      var past = value - max;
      return max + (span * past) / (span + past);
    }
    return value;
  }

  function pageAt(probe, heights, gap) {
    if (!heights || !heights.length) return 1;
    var acc = 0;
    var i;
    for (i = 0; i < heights.length; i++) {
      var next = acc + heights[i] + (i < heights.length - 1 ? gap : 0);
      if (probe < next) return i + 1;
      acc = next;
    }
    return heights.length;
  }

  function offsetForPage(page, heights, gap) {
    var acc = 0;
    var n = Math.min(heights.length, Math.max(1, page | 0) - 1);
    var i;
    for (i = 0; i < n; i++) acc += heights[i] + gap;
    return acc;
  }

  function canvasPixelScale(cssW, cssH, dpr) {
    var scale = dpr > 0 ? dpr : 1;
    var w = cssW * scale;
    var h = cssH * scale;
    var edge = Math.max(w, h);
    if (edge > MAX_EDGE) scale *= MAX_EDGE / edge;
    w = cssW * scale;
    h = cssH * scale;
    if (w * h > MAX_PIXELS) scale *= Math.sqrt(MAX_PIXELS / (w * h));
    return scale;
  }

  function worldFitH(viewW, aspects, gap) {
    var h = 0;
    var i;
    for (i = 0; i < aspects.length; i++) {
      if (i) h += gap;
      h += viewW * aspects[i];
    }
    return h;
  }

  function captureAnchor(x, y, viewW, viewH, scale, fitH) {
    var s = scale || 1;
    var cx = (viewW / 2 - x) / s;
    var cy = (viewH / 2 - y) / s;
    return {
      xFrac: viewW ? cx / viewW : 0,
      docFracY: fitH ? cy / fitH : 0
    };
  }

  function restoreAfterResize(anchor, viewW, viewH, scale, fitH) {
    var s = scale || 1;
    var cx = (anchor.xFrac || 0) * viewW;
    var cy = (anchor.docFracY || 0) * fitH;
    return { x: viewW / 2 - cx * s, y: viewH / 2 - cy * s };
  }

  function nextZoom(scale) {
    return Math.abs((scale || 1) - 1) < 0.08 ? TAP_ZOOM : 1;
  }

  function normWords(value) {
    return String(value || '').toUpperCase().replace(/[\u2010-\u2015]/g, '-').replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /* Heading line: the paragraph number at the start, plus title words.
     A footer or a mid-sentence cross-reference does not count. */
  function headingRel(items, sec, title, pageHeight) {
    if (!items || !items.length || !(pageHeight > 0)) return null;
    var secN = normWords(sec).replace(/ /g, '');
    if (!secN) return null;
    var titleWords = normWords(title).split(' ').filter(function (w) { return w.length > 2; });
    var groups = [];
    items.forEach(function (it) {
      var top = Number(it.top) || 0;
      var found = null;
      var i;
      for (i = 0; i < groups.length; i++) {
        if (Math.abs(groups[i].top - top) < 4) { found = groups[i]; break; }
      }
      if (!found) groups.push({ top: top, strs: [String(it.str || '')] });
      else found.strs.push(String(it.str || ''));
    });
    groups.sort(function (a, b) { return a.top - b.top; });
    function score(line) {
      var compact = line.replace(/ /g, '');
      if (compact.indexOf(secN) !== 0) return 0;
      if (!titleWords.length) return 1;
      var hits = 0;
      titleWords.forEach(function (w) { if (line.indexOf(w) >= 0) hits++; });
      return hits;
    }
    var best = null;
    var i;
    for (i = 0; i < groups.length; i++) {
      var line = normWords(groups[i].strs.join(' '));
      var hits = score(line);
      if (!hits && i + 1 < groups.length && normWords(groups[i].strs.join(' ')).replace(/ /g, '') === secN) {
        hits = score(normWords(groups[i].strs.join(' ') + ' ' + groups[i + 1].strs.join(' ')));
      }
      var need = titleWords.length >= 2 ? 2 : (titleWords.length ? 1 : 1);
      if (hits >= need && (!best || groups[i].top < best.top)) best = groups[i];
    }
    if (!best) return null;
    return { rel: Math.max(0, Math.min(1, best.top / pageHeight)), top: best.top };
  }

  /* Screen translate that puts the heading margin px below the window top.
     A heading at the top of a page does not pull the previous page into view. */
  function landingY(page, rel, heights, gap, margin) {
    var top = offsetForPage(page, heights, gap);
    var h = heights[page - 1] || 0;
    var into = Math.max(0, rel || 0) * h;
    var inset = Math.min(Math.max(0, margin || 0), into);
    return -(top + into - inset);
  }

  var api = {
    MIN_SCALE: MIN_SCALE,
    MAX_SCALE: MAX_SCALE,
    TAP_ZOOM: TAP_ZOOM,
    pinchScale: pinchScale,
    contentPoint: contentPoint,
    placeAt: placeAt,
    limits: limits,
    rubber: rubber,
    pageAt: pageAt,
    offsetForPage: offsetForPage,
    canvasPixelScale: canvasPixelScale,
    worldFitH: worldFitH,
    captureAnchor: captureAnchor,
    restoreAfterResize: restoreAfterResize,
    nextZoom: nextZoom,
    headingRel: headingRel,
    landingY: landingY,
    isOpen: function () { return !!live; },
    attach: attach,
    close: close,
    jump: jump,
    nudge: nudge,
    fitWidth: function () { if (live) nudgeTo(live, 1); },
    fitPage: function () {
      if (!live) return;
      var aspect = live.aspects[(live.page || 1) - 1] || 1.294;
      var pageH = live.viewW * aspect;
      nudgeTo(live, clamp(live.viewH / Math.max(1, pageH), MIN_SCALE, MAX_SCALE));
    },
    page: function () { return live ? live.page : 1; }
  };

  var live = null;

  function close() {
    if (!live) return;
    var page = live.page || 1;
    var done = live.opts && live.opts.onClose;
    teardown();
    if (done) done(page);
  }

  function teardown() {
    if (!live) return;
    live.gen++;
    if (live.raf) cancelAnimationFrame(live.raf);
    if (live.ro) live.ro.disconnect();
    if (live.zoomTimer) clearTimeout(live.zoomTimer);
    if (live.view) live.view.textContent = '';
    live = null;
  }

  function applyLanding(state) {
    if (!state.land || state.userMoved) return;
    var sig = state.heights().join(',');
    if (state.landSig && state.landSig !== sig && state.relanded) return;
    if (state.landSig && state.landSig !== sig) state.relanded = true;
    state.landSig = sig;
    var margin = state.land.found ? 12 : 0;
    var yFit = landingY(state.land.page, state.land.rel, state.heights(), state.gap(), margin / (state.scale || 1));
    state.y = yFit * state.scale;
    state.x = 0;
    state.clampHard();
  }

  function jump(page) {
    if (!live) return;
    live.userMoved = true;
    live.land = { page: page, rel: 0, found: false };
    var yFit = landingY(page, 0, live.heights(), live.gap(), 0);
    live.y = yFit * live.scale;
    live.x = 0;
    live.clampHard();
    live.show();
    live.renderNear();
  }

  function attach(container, opts) {
    if (!container || !opts || !opts.doc) return;
    if (live && live.view === container && live.doc === opts.doc) {
      live.opts = opts;
      var want = opts.page || 1;
      if (want !== live.page) jump(want);
      return;
    }
    if (live) teardown();
    var doc = opts.doc;
    var n = doc.numPages || 1;
    var view = container;
    view.textContent = '';
    var world = document.createElement('div');
    world.className = 'pdfread-world';
    view.appendChild(world);
    var slots = [];
    var aspects = [];
    var i;
    for (i = 0; i < n; i++) {
      aspects.push(1.294);
      var slot = document.createElement('div');
      slot.className = 'pdfread-page';
      slot.dataset.p = String(i + 1);
      world.appendChild(slot);
      slots.push({ el: slot, job: 0, drawn: 0, task: null });
    }
    var state = {
      opts: opts,
      doc: doc,
      n: n,
      view: view,
      world: world,
      slots: slots,
      aspects: aspects,
      scale: 1,
      settled: 1,
      x: 0,
      y: 0,
      viewW: 1,
      viewH: 1,
      page: opts.page || 1,
      gen: 0,
      raf: 0,
      pointers: new Map(),
      mode: '',
      pinch: null,
      moved: 0,
      lastTap: null,
      samples: [],
      focusTried: false,
      land: null,
      landSig: '',
      relanded: false,
      userMoved: false,
      asked: {},
      ready: false,
      hideTimer: 0,
      wheelTimer: 0,
      ro: null
    };
    live = state;
    var fitBtn = document.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'pdfread-fit';
    fitBtn.textContent = 'Fit';
    fitBtn.setAttribute('aria-label', 'Fit the page');
    fitBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    fitBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      nudgeTo(state, 1);
    });
    var zoomEl = document.createElement('div');
    zoomEl.className = 'pdfread-zoom';
    zoomEl.setAttribute('aria-hidden', 'true');
    view.appendChild(fitBtn);
    view.appendChild(zoomEl);
    state.zoomEl = zoomEl;
    state.gap = function () { return state.viewW * GAP_RATIO; };
    state.heights = function () {
      var out = [];
      var k;
      for (k = 0; k < state.n; k++) out.push(state.viewW * state.aspects[k]);
      return out;
    };
    state.fitH = function () { return worldFitH(state.viewW, state.aspects, state.gap()); };
    state.worldSize = function () {
      return { w: state.viewW * state.scale, h: state.fitH() * state.scale };
    };
    state.show = function () {
      var size = state.worldSize();
      var box = limits(state.viewW, state.viewH, size.w, size.h);
      var sx = rubber(state.x, box.minX, box.maxX, state.viewW);
      var sy = rubber(state.y, box.minY, box.maxY, state.viewH);
      var k = state.settled ? state.scale / state.settled : 1;
      state.world.style.transform = 'translate3d(' + sx + 'px,' + sy + 'px,0) scale(' + k + ')';
      var probe = (state.viewH * 0.28 - sy) / (state.scale || 1);
      var pg = pageAt(probe, state.heights(), state.gap());
      state.page = pg;
      noteZoom(state);
      if (state.opts.onPage) state.opts.onPage(pg);
    };
    state.layout = function () {
      var w = state.viewW * state.settled;
      var gapPx = state.gap() * state.settled;
      var k;
      for (k = 0; k < state.n; k++) {
        var h = state.viewW * state.aspects[k] * state.settled;
        var el = state.slots[k].el;
        el.style.width = w + 'px';
        el.style.height = h + 'px';
        el.style.marginBottom = (k < state.n - 1 ? gapPx : 0) + 'px';
      }
      state.world.style.width = w + 'px';
      state.world.style.height = (state.fitH() * state.settled) + 'px';
    };
    state.clampHard = function () {
      var size = state.worldSize();
      var box = limits(state.viewW, state.viewH, size.w, size.h);
      state.x = clamp(state.x, box.minX, box.maxX);
      state.y = clamp(state.y, box.minY, box.maxY);
    };
    state.measure = function () {
      state.viewW = Math.max(1, state.view.clientWidth || 1);
      state.viewH = Math.max(1, state.view.clientHeight || 1);
    };
    state.renderNear = function () { renderNear(state); };
    bindPointers(state);
    state.measure();
    state.layout();
    state.show();
    if (window.ResizeObserver) {
      state.ro = new ResizeObserver(function () { onResize(state); });
      state.ro.observe(state.view);
    }
    prepare(state).catch(function () { /* the window stays empty if the file cannot be read */ });
  }

  function noteZoom(state) {
    if (!state.zoomEl) return;
    var label = Math.round(state.scale * 100) + '%';
    if (state.zoomShown === label) return;
    state.zoomShown = label;
    state.zoomEl.textContent = label;
    state.zoomEl.classList.add('is-on');
    if (state.zoomTimer) clearTimeout(state.zoomTimer);
    state.zoomTimer = setTimeout(function () {
      if (live === state && state.zoomEl) state.zoomEl.classList.remove('is-on');
    }, 700);
  }

  function nudge(delta) {
    if (!live) return;
    nudgeTo(live, clamp((live.scale || 1) + delta, MIN_SCALE, MAX_SCALE));
  }

  function nudgeTo(state, target) {
    animateScale(state, target, state.viewW / 2, state.viewH / 2);
  }

  function onResize(state) {
    if (live !== state || !state.ready) return;
    var anchor = captureAnchor(state.x, state.y, state.viewW, state.viewH, state.scale, state.fitH());
    state.measure();
    state.layout();
    if (!state.userMoved && state.land) applyLanding(state);
    else {
      var pos = restoreAfterResize(anchor, state.viewW, state.viewH, state.scale, state.fitH());
      state.x = pos.x;
      state.y = pos.y;
      state.clampHard();
    }
    state.show();
    state.renderNear();
  }

  async function prepare(state) {
    var first = await state.doc.getPage(1);
    if (live !== state) return;
    var vp = first.getViewport({ scale: 1 });
    var aspect = vp.height / Math.max(1, vp.width);
    var i;
    for (i = 0; i < state.n; i++) state.aspects[i] = aspect;
    var target = clamp(state.opts.page || 1, 1, state.n);
    if (target !== 1) {
      try {
        var pg = await state.doc.getPage(target);
        if (live !== state) return;
        var tv = pg.getViewport({ scale: 1 });
        state.aspects[target - 1] = tv.height / Math.max(1, tv.width);
      } catch (err) { /* the first page's shape still places the rest */ }
    }
    state.measure();
    state.settled = 1;
    state.scale = 1;
    state.layout();
    state.land = { page: target, rel: 0, found: false };
    applyLanding(state);
    state.show();
    state.ready = true;
    state.renderNear();
  }

  function renderNear(state) {
    var gen = ++state.gen;
    var top = (0 - state.y) / state.scale;
    var bot = (state.viewH - state.y) / state.scale;
    var margin = state.viewH / state.scale;
    var acc = 0;
    var gap = state.gap();
    var i;
    for (i = 0; i < state.n; i++) {
      var h = state.heights()[i];
      var near = (acc + h) >= top - margin && acc <= bot + margin;
      if (near) drawPage(state, i, gen);
      else dropPage(state.slots[i]);
      acc += h + gap;
    }
  }

  function dropPage(slot) {
    slot.job++;
    if (slot.task && slot.task.cancel) {
      try { slot.task.cancel(); } catch (err) { /* the next page replaces it */ }
    }
    slot.task = null;
    slot.drawn = 0;
    slot.el.textContent = '';
  }

  async function drawPage(state, index, gen) {
    var slot = state.slots[index];
    var cssNeed = state.viewW * state.settled;
    var existing = slot.el.querySelector('canvas');
    if (slot.drawn === state.settled && existing && Math.abs(parseFloat(existing.style.width) - cssNeed) < 1) return;
    var job = ++slot.job;
    var page;
    try { page = await state.doc.getPage(index + 1); }
    catch (err) { return; }
    if (live !== state || job !== slot.job || gen !== state.gen) return;
    var base = page.getViewport({ scale: 1 });
    var aspect = base.height / Math.max(1, base.width);
    if (Math.abs(aspect - state.aspects[index]) > 0.02) {
      state.aspects[index] = aspect;
      state.layout();
      applyLanding(state);
      state.show();
    }
    var cssW = state.viewW * state.settled;
    var cssH = cssW * state.aspects[index];
    var px = canvasPixelScale(cssW, cssH, window.devicePixelRatio || 1);
    slot.el.textContent = '';
    var canvas = document.createElement('canvas');
    var textDiv = document.createElement('div');
    textDiv.className = 'pdftext';
    textDiv.style.width = cssW + 'px';
    textDiv.style.height = cssH + 'px';
    canvas.width = Math.max(1, Math.floor(cssW * px));
    canvas.height = Math.max(1, Math.floor(cssH * px));
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    slot.el.appendChild(canvas);
    slot.el.appendChild(textDiv);
    var cssVp = page.getViewport({ scale: cssW / base.width });
    try {
      slot.task = page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: cssVp,
        transform: [px, 0, 0, px, 0, 0]
      });
      await slot.task.promise;
    } catch (err) { return; }
    if (live !== state || job !== slot.job) return;
    slot.drawn = state.settled;
    slot.task = null;
    var pageNum = index + 1;
    var target = state.opts.page || 1;
    if (state.opts.onText && !state.userMoved && (pageNum === target || pageNum === target - 1) && !state.asked[pageNum]) {
      state.asked[pageNum] = true;
      try {
        var found = await state.opts.onText(pageNum, textDiv, cssVp);
        if (live !== state || state.userMoved) return;
        if (found && found.rel != null) {
          if (!state.land || !state.land.found || pageNum < state.land.page) {
            state.land = { page: pageNum, rel: found.rel, found: true };
            state.landSig = '';
            state.relanded = false;
            applyLanding(state);
            state.show();
          }
        } else if (pageNum === target && !(state.land && state.land.found)) {
          state.land = { page: target, rel: 0, found: false };
          applyLanding(state);
          state.show();
        }
      } catch (err2) { /* the page still shows without a highlight */ }
    }
  }

  function bindPointers(state) {
    var view = state.view;
    view.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    view.addEventListener('touchmove', function (e) { if (live === state) e.preventDefault(); }, { passive: false });
    function eatGesture(e) { e.preventDefault(); }
    view.addEventListener('gesturestart', eatGesture, { passive: false });
    view.addEventListener('gesturechange', eatGesture, { passive: false });
    view.addEventListener('gestureend', eatGesture, { passive: false });
    view.addEventListener('wheel', function (e) {
      if (live !== state) return;
      e.preventDefault();
      state.userMoved = true;
      if (e.ctrlKey || e.metaKey) {
        var rect = view.getBoundingClientRect();
        var vx = e.clientX - rect.left;
        var vy = e.clientY - rect.top;
        var pt = contentPoint(vx, vy, state.x, state.y, state.scale);
        state.scale = pinchScale(state.scale, 100, 100 * Math.exp(-e.deltaY * 0.002));
        var placed = placeAt(vx, vy, pt.x, pt.y, state.scale);
        state.x = placed.x;
        state.y = placed.y;
      } else {
        state.x -= e.deltaX;
        state.y -= e.deltaY;
      }
      state.show();
      if (state.wheelTimer) clearTimeout(state.wheelTimer);
      state.wheelTimer = setTimeout(function () { finishGesture(state); }, 140);
    }, { passive: false });
    view.addEventListener('pointerdown', function (e) {
      if (live !== state || e.button > 0) return;
      try { view.setPointerCapture(e.pointerId); } catch (err) { /* a synthetic pointer still pans */ }
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType || 'mouse' });
      stopMotion(state);
      state.moved = 0;
      state.panned = false;
      if (state.pointers.size === 1 && (e.pointerType || 'mouse') !== 'touch') state.userMoved = true;
      if (state.pointers.size === 2) beginPinch(state);
      else state.mode = 'pan';
    });
    view.addEventListener('pointermove', function (e) {
      if (live !== state || !state.pointers.has(e.pointerId)) return;
      e.preventDefault();
      var prev = state.pointers.get(e.pointerId);
      var dx = e.clientX - prev.x;
      var dy = e.clientY - prev.y;
      state.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: prev.type });
      state.moved += Math.abs(dx) + Math.abs(dy);
      var touchFit = prev.type === 'touch' && state.pointers.size < 2 && state.scale < 1.05;
      if (state.pointers.size >= 2 && state.pinch) {
        var f = focal(state);
        state.scale = pinchScale(state.pinch.startScale, state.pinch.startDist, f.dist);
        var placed = placeAt(f.x, f.y, state.pinch.cx, state.pinch.cy, state.scale);
        state.x = placed.x;
        state.y = placed.y;
        state.panned = true;
        state.userMoved = true;
        state.samples.push({ t: performance.now(), x: state.x, y: state.y });
        if (state.samples.length > 6) state.samples.shift();
      } else if (state.mode === 'pan' && !touchFit) {
        state.x += dx;
        state.y += dy;
        state.panned = true;
        state.userMoved = true;
        state.samples.push({ t: performance.now(), x: state.x, y: state.y });
        if (state.samples.length > 6) state.samples.shift();
      }
      if (state.panned) state.show();
    });
    function endPointer(e) {
      if (live !== state) return;
      var had = state.pointers.size;
      state.pointers.delete(e.pointerId);
      if (state.pointers.size === 1 && had >= 2) {
        state.pinch = null;
        state.mode = 'pan';
        state.samples = [];
        return;
      }
      if (state.pointers.size > 0) return;
      var wasPinch = state.mode === 'pinch';
      state.pinch = null;
      state.mode = '';
      if (wasPinch || state.panned) kick(state);
      else if (state.moved < 8) tap(state, e.clientX, e.clientY);
    }
    view.addEventListener('pointerup', endPointer);
    view.addEventListener('pointercancel', endPointer);
  }

  function focal(state) {
    var pts = Array.from(state.pointers.values());
    var rect = state.view.getBoundingClientRect();
    var ax = pts[0].x - rect.left;
    var ay = pts[0].y - rect.top;
    var bx = pts[1].x - rect.left;
    var by = pts[1].y - rect.top;
    return {
      x: (ax + bx) / 2,
      y: (ay + by) / 2,
      dist: Math.hypot(ax - bx, ay - by)
    };
  }

  function beginPinch(state) {
    var f = focal(state);
    var pt = contentPoint(f.x, f.y, state.x, state.y, state.scale);
    state.mode = 'pinch';
    state.pinch = { startDist: Math.max(1, f.dist), startScale: state.scale, cx: pt.x, cy: pt.y };
  }

  function tap(state, clientX, clientY) {
    var now = performance.now();
    var rect = state.view.getBoundingClientRect();
    var vx = clientX - rect.left;
    var vy = clientY - rect.top;
    var last = state.lastTap;
    state.lastTap = { t: now, x: vx, y: vy };
    if (last && now - last.t < 280 && Math.hypot(vx - last.x, vy - last.y) < 28) {
      state.lastTap = null;
      var target = nextZoom(state.scale);
      animateScale(state, target, vx, vy);
    }
  }

  function animateScale(state, target, vx, vy) {
    var from = state.scale;
    var pt = contentPoint(vx, vy, state.x, state.y, from);
    var t0 = performance.now();
    stopMotion(state);
    function step(now) {
      if (live !== state) return;
      var t = Math.min(1, (now - t0) / 180);
      var e = 1 - Math.pow(1 - t, 3);
      state.scale = from + (target - from) * e;
      var placed = placeAt(vx, vy, pt.x, pt.y, state.scale);
      state.x = placed.x;
      state.y = placed.y;
      state.clampHard();
      state.show();
      if (t < 1) state.raf = requestAnimationFrame(step);
      else finishGesture(state);
    }
    state.raf = requestAnimationFrame(step);
  }

  function stopMotion(state) {
    if (state.raf) cancelAnimationFrame(state.raf);
    state.raf = 0;
  }

  function kick(state) {
    var samples = state.samples;
    var vx = 0;
    var vy = 0;
    if (samples.length >= 2) {
      var a = samples[0];
      var b = samples[samples.length - 1];
      var dt = Math.max(16, b.t - a.t);
      vx = (b.x - a.x) / dt * 16;
      vy = (b.y - a.y) / dt * 16;
    }
    state.samples = [];
    if (state.scale < 1.05) vx *= 0.2;
    function step() {
      if (live !== state) return;
      var size = state.worldSize();
      var box = limits(state.viewW, state.viewH, size.w, size.h);
      var outside = state.x < box.minX || state.x > box.maxX || state.y < box.minY || state.y > box.maxY;
      if (outside) {
        state.x += (clamp(state.x, box.minX, box.maxX) - state.x) * 0.18;
        state.y += (clamp(state.y, box.minY, box.maxY) - state.y) * 0.18;
        vx *= 0.5;
        vy *= 0.5;
      } else {
        state.x += vx;
        state.y += vy;
        vx *= 0.92;
        vy *= 0.92;
      }
      state.show();
      if (outside || Math.hypot(vx, vy) > 0.4) state.raf = requestAnimationFrame(step);
      else finishGesture(state);
    }
    if (Math.hypot(vx, vy) < 0.4) finishGesture(state);
    else state.raf = requestAnimationFrame(step);
  }

  function finishGesture(state) {
    if (live !== state) return;
    state.clampHard();
    if (Math.abs(state.scale - state.settled) > 0.02) {
      state.settled = state.scale;
      state.layout();
    }
    state.show();
    state.renderNear();
  }

  root.VATC_PDFREAD = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
