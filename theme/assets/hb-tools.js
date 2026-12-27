/* hb-tools.js: the tools around the studio that draw or listen (window.HB): the hummed line you can correct (HB.NoteLine),
   the song as blocks (HB.Blocks), tapped drums (HB.Taps), the exact-length cut (st.cut) and before / after for a voice.
   The maths is in hb-dsp.js. Python owns every button and text around them and calls act(name) / state(). */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {}, T = HB.theory, A = HB.audio, V = HB.voice, D = HB.dsp, S = HB.Studio.prototype, U = HB.util;
  var el = U.el, clamp = U.clamp, css = U.css, dpr = U.dpr;
  var CMD = HB.cmds = HB.cmds || {};

  // ------------------------------------------------------------------ small player for plain samples (one at a time)
  var now = null;
  function quiet() { if (!now) return; var p = now; now = null; clearTimeout(p.t); try { p.g.gain.setTargetAtTime(0, A.ctx().currentTime, 0.015); } catch (e) { /* already gone */ } p.src.forEach(function (s) { try { s.stop(A.ctx().currentTime + 0.1); } catch (e) { /* not started */ } }); setTimeout(function () { p.g.disconnect(); }, 400); if (p.end) p.end(); }
  HB.quiet = quiet;
  // parts: [{x | ch, sr, from, to, at}] in seconds; also(ctx, gain, t0): more sound at the same time; tick(sec) while it plays
  function sound(parts, sec, o) {
    quiet(); o = o || {}; var ctx = A.ctx(), g = ctx.createGain(), t0 = ctx.currentTime + 0.06, p = { g: g, src: [], end: o.end }; A.unlock();
    g.gain.value = o.vol || 1; g.connect(ctx.destination);
    parts.forEach(function (q) {
      var ch = q.ch || [q.x], b = ctx.createBuffer(ch.length, ch[0].length, q.sr); ch.forEach(function (c, i) { b.copyToChannel(c, i); });
      var s = ctx.createBufferSource(), k = ctx.createGain(); k.gain.value = q.vol || 1; s.buffer = b; s.connect(k); k.connect(g); s.start(t0 + (q.at || 0), q.from || 0, q.to ? Math.max(0.02, q.to - (q.from || 0)) : undefined); p.src.push(s);
    });
    if (o.also) o.also(ctx, g, t0);
    now = p; p.t = setTimeout(function () { if (now === p) quiet(); }, (sec + 0.3) * 1000);
    if (o.tick) (function f() { if (now !== p) { o.tick(-1); return; } o.tick(Math.max(0, ctx.currentTime - t0 - (ctx.outputLatency || 0))); root.requestAnimationFrame(f); })();
    return p;
  }
  HB.sound = sound;

  // ------------------------------------------------------------------ rescue my hum: the notes on top of the line you hummed
  // o: a hum result ({notes, an, start, shift, samples, sr, grid, inst, bpm, key, scale, len}); change() after every step
  HB.NoteLine = function (canvas, o, change) {
    var L = this; L.cv = canvas; L.o = o; L.change = change || function () {}; L.sel = -1; L.past = []; L.head = -1; L.drag = null;
    var box = canvas.parentNode; L.box = box;
    var css = function (name, fallback) { return (getComputedStyle(canvas).getPropertyValue(name) || '').trim() || fallback; };
    var K = 34;
    L.geom = function () {
      var w = box.clientWidth || 520, h = canvas.dataset.h ? Number(canvas.dataset.h) : 230, ppb = Math.max((w - K - 8) / Math.max(4, L.o.len), 26);
      if (w < 560) ppb = Math.max(ppb, 34);
      var ps = L.o.notes.map(function (n) { return n.p; }).concat(L.o.notes.map(function (n) { return n.raw === undefined ? n.p : n.raw + (L.o.shift || 0); }));
      var lo = Math.floor(ps.length ? Math.min.apply(null, ps) : 60) - 3, hi = Math.ceil(ps.length ? Math.max.apply(null, ps) : 67) + 3;
      if (L.view && L.drag) { lo = L.view[0]; hi = L.view[1]; } if (hi - lo < 14) { lo -= Math.floor((14 - hi + lo) / 2); hi = lo + 14; } L.view = [lo, hi];
      return { w: Math.max(w, K + L.o.len * ppb + 8), h: h, ppb: ppb, lo: lo, hi: hi, rh: (h - 18) / (hi - lo) };
    };
    L.xOf = function (b, g) { return K + b * g.ppb; }; L.yOf = function (p, g) { return 18 + (g.hi - p) * g.rh; };
    L.draw = function () {
      var g = L.g = L.geom(), c = dpr(canvas, g.w, g.h), ink = css('--c-ink', '#111'), line = css('--c-line', '#ccc'), muted = css('--c-muted', '#555'), key = L.o.key, scale = L.o.scale, i, spb = 60 / L.o.bpm;
      c.fillStyle = css('--c-surface', '#fff'); c.fillRect(0, 0, g.w, g.h);
      for (var p = g.lo; p <= g.hi; p++) {
        if (!T.inScale(p, key, scale)) { c.fillStyle = css('--c-surface-2', '#eee'); c.globalAlpha = 0.6; c.fillRect(K, L.yOf(p, g) - g.rh / 2, g.w - K, g.rh); c.globalAlpha = 1; }
      }
      for (var b = 0; b <= L.o.len; b++) { c.strokeStyle = line; c.globalAlpha = b % 4 === 0 ? 1 : 0.45; c.beginPath(); c.moveTo(L.xOf(b, g) + 0.5, 18); c.lineTo(L.xOf(b, g) + 0.5, g.h); c.stroke(); if (b % 4 === 0 && b < L.o.len) { c.globalAlpha = 1; c.fillStyle = muted; c.font = '600 11px ' + css('--font-body', 'sans-serif'); c.fillText('Bar ' + (b / 4 + 1), L.xOf(b, g) + 4, 12); } }
      c.globalAlpha = 1;
      // the notes
      var names = [];   // written above the blocks, clear of the pitch line
      L.o.notes.forEach(function (n, i) {
        var x = L.xOf(n.t, g), w = Math.max(6, n.d * g.ppb - 2), y = L.yOf(n.p, g) - Math.max(6, g.rh * 0.46), h = Math.max(12, g.rh * 0.92), q = n.why && n.why.length && !n.ok;
        c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, 4); else c.rect(x, y, w, h);
        c.fillStyle = q ? css('--c-warn-soft', '#fff1cc') : css('--c-brand-fill', '#0cf'); c.fill();
        c.lineWidth = i === L.sel ? 3 : 1.5; c.strokeStyle = i === L.sel ? ink : q ? css('--c-warn', '#8a5600') : css('--c-ink-line', '#888'); c.setLineDash(q ? [4, 3] : []); c.stroke(); c.setLineDash([]);
        c.fillStyle = q ? css('--c-warn', '#8a5600') : css('--c-brand-ink', '#0b1020'); c.font = '700 11px ' + css('--font-body', 'sans-serif');
        names.push([T.name(n.p) + (q ? ' ?' : ''), x + 1, y - 4, w, q]);
      });
      // what was really hummed
      var an = L.o.an; if (an) {
        c.strokeStyle = css('--c-rec', '#d6143a'); c.lineWidth = 2; c.lineJoin = 'round'; c.beginPath(); var pen = false;
        for (i = 0; i < an.n; i++) { var f = an.f0[i]; if (f <= 0) { pen = false; continue; } var bt = (i * an.hop + an.offset - L.o.start) / spb, y2 = L.yOf(clamp(T.midiOf(f) + (L.o.shift || 0), g.lo, g.hi), g); if (bt < 0 || bt > L.o.len) { pen = false; continue; } if (pen) c.lineTo(L.xOf(bt, g), y2); else { c.moveTo(L.xOf(bt, g), y2); pen = true; } }
        c.stroke();
      }
      c.font = '700 11px ' + css('--font-body', 'sans-serif'); names.forEach(function (m) { if (!m[4] && c.measureText(m[0]).width > m[3] + 6) return; c.fillStyle = m[4] ? css('--c-warn', '#8a5600') : ink; c.fillText(m[0], m[1], m[2]); });
      c.fillStyle = css('--c-surface', '#fff'); c.fillRect(0, 0, K - 2, g.h); c.fillStyle = muted; c.font = '500 11px ' + css('--font-body', 'sans-serif');
      for (p = g.lo; p <= g.hi; p++) if (((p - key) % 12 + 12) % 12 === 0 || (g.rh > 13 && T.inScale(p, key, scale))) c.fillText(T.name(p), 3, L.yOf(p, g) + 4);
      if (L.head >= 0) { c.strokeStyle = ink; c.lineWidth = 2; c.beginPath(); c.moveTo(L.xOf(L.head, g), 14); c.lineTo(L.xOf(L.head, g), g.h); c.stroke(); }
      var say = L.say(); if (canvas.getAttribute('aria-valuetext') !== say) canvas.setAttribute('aria-valuetext', say);
    };
    L.say = function () { var n = L.o.notes[L.sel]; return n ? 'Note ' + (L.sel + 1) + ' of ' + L.o.notes.length + ', ' + T.name(n.p) + ', ' + n.d + ' beats' + (n.why && n.why.length && !n.ok ? ', guessed' : '') : 'No note picked'; };
    L.keep = function (live) { var t = Date.now(); if (live && L.lv && L.lv[0] === live && t - L.lv[1] < 900) { L.lv[1] = t; return; } L.lv = live ? [live, t] : null; L.past.push(JSON.stringify([L.o.notes, L.sel, L.o.len, L.o.grid, L.o.shift])); if (L.past.length > 60) L.past.shift(); };
    L.done = function () { var end = 0; L.o.notes.forEach(function (n) { end = Math.max(end, n.t + n.d); }); L.o.len = Math.max(4, L.o.len, Math.ceil(end / 4 - 1e-6) * 4); L.draw(); L.change(); };
    L.pick = function (i, quietly) { L.sel = L.o.notes.length ? clamp(i, 0, L.o.notes.length - 1) : -1; L.draw(); L.show(); if (!quietly) L.change(); };
    L.show = function () { var n = L.o.notes[L.sel]; if (!n || !L.g) return; var x = L.xOf(n.t, L.g); if (x < box.scrollLeft + K || x > box.scrollLeft + box.clientWidth - 40) box.scrollLeft = Math.max(0, x - box.clientWidth / 3); };
    L.beep = function (n) { A.unlock(); A.previewNote(L.o.inst, n.p, Math.min(0.6, Math.max(0.2, n.d * 60 / L.o.bpm))); };
    L.pitch = function (i, p) { var n = L.o.notes[i]; p = clamp(p, 24, 100); if (n.p === p) return false; n.p = p; n.ok = true; L.beep(n); return true; };
    L.length = function (i, d) { var n = L.o.notes[i], next = L.o.notes[i + 1]; n.d = Math.round(clamp(d, L.o.grid, next ? Math.max(L.o.grid, next.t - n.t) : 32) * 1000) / 1000; };
    var tick = function (sec) { L.head = sec < 0 ? -1 : (sec + L.from) / (60 / L.o.bpm); L.draw(); };
    L.hear = function (what) {   // 'hum' | 'note' | 'both': the picked note alone, or 'tune' | 'tune-hum' | 'tune-both'
      if (now && L.playing === what) { quiet(); return; }
      var all = /^tune/.test(what), spb = 60 / L.o.bpm, list = all ? L.o.notes : [L.o.notes[L.sel]].filter(Boolean), hum = /hum|both/.test(what), notes = what !== 'hum' && what !== 'tune-hum'; if (!list.length) return;
      var a = list[0], z = list[list.length - 1], t0 = all ? 0 : a.t * spb, len = (z.t + z.d) * spb - t0 + 0.4, parts = [];
      if (hum && L.o.samples) { var from = Math.max(0, all ? L.o.start : a.a - 0.05); parts.push({ x: L.o.samples, sr: L.o.sr, from: from, to: Math.min(L.o.samples.length / L.o.sr, all ? from + len : a.b + 0.08), vol: L.o.loud || 1 }); }
      L.from = t0;
      sound(parts, len, { tick: tick, end: function () { L.playing = ''; L.change(); }, also: notes ? function (ctx, g, at) { list.forEach(function (n) { A._internals.playNote(ctx, g, HB.inst(L.o.inst), n.p, at + n.t * spb - t0, n.d * spb, 0.75); }); } : null });
      L.playing = what; L.change();
    };
    L.act = function (what) {
      var n = L.o.notes[L.sel], i;
      if (what === 'undo') { var u = L.past.pop(); if (u) { u = JSON.parse(u); L.o.notes = u[0]; L.o.len = u[2]; L.o.grid = u[3]; L.o.shift = u[4]; L.sel = Math.min(u[1], u[0].length - 1); L.lv = null; L.draw(); L.change(); } return; }
      if (what === 'guess') { for (i = 1; i <= L.o.notes.length; i++) { var k = (L.sel + i) % L.o.notes.length, m = L.o.notes[k]; if (m.why && m.why.length && !m.ok) { L.pick(k); L.hear('both'); return; } } return; }
      if (what === 'prev') return L.pick(L.sel - 1); if (what === 'next') return L.pick(L.sel + 1);
      if (/^(hum|both|tune|tune-hum|tune-both)$/.test(what) || what === 'note') return L.hear(what);
      if (what === 'allkey') { var c = 0; L.o.notes.forEach(function (x) { if (!T.inScale(x.p, L.o.key, L.o.scale)) c++; }); if (!c) return; L.keep(); L.o.notes.forEach(function (x) { x.p = T.snap(x.p, L.o.key, L.o.scale); }); return L.done(); }
      if (!n) return;
      if (what === 'ok') { L.keep(); n.ok = true; return L.done(); }
      if (what === 'delete') { L.keep(); L.o.notes.splice(L.sel, 1); L.sel = Math.min(L.sel, L.o.notes.length - 1); return L.done(); }
      if (what === 'key') { L.keep(); var p = T.snap(n.raw === undefined || Math.abs(n.raw + (L.o.shift || 0) - n.p) > 1.5 ? n.p : n.raw + (L.o.shift || 0), L.o.key, L.o.scale); L.pitch(L.sel, p); n.ok = true; return L.done(); }
      var up = { up: 1, down: -1, octup: 12, octdown: -12 }[what]; if (up) { L.keep('p' + L.sel); L.pitch(L.sel, n.p + up); return L.done(); }
      if (what === 'longer' || what === 'shorter') { L.keep('d' + L.sel); L.length(L.sel, n.d + (what === 'longer' ? 1 : -1) * L.o.grid); return L.done(); }
    };
    L.state = function () {
      var n = L.o.notes[L.sel], left = L.o.notes.filter(function (x) { return x.why && x.why.length && !x.ok; }).length, out = L.o.notes.filter(function (x) { return !T.inScale(x.p, L.o.key, L.o.scale); }).length, sung = n && n.raw !== undefined ? n.raw + (L.o.shift || 0) : null;
      var cents = sung === null ? 0 : Math.round((sung - Math.round(sung)) * 100);
      return JSON.stringify({ count: L.o.notes.length, guessed: left, outside: out, canUndo: L.past.length > 0, playing: L.playing || '', keyName: T.pcName(L.o.key) + ' ' + (T.SCALES[L.o.scale] || T.SCALES.major).name.toLowerCase(),
        note: n ? { n: L.sel + 1, name: T.name(n.p), beats: Math.round(n.d * 100) / 100, sung: sung === null ? '' : T.name(Math.round(sung)) + (cents ? ' ' + (cents > 0 ? '+' : '') + cents + ' cents' : ''), why: n.ok ? [] : (n.why || []).map(function (w) { return D.WHY[w]; }), inKey: T.inScale(n.p, L.o.key, L.o.scale), ok: !!n.ok } : null });
    };
    L.set = function (o2) { L.o = o2; L.sel = -1; L.view = null; L.draw(); L.change(); };
    // pointer and touch: a note up or down, its right end for the length, empty space scrolls
    function at(ev) { var r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    function hit(q) { var best = -1, bd = 1e9; L.o.notes.forEach(function (n, i) { var x = L.xOf(n.t, L.g), w = Math.max(6, n.d * L.g.ppb), y = L.yOf(n.p, L.g), dy = Math.abs(q.y - y); if (q.x >= x - 4 && q.x <= x + w + 6 && dy < Math.max(16, L.g.rh) && dy < bd) { bd = dy; best = i; } }); return best; }
    function down(ev) {
      canvas.focus({ preventScroll: true }); var q = at(ev), i = hit(q); canvas.setPointerCapture(ev.pointerId);
      if (i < 0) { L.drag = { scroll: box.scrollLeft, x0: ev.clientX }; return; }
      ev.preventDefault(); var n = L.o.notes[i]; L.pick(i);
      L.drag = { i: i, y0: q.y, x0: q.x, p0: n.p, d0: n.d, end: q.x > L.xOf(n.t + n.d, L.g) - Math.min(14, n.d * L.g.ppb / 3) - 2, moved: false }; L.beep(n);
    }
    function move(ev) {
      var d = L.drag; if (!d) { var h = hit(at(ev)); canvas.style.cursor = h < 0 ? 'grab' : at(ev).x > L.xOf(L.o.notes[h].t + L.o.notes[h].d, L.g) - 12 ? 'ew-resize' : 'ns-resize'; return; }
      if (d.i === undefined) { box.scrollLeft = d.scroll - (ev.clientX - d.x0); return; }
      var q = at(ev);
      if (d.end) { var nd = Math.max(L.o.grid, Math.round((d.d0 + (q.x - d.x0) / L.g.ppb) / L.o.grid) * L.o.grid); if (Math.abs(nd - L.o.notes[d.i].d) > 1e-6) { if (!d.moved) L.keep(); d.moved = true; L.length(d.i, nd); L.draw(); } }
      else { var p = d.p0 - Math.round((q.y - d.y0) / L.g.rh); if (p !== L.o.notes[d.i].p) { if (!d.moved) L.keep(); d.moved = true; L.pitch(d.i, p); L.draw(); } }
    }
    function up() { var d = L.drag; L.drag = null; if (d && d.moved) L.done(); }
    function key(ev) {
      var k = ev.key, m = { ArrowLeft: ev.shiftKey ? 'shorter' : 'prev', ArrowRight: ev.shiftKey ? 'longer' : 'next', ArrowUp: ev.shiftKey ? 'octup' : 'up', ArrowDown: ev.shiftKey ? 'octdown' : 'down', Enter: 'both', ' ': 'both', k: 'key', K: 'key', Delete: 'delete', Backspace: 'delete', g: 'guess', G: 'guess' }[k];
      if ((ev.ctrlKey || ev.metaKey) && (k === 'z' || k === 'Z')) m = 'undo'; else if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (!m) return; ev.preventDefault(); ev.stopPropagation(); if (L.sel < 0 && (m === 'next' || m === 'prev')) L.pick(0); else L.act(m);
    }
    canvas.style.touchAction = o.page ? 'pan-y' : 'none';
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('keydown', key);
    var ro = root.ResizeObserver ? new root.ResizeObserver(function () { if (!L.drag) L.draw(); }) : null; if (ro) ro.observe(box);
    var mo = new root.MutationObserver(function () { L.draw(); }); mo.observe(document.documentElement, { attributes: true });
    L.destroy = function () { if (ro) ro.disconnect(); mo.disconnect(); quiet(); };
    L.draw();
  };
  // the studio's hum in the editor; keep: the editor's own notes stay when only the instrument changed
  S.humLine = function (canvas, change) { return new HB.NoteLine(canvas, this._humOut, change); };
  S.humInst = function (inst) {   // another instrument: the same tune, whole octaves up or down into its range
    var p = this._humOut; if (!p || !p.notes) return; var r = HB.inst(inst).range, ps = p.notes.map(function (n) { return n.p; }).sort(function (a, b) { return a - b; }), mid = ps[Math.floor(ps.length / 2)] || 60, sh = Math.round(((r[0] + r[1]) / 2 - mid) / 12) * 12;
    p.notes.forEach(function (n) { n.p += sh; }); p.shift += sh; p.inst = inst;
  };
  HB.whenSeen = function (node, fn) {   // once, when it is about to come into view
    if (!root.IntersectionObserver) { fn(); return; } var io = new root.IntersectionObserver(function (l) { if (l.some(function (x) { return x.isIntersecting; })) { io.disconnect(); fn(); } }, { rootMargin: '300px' }); io.observe(node);
  };
  // for the landing page: a tune made right here (a voice-like tone with a slide, a breathy note and an octave slip)
  HB.exampleHum = function () {
    var sr = 32000, bpm = 92, spb = 60 / bpm, tune = [[0, 1, 60], [1, 1, 64], [2, 1, 67], [3, 1, 69.42], [4, 1.5, 67], [5.5, 0.5, 79.2], [6, 1, 65], [7, 1, 64]], n = Math.round(sr * (8 * spb + 0.6)), x = new Float32Array(n), r = HB.rng(5), ph = 0;
    tune.forEach(function (q, i) {
      var a = Math.round((q[0] * spb + 0.1) * sr), len = Math.round((q[1] * spb - 0.07) * sr), prev = i ? tune[i - 1][2] : q[2];
      for (var k = 0; k < len; k++) {
        var t = k / sr, env = Math.min(1, t / 0.05) * Math.min(1, (len - k) / sr / 0.07), m = q[2] + (Math.abs(prev - q[2]) < 6 ? (prev - q[2]) * Math.exp(-t / 0.03) : 0) + 0.12 * Math.sin(2 * Math.PI * 5.1 * t) * Math.min(1, t / 0.3), f = 440 * Math.pow(2, (m - 69) / 12);
        ph += 2 * Math.PI * f / sr; x[a + k] = env * (0.34 * Math.sin(ph) + 0.12 * Math.sin(2 * ph) + 0.05 * Math.sin(3 * ph) + (i === 6 ? 0.05 : 0.006) * (r() * 2 - 1));
      }
    });
    var hm = V.humToNotes(x, sr, { bpm: bpm, start: 0.1, grid: 0.5, snap: false, key: 0, scale: 'major', range: HB.inst('musicbox') ? HB.inst('musicbox').range : [48, 84], detail: true }); D.doubts(hm.notes);
    return { kind: 'notes', page: true, len: 8, notes: hm.notes, an: hm.an, shift: hm.shift, start: 0.1, samples: x, sr: sr, grid: 0.5, inst: HB.INSTRUMENTS.some(function (i) { return i.id === 'musicbox'; }) ? 'musicbox' : 'piano', bpm: bpm, key: 0, scale: 'major' };
  };

  // ------------------------------------------------------------------ the song as blocks
  // Every block is a button: click picks it, dragging moves it, arrows walk along, Alt + arrows move it, D copies, Delete removes.
  HB.Blocks = function (host, st, act) {
    var B = this, drag = null, mark = null; B.sel = null;
    B.draw = function (focus) {
      var secs = st.doc.sections, takes = {}, b = 0; host.textContent = '';
      secs.forEach(function (s) { takes[s.id] = 0; st.doc.clips.forEach(function (c) { if (c.take && c.start < b + s.bars * 4 - 0.01 && c.start + c.len > b + 0.01) takes[s.id]++; }); b += s.bars * 4; });
      secs.forEach(function (s, i) {
        var x = el('button', 'sb-block ar-sec-' + s.kind + (s.id === B.sel ? ' on' : ''), host); x.type = 'button'; x.dataset.id = s.id; x.style.flexGrow = s.bars; x.style.flexBasis = Math.max(86, 46 + s.bars * 6) + 'px'; x.tabIndex = s.id === B.sel || (!B.sel && !i) ? 0 : -1;
        x.setAttribute('aria-pressed', s.id === B.sel ? 'true' : 'false'); el('b', '', x).textContent = s.name;
        el('span', '', x).textContent = s.bars + (s.bars === 1 ? ' bar' : ' bars');
        if (takes[s.id]) { var v = el('i', 'ic ic-mic', x); v.setAttribute('role', 'img'); v.setAttribute('aria-label', 'has a recording'); }
        if (focus && s.id === B.sel) x.focus();
      });
    };
    B.pick = function (id, focus) { B.sel = id; B.draw(focus); act('pick', id); };
    function key(ev) {
      var id = ev.target.dataset && ev.target.dataset.id; if (!id) return; var ids = st.doc.sections.map(function (s) { return s.id; }), i = ids.indexOf(id), d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[ev.key];
      if (d && (ev.altKey || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); B.sel = id; act('move', id, i + d); B.draw(true); }
      else if (d) { ev.preventDefault(); if (ids[i + d]) B.pick(ids[i + d], true); }
      else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); act('undo', id); B.draw(true); }
      else if (ev.key.toLowerCase() === 'd' && !ev.ctrlKey && !ev.metaKey) { ev.preventDefault(); act('copy', id); B.draw(true); }
      else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); act('remove', id); B.draw(true); }
    }
    function down(ev) { var x = ev.target.closest('.sb-block'); if (!x || ev.button) return; drag = { id: x.dataset.id, x: ev.clientX, y: ev.clientY, node: x, on: false, touch: ev.pointerType === 'touch', t: Date.now() }; }
    function spot(ev) {   // which gap the pointer is nearest to
      var l = [].slice.call(host.querySelectorAll('.sb-block')), best = 0, bd = 1e9;
      l.forEach(function (n, i) { var r = n.getBoundingClientRect(), dy = ev.clientY < r.top ? r.top - ev.clientY : ev.clientY > r.bottom ? ev.clientY - r.bottom : 0; [[r.left, i], [r.right, i + 1]].forEach(function (q) { var d = Math.abs(ev.clientX - q[0]) + dy * 6; if (d < bd) { bd = d; best = q[1]; } }); });
      return best;
    }
    function move(ev) {
      if (!drag) return; var dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (!drag.on) { if (Math.abs(dx) + Math.abs(dy) < 8) return; drag.on = true; drag.node.classList.add('drag'); mark = el('span', 'sb-mark', host); mark.setAttribute('aria-hidden', 'true'); }
      ev.preventDefault(); drag.node.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; var i = drag.to = spot(ev), l = host.querySelectorAll('.sb-block'), h = host.getBoundingClientRect(), n = l[Math.min(i, l.length - 1)].getBoundingClientRect(), own = l[Math.min(i, l.length - 1)] === drag.node;
      if (own) { var alt = i > 0 ? l[i - 1].getBoundingClientRect() : null; mark.style.display = alt ? '' : 'none'; if (alt) { mark.style.left = alt.right - h.left + 1 + 'px'; mark.style.top = alt.top - h.top + 'px'; mark.style.height = alt.height + 'px'; } }
      else { mark.style.display = ''; mark.style.left = (i < l.length ? n.left - 5 : n.right + 1) - h.left + 'px'; mark.style.top = n.top - h.top + 'px'; mark.style.height = n.height + 'px'; }
    }
    function up() {
      var d = drag; drag = null; if (!d) return; if (!d.on) return;
      B.skip = Date.now(); var ids = st.doc.sections.map(function (s) { return s.id; }), i = ids.indexOf(d.id), to = d.to > i ? d.to - 1 : d.to; B.sel = d.id; if (to !== i && to !== undefined) act('move', d.id, to); B.draw(true); act('pick', d.id);
    }
    function click(ev) { var x = ev.target.closest('.sb-block'); if (!x || Date.now() - (B.skip || 0) < 300) return; B.pick(x.dataset.id, true); }
    host.addEventListener('keydown', key); host.addEventListener('pointerdown', down); host.addEventListener('click', click);
    root.addEventListener('pointermove', move, { passive: false }); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up);
    B.destroy = function () { root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up); };
    B.draw();
  };
  CMD.copysection = function (a) { return { id: this.copySection(a.id) }; };
  CMD.placesection = function (a) { this.placeSection(a.id, Number(a.to)); };
  CMD.newsection = function (a) { return { id: this.addSection(a.kind, a.after) }; };
  // where a dropped-in recording ended up is easiest to judge by ear: play from two beats before the section
  CMD.playsection = function (a) { if (this.mode !== 'idle') { this.stop(); return; } var s = this.sectionStart(a.id); this.sel.section = a.id; this.play(s); };

  // ------------------------------------------------------------------ tap the drums
  // o.on(json) hears every change. Teach: four taps of each sound; then the beat itself, through the microphone or on pads.
  var LANES = ['kick', 'snare', 'hat'];
  HB.Taps = function (st, o) {
    var P = this; P.st = st; P.on = o.on; P.ex = { kick: [], snare: [], hat: [] }; P.model = null; P.step = ''; P.pads = [];
    P.tell = function (x) { P.on(JSON.stringify(x)); };
    P.stopTeach = function () { clearInterval(P.iv); P.iv = 0; if (V.recording() && !st._rec) V.stopRecording(); };
    P.teach = function (lane) {   // listen until four taps of this sound are in
      P.stopTeach(); P.ex[lane] = []; P.step = lane; if (st.mode !== 'idle') st.stop(); A.unlock();
      return V.openMic().then(function () {
        V.startRecording(); var seen = 0, t0 = Date.now();
        P.iv = setInterval(function () {
          var r = V.peek(); if (r.samples.length < r.sr * 0.4) return; var cutTo = r.samples.length - Math.round(r.sr * 0.09), on = D.onsets(r.samples.subarray(0, r.samples.length), r.sr).filter(function (x) { return x.t > 0.15 && x.t * r.sr < cutTo; });
          if (on.length !== seen) { seen = on.length; P.tell({ teach: lane, n: Math.min(4, seen) }); }
          if (seen >= 4) { P.ex[lane] = on.slice(0, 4); P.stopTeach(); var full = LANES.every(function (k) { return P.ex[k].length; }); if (full) P.model = D.teach(P.ex); P.tell({ taught: lane, all: full, mix: full ? P.model.mix : '' }); }
          else if (Date.now() - t0 > 25000) { P.stopTeach(); P.tell({ teach: lane, n: seen, late: true }); }
        }, 160);
        P.tell({ teach: lane, n: 0 }); return true;
      }, function (e) { P.tell({ error: 'No microphone: ' + (e && e.message ? e.message : 'permission was not given') + '. The pads below work without one.' }); return false; });
    };
    P.start = function (mic, withSong) {   // four clicks of count-in, then the beat
      P.stopTeach(); quiet(); st._tapModel = mic ? P.model : null; A.unlock();
      if (mic) return st.humStart('tap', withSong);
      if (st.mode !== 'idle') st.stop();
      var from = Math.floor(st.pos / 4) * 4, doc = withSong ? st.doc : { bpm: st.doc.bpm, meter: 4, sections: [{ id: 'x', bars: 64, kind: 'verse' }], tracks: [], clips: [], patterns: {}, takes: {}, master: { vol: 0.8 } };
      if (withSong) st.prepareVoices();
      P.pads = []; st._rec = { kind: 'pads', pads: P.pads, from: from, track: st.sel.track }; st.mode = 'tap';
      A.play(doc, withSong ? from : 0, { countIn: 4, metronome: true, takeBuffer: st.takeBuffer.bind(st) }); st._rec.beat0 = A.startTime(); st.changed(false);
      return Promise.resolve(true);
    };
    // a pad: heard at once; its time is when the finger came down, minus the delay between the sound card and the ear
    P.hit = function (lane, kit, stamp) {
      var ctx = A.ctx(); A.unlock(); A.previewDrum(kit || 'acoustic', lane); if (!st._rec || st._rec.kind !== 'pads') return;
      var late = stamp ? clamp((performance.now() - stamp) / 1000, 0, 0.2) : 0; st._rec.pads.push({ t: ctx.currentTime - late - (ctx.outputLatency || 0) - (ctx.baseLatency || 0), lane: lane, lvl: 0.7, sure: 1 });
    };
    P.destroy = function () { P.stopTeach(); quiet(); };
  };
  S.tapResult = function (o) {
    var st = this, h = st._hum, on, start;
    if (h.pads) { on = h.pads; start = h.beat0; }
    else { if (!h.on) h.on = D.sortTaps(D.onsets(h.raw.samples, h.raw.sr).filter(function (x) { return x.t >= Math.max(0, h.beat0 - h.raw.t0 - 0.1); }), st._tapModel); on = h.on; start = h.beat0 - h.raw.t0 + st.micLag(); }
    var r = D.tapHits(on, { bpm: st.doc.bpm, start: start, grid: o.grid || 0.25, tidy: o.tidy === undefined ? 1 : Number(o.tidy) }), n = { kick: 0, snare: 0, hat: 0 };
    var moved = h.lanes || {}; r.hits = r.hits.filter(function (x, i) { x.i = i; if (moved[i]) x.lane = moved[i]; return x.lane !== 'none'; }); r.hits.forEach(function (x) { n[x.lane]++; });
    st._humOut = { kind: 'drums', len: Math.min(32, r.len), hits: r.hits.filter(function (x) { return x.t < 32; }) };
    return { ok: true, kind: 'tap', count: r.hits.length, beats: st._humOut.len, kicks: n.kick, snares: n.snare, hats: n.hat, off: Math.round(r.off), unsure: r.hits.filter(function (x) { return x.sure < 0.25; }).length, taught: !!h.pads || !!st._tapModel };
  };
  // the result as a small grid of buttons: press a hit to give it to the next drum, Delete takes it out
  S.tapGrid = function (host, again) {
    var st = this, p = st._humOut, h = st._hum; host.textContent = ''; if (!p) return;
    LANES.slice().reverse().forEach(function (lane) {
      var row = el('div', 'tp-row', host); el('span', 'tp-name', row).textContent = HB.LANE_NAMES[lane]; var line = el('div', 'tp-line', row);
      line.style.setProperty('--beats', p.len);
      p.hits.filter(function (x) { return x.lane === lane; }).forEach(function (x) {
        var b = el('button', 'tp-hit tp-' + lane + (x.sure < 0.25 ? ' unsure' : ''), line); b.type = 'button'; b.style.left = x.t / p.len * 100 + '%'; b.dataset.i = x.i;
        b.setAttribute('aria-label', HB.LANE_NAMES[lane] + ', beat ' + (Math.round(x.t * 100) / 100 + 1) + (x.sure < 0.25 ? ', not sure' : ''));
        var to = function (l) { h.lanes = h.lanes || {}; h.lanes[x.i] = l; again(); var f = host.querySelector('[data-i="' + x.i + '"]') || host.querySelector('.tp-hit'); if (f) f.focus(); };
        b.onclick = function () { var nl = LANES[(LANES.indexOf(lane) + 1) % 3]; A.previewDrum('acoustic', nl); to(nl); };
        b.onkeydown = function (ev) { if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); to('none'); } };
      });
    });
  };
  S.tapHear = function (kit) {   // the part twice, so the loop can be judged
    var p = this._humOut; if (!p) return; if (now) { quiet(); return; } var spb = 60 / this.doc.bpm, n = p.len <= 8 ? 2 : 1;
    sound([], p.len * n * spb, { vol: 0.85, also: function (ctx, g, t0) { for (var k = 0; k < n; k++) p.hits.forEach(function (x) { A._internals.playDrum(ctx, g, kit || 'acoustic', x.lane, t0 + (x.t + k * p.len) * spb, x.v); }); } });
  };

  // ------------------------------------------------------------------ a cut of exactly 15, 30 or 60 seconds, or one fitted to a video
  // o: {sec, from (beat), map: D.beatmap result or null}. -> Promise({ch, sr, clean, beats, hit, ring})
  S.cut = function (o) {
    var st = this, d = st.doc, spb = 60 / d.bpm, beats, hit;
    if (o.map) { beats = o.beats; hit = o.map.at(beats); } else { var pl = D.reelPlan(d.bpm, o.sec); beats = pl.beats; hit = pl.hit; }
    var ring = o.sec - hit, r = D.reelDoc(d, o.from || 0, beats, ring / spb), bufs = [], clean = true, at = o.map ? o.map.at : function (b) { return b * spb; };
    var steady = !o.map || o.map.points.length < 2, voices = st.voicesOf();
    r.voices.forEach(function (v) {
      var tr = st.track(v.track), tk = st.takes[v.take]; if (!tr || !tk || !tk.samples) return; if (!tk.vo) tk.vo = D.voiced(tk.samples, tk.sr);
      var last = v.start * spb + v.dur > beats * spb - 0.05, c = D.voiceCut(tk.vo, v.off, v.dur, v.softStart, v.softEnd, last ? Math.max(0, Math.min(1.2, ring - 0.5)) : 0.12);
      if (c.dur < 0.05) return; if (!c.clean) clean = false;
      var x = st.cleaned(tk, tr.voice), a = Math.floor(c.off * tk.sr), z = Math.min(x.length, Math.ceil((c.off + c.dur) * tk.sr)); if (z - a < 200) return;
      var part = x.slice(a, z), t0 = at(v.start + c.late / spb);
      if (!steady) {   // the voice follows the tempo: stretched, not sped up, so it keeps its pitch
        var b0 = v.start + c.late / spb, n = Math.round((at(b0 + (z - a) / tk.sr / spb) - t0) * tk.sr), an = V.analyse(part, tk.sr);
        part = V.psola(part, tk.sr, an, function () { return 1; }, { n: n, at: function (s) { return (o.map.beatOf(t0 + s) - b0) * spb; } }, false);
      }
      var out = V.process(part, tk.sr, tr.voice, d.key, d.scale), len = part.length / tk.sr; bufs.push({ track: v.track, out: out, sr: tk.sr, t: t0, len: len, gain: v.gain, softEnd: v.softEnd, softStart: v.softStart });
    });
    return A.renderExact(r.doc, {
      at: at, beats: beats + ring / spb, seconds: o.sec, fade: hit + ring * 0.62, progress: o.progress,
      extra: function (g, timeOf) {
        var lead = timeOf(0) - at(0);
        bufs.forEach(function (b) {
          var ctx = g.ctx, buf = ctx.createBuffer(2, b.out.left.length, b.sr), s = ctx.createBufferSource(), k = ctx.createGain(), c = g.tracks[b.track], t = lead + b.t, e = t + b.len; if (!c) return;
          buf.copyToChannel(b.out.left, 0); buf.copyToChannel(b.out.right, 1); s.buffer = buf;
          k.gain.setValueAtTime(b.softStart ? 0 : b.gain, t); if (b.softStart) k.gain.linearRampToValueAtTime(b.gain, t + 0.02);
          k.gain.setValueAtTime(b.gain, Math.max(t + 0.021, e - 0.05)); if (b.softEnd) k.gain.linearRampToValueAtTime(0, e);
          s.connect(k); k.connect(c.out); s.start(t);
        });
      }
    }).then(function (ch) { return { ch: ch, sr: 44100, clean: clean, beats: beats, hit: hit, ring: ring, sung: bufs.length }; });
  };
  function cutOf(st, a) {   // the last cut is kept, so listening and then downloading mixes only once
    var d = st.doc, from = a.section ? st.sectionStart(a.section) : 0, k = [a.sec, from, st.undo.length, JSON.stringify(d).length, JSON.stringify(d.tracks), JSON.stringify(d.sections), d.bpm, d.key].join('|');
    if (st._cutKey === k && st._cutBuf) return Promise.resolve(st._cutBuf);
    st.setStatus('Mixing the cut...');
    return st.cut({ sec: Number(a.sec), from: from, progress: function (x) { st.setStatus('Mixing the cut... ' + Math.round(x * 100) + '%'); } }).then(function (r) { st._cutKey = k; st._cutBuf = r; st.setStatus(''); return r; });
  }
  function info(st, a, r) { return JSON.stringify({ ok: true, sec: Number(a.sec), bars: Math.round(r.beats / 4 * 10) / 10, hit: Math.round(r.hit * 10) / 10, ring: Math.round(r.ring * 10) / 10, clean: r.clean, sung: r.sung }); }
  // a: {sec, section, play}. -> Promise(json): what the cut is, and it plays if asked
  S.cutListen = function (a, end) { var st = this; if (st.mode !== 'idle') st.stop(); A.unlock(); return cutOf(st, a).then(function (r) { sound([{ ch: r.ch, sr: r.sr }], Number(a.sec), { end: end }); return info(st, a, r); }, function (e) { st.setStatus('', ''); return JSON.stringify({ ok: false, error: 'The cut could not be made: ' + e.message }); }); };
  // a: {sec, section, format, kbps, target, ceil, noDownload}. -> Promise(json | file)
  S.cutExport = function (a) {
    var st = this, mp3 = a.format === 'mp3'; quiet();
    return cutOf(st, a).then(function (r) {
      return st.makeFile([r.ch[0].slice(), r.ch[1].slice()], r.sr, a).then(function (f) {
        var name = U.safeName(st.doc.title) + '-' + a.sec + 's' + (mp3 ? '.mp3' : '.wav'); st.keepPrint(f.blob, name); if (!a.noDownload) { U.download(f.blob, name); if (st.editable) st.markDone('out'); }
        st.setStatus(st.fileLine(f, mp3, Number(a.sec)) + (mp3 ? ' An MP3 always carries a few hundredths of a second of silence; the WAV is exact.' : ' Exactly ' + a.sec + ' seconds.'), 'ok');
        return a.noDownload ? { file: f, cut: r } : JSON.stringify({ ok: true });
      });
    }).catch(function (e) { st.setStatus('The cut could not be made: ' + e.message, 'error'); return JSON.stringify({ ok: false, error: e.message }); });
  };

  // ------------------------------------------------------------------ Sing with me: a harmony line to follow
  // a: {section or '', kind: third | sixth | fifth | below}: worked out from what you sang there, else from the song's tune
  CMD.guide = function (a) {
    var st = this, d = st.doc, from = a.section ? st.sectionStart(a.section) : 0, sec = d.sections.filter(function (s) { return s.id === a.section; })[0], to = sec ? from + sec.bars * 4 : st.len(), spb = 60 / d.bpm, notes = [], name = '';
    d.clips.forEach(function (c) {
      var t = st.takes[c.take]; if (!t || !t.samples || c.gain === 0 || c.start >= to || c.start + c.len <= from) return;
      V.humToNotes(t.samples, t.sr, { bpm: d.bpm, start: c.offset || 0, grid: 0.25, snap: true, key: d.key, scale: d.scale }).notes.forEach(function (n) { var b = c.start + n.t; if (n.t < c.len && b >= from && b < to) notes.push({ t: b, d: Math.min(n.d, to - b), p: n.p }); });
    });
    if (notes.length > 3) name = 'what you sang';
    else {
      notes = []; var tr = null; ['melody', 'guide', 'lead', 'hook'].forEach(function (r) { if (!tr) tr = d.tracks.filter(function (t) { return t.role === r && t.kind === 'notes' && A.trackEvents(d, t).some(function (e) { return e.beat >= from && e.beat < to; }); })[0] || null; });
      if (!tr) return { ok: false, error: 'There is no tune in that part to make a harmony to. Record or hum one first.' };
      A.trackEvents(d, tr).forEach(function (e) { if (e.beat >= from && e.beat < to) notes.push({ t: e.beat, d: Math.min(e.dur, to - e.beat), p: e.midi }); }); name = 'the ' + tr.name + ' part';
    }
    notes.sort(function (x, y) { return x.t - y.t || y.p - x.p; }); notes = notes.filter(function (n, i) { return !i || n.t > notes[i - 1].t + 0.01; }).slice(0, 400);
    var line = D.harmonyLine(notes, a.kind, d.key, d.scale), ps = line.map(function (n) { return n.p; }).sort(function (x, y) { return x - y; }), sh = Math.round((62 - ps[Math.floor(ps.length / 2)]) / 12) * 12;
    return { ok: true, name: name, notes: line.map(function (n, i) { var nx = line[i + 1]; return { t: Math.round(n.t * 1000) / 1000, d: Math.round(Math.max(0.1, Math.min(n.d, nx ? nx.t - n.t : 64)) * 1000) / 1000, p: clampP(n.p + sh) }; }) };
  };
  function clampP(p) { while (p > 84) p -= 12; while (p < 40) p += 12; return p; }
  // the friend's page: the line scrolls by and a soft flute plays it, until it is switched off
  S.followLine = function (canvas, notes) {
    var st = this, t = { id: 'tguide', kind: 'notes', role: 'guide', color: 5, inst: 'flute', name: 'The line to sing', vol: 0.55, pan: 0, mute: false, solo: false, oct: 0, fx: HB.blankFx('melody') };
    st.doc.tracks.push(t); st.doc.patterns.pguide = { kind: 'notes', len: st.len(), notes: notes.map(function (n) { return { t: n.t, d: n.d, p: n.p, v: 0.8 }; }), name: 'The line to sing' }; st.doc.clips.push({ id: 'cguide', track: 'tguide', start: 0, len: st.len(), pat: 'pguide' });
    var ps = notes.map(function (n) { return n.p; }), lo = Math.min.apply(null, ps) - 2, hi = Math.max.apply(null, ps) + 2, W = 10, last = -1;
    var v = { draw: function () { last = -1; v.tick(); }, tick: function () {
      var b = st.position(); if (Math.abs(b - last) < 0.02) return; last = b; var w = canvas.clientWidth || 320, h = canvas.clientHeight || 130, c = dpr(canvas, w, h), a = b - 2, x = function (t) { return (t - a) / W * w; }, rh = h / (hi - lo);
      c.fillStyle = css('--c-surface', '#fff'); c.fillRect(0, 0, w, h); c.strokeStyle = css('--c-line', '#ccc');
      for (var q = Math.ceil(a); q < a + W; q++) { c.globalAlpha = q % 4 === 0 ? 1 : 0.4; c.beginPath(); c.moveTo(x(q), 0); c.lineTo(x(q), h); c.stroke(); } c.globalAlpha = 1;
      var any = false; notes.forEach(function (n) {
        if (n.t > a + W || n.t + n.d < a) return; any = true; var on = b >= n.t && b < n.t + n.d, y = (hi - n.p) * rh - 9; c.fillStyle = on ? css('--c-sun', '#cf0') : css('--c-brand-fill', '#0cf'); c.beginPath(); if (c.roundRect) c.roundRect(x(n.t) + 1, y, Math.max(8, n.d / W * w - 3), 18, 5); else c.rect(x(n.t) + 1, y, Math.max(8, n.d / W * w - 3), 18); c.fill();
        if (n.d / W * w > 26) { c.fillStyle = '#0b1020'; c.font = '700 12px ' + css('--font-body', 'sans-serif'); c.fillText(T.name(n.p), x(n.t) + 6, y + 13); }
      });
      if (!any) { c.fillStyle = css('--c-muted', '#555'); c.font = '600 14px ' + css('--font-body', 'sans-serif'); c.fillText(notes[0].t > b ? 'The line starts in ' + Math.ceil((notes[0].t - b) / 4) + (Math.ceil((notes[0].t - b) / 4) === 1 ? ' bar' : ' bars') : 'The line is over', x(b) + 12, h / 2); }
      c.strokeStyle = css('--c-rec', '#d6143a'); c.lineWidth = 2.5; c.beginPath(); c.moveTo(x(b), 0); c.lineTo(x(b), h); c.stroke();
    } };
    st.views.push(v); v.draw(); st.changed(false);
  };
  CMD.hearline = function (a) { var t = this.track('tguide'); if (t) { t.mute = !a.on; A.update(this.doc); this.changed(false); } };

  // ------------------------------------------------------------------ the finished file's fingerprint (never leaves this device)
  HB.fingerprint = function (blob) {
    if (!root.crypto || !root.crypto.subtle) return Promise.reject(new Error('This browser can\'t work out a fingerprint here.')); if (blob.size > 5e8) return Promise.reject(new Error('That file is over 500 MB.'));
    return blob.arrayBuffer().then(function (ab) { return root.crypto.subtle.digest('SHA-256', ab); }).then(function (h) { return [].map.call(new Uint8Array(h), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); });
  };
  HB.pickPrint = function () {   // choose a file -> Promise('' | json {name, size, sha})
    return new Promise(function (res, rej) { var i = document.createElement('input'); i.type = 'file'; i.accept = 'audio/*,video/*,.wav,.mp3,.mid'; i.addEventListener('cancel', function () { res(''); }); i.onchange = function () { var f = i.files[0]; if (!f) { res(''); return; } HB.fingerprint(f).then(function (s) { res(JSON.stringify({ name: f.name, size: f.size, sha: s })); }, rej); }; i.click(); });
  };
  S.keepPrint = function (blob, name) { var st = this; return HB.fingerprint(blob).then(function (s) { st.lastFile = { name: name, size: blob.size, sha: s }; }, function (e) { console.warn('fingerprint', e); }); };
  CMD.lastfile = function () { return this.lastFile || { sha: '' }; };

  // ------------------------------------------------------------------ clean-up: hear it without, and what it did
  CMD.rawvoice = function () { this.rawVoice = !this.rawVoice; this.voiceChanged(); this.changed(false); };
  CMD.cleaninfo = function () {
    var st = this, tr = st.selTrack(), v = tr && tr.voice, best = null; if (!v || !(v.clean || v.even)) return { on: false };
    st.doc.clips.forEach(function (c) { var t = st.takes[c.take]; if (c.track === tr.id && t && t.samples && (!best || t.samples.length > best.samples.length)) best = t; }); if (!best) return { on: true, empty: true };
    var raw = st.rawVoice; st.rawVoice = false; var a = D.roomLevel(best.samples, best.sr), b = D.roomLevel(st.cleaned(best, v), best.sr); st.rawVoice = raw;
    return { on: true, room: Math.round((a.room - a.voice) - (b.room - b.voice)) };
  };
})(window);
