/* hb-dsp.js: the listening and arranging maths behind the round-2 tools (window.HB.dsp), no page and no sound output here,
   so tools/testing/dsp_test.js measures it in Node.
     D.doubts       which hummed notes were guessed, and why
     D.clean        room noise down, volume evened out (a copy: the recording itself is never changed)
     D.onsets ...   taps on a table -> kick, snare, hat
     D.arrange      sections as blocks: any order, copies, and every clip (recordings too) goes with its section
     D.reel*        a cut of exact length that ends on a real last chord, and never inside a word if there is a pause
     D.beatmap      the song's beats moved onto the cuts of a video
     D.daily        the same starter loop for everybody on one date
     D.harmonyLine  a second voice to follow, inside the key */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {}, T = HB.theory, D = HB.dsp = {};
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function median(a) { if (!a.length) return 0; var s = Array.prototype.slice.call(a).sort(function (x, y) { return x - y; }); return s[Math.floor(s.length / 2)]; }
  function pct(a, p) { if (!a.length) return 0; var s = Array.prototype.slice.call(a).sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; }

  // ------------------------------------------------------------------ hum: which notes were guessed
  D.WHY = { weak: 'The pitch was unclear here', between: 'You sang between two notes', octave: 'It jumps about an octave from the notes around it', short: 'Very short, it may be a breath or a slide', key: 'You sang another note, the key moved it' };
  // notes [{raw, p, conf, sec, ...}] from humToNotes(detail) get why: [reason, ...]
  D.doubts = function (notes) {
    notes.forEach(function (n, i) {
      var why = [], a = notes[i - 1], b = notes[i + 1], off = Math.abs(n.raw - Math.round(n.raw)), jump = function (x) { return x ? n.raw - x.raw : 0; };
      if (n.conf < 0.86 || n.spread > 0.9) why.push('weak');
      if (off > 0.33) why.push('between');
      if (a || b) { var ja = jump(a), jb = jump(b), one = !a || !b; if ((Math.abs(ja) > 9.5 || !a) && (Math.abs(jb) > 9.5 || !b) && (one || ja * jb > 0)) why.push('octave'); }
      if (n.sec < 0.13) why.push('short');
      if (n.moved) why.push('key');
      n.why = why;
    });
    return notes;
  };

  // ------------------------------------------------------------------ a small FFT (n = power of two), in place
  var TW = {};
  D.fft = function (re, im) {
    var n = re.length, i, j, k, t, bit;
    for (i = 1, j = 0; i < n; i++) { for (bit = n >> 1; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    var w = TW[n]; if (!w) { w = TW[n] = { c: new Float64Array(n / 2), s: new Float64Array(n / 2) }; for (i = 0; i < n / 2; i++) { w.c[i] = Math.cos(2 * Math.PI * i / n); w.s[i] = -Math.sin(2 * Math.PI * i / n); } }
    for (var len = 2; len <= n; len <<= 1) {
      var h = len >> 1, st = n / len;
      for (i = 0; i < n; i += len) for (k = 0; k < h; k++) {
        var c = w.c[k * st], s = w.s[k * st], a = i + k, b = a + h, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  };

  // ------------------------------------------------------------------ vocal clean-up
  // noise 0..1: how far the room goes down (up to 20 dB); even 0..1: how much loud and quiet phrases meet.
  D.clean = function (x, sr, o) {
    o = o || {}; var out = x;
    if (o.noise > 0) out = denoise(out, sr, clamp(o.noise, 0, 1));
    if (o.even > 0) out = level(out, sr, clamp(o.even, 0, 1));
    return out;
  };
  function denoise(x, sr, amt) {
    var N = 1024, H = 256, B = N / 2 + 1, F = Math.ceil((x.length + N) / H), out = new Float32Array(x.length), win = new Float32Array(N), i, f, k;
    for (i = 0; i < N; i++) win[i] = Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
    var re = new Float64Array(N), im = new Float64Array(N);
    function frame(f) { var p = f * H - N + H; for (var i = 0; i < N; i++) { re[i] = (p + i >= 0 && p + i < x.length ? x[p + i] : 0) * win[i]; im[i] = 0; } D.fft(re, im); return p; }
    // the room alone: the quietest frames that have any sound at all
    var en = new Float64Array(F), list = [];
    for (f = 0; f < F; f++) { var p = f * H - N + H, e = 0; for (i = 0; i < N; i++) { var v = p + i >= 0 && p + i < x.length ? x[p + i] : 0; e += v * v; } en[f] = e / N; if (p >= 0 && p + N <= x.length && en[f] > 1e-10) list.push(en[f]); }
    if (list.length < 20) return x;
    var lim = pct(list, 0.08), loud = pct(list, 0.8), sep = 10 * Math.log10(loud / Math.max(lim, 1e-12)), noise = new Float64Array(B), cnt = 0;
    for (f = 0; f < F; f++) if (en[f] > 1e-10 && en[f] <= lim * 1.02 && f * H - N + H >= 0 && f * H + H <= x.length) { frame(f); for (k = 0; k < B; k++) noise[k] += re[k] * re[k] + im[k] * im[k]; cnt++; }
    if (!cnt) return x;
    var trust = clamp((sep - 4) / 10, 0.1, 1);   // no real pause in the take: there is no clean picture of the room, so do less
    for (k = 0; k < B; k++) noise[k] = Math.max(1e-12, noise[k] / cnt * 1.15 * trust);
    var floor = Math.pow(10, -(6 + 14 * amt) / 20), prev = new Float64Array(B).fill(1), pg = new Float64Array(B).fill(1), G = new Float64Array(B);
    for (f = 0; f < F; f++) {
      var pos = frame(f);
      for (k = 0; k < B; k++) { var post = (re[k] * re[k] + im[k] * im[k]) / noise[k], xi = 0.95 * pg[k] * pg[k] * prev[k] + 0.05 * Math.max(0, post - 1); prev[k] = post; G[k] = Math.max(floor, xi / (1 + xi)); }
      for (k = 0; k < B; k++) {
        pg[k] = G[k]; var g = (G[Math.max(0, k - 1)] + 2 * G[k] + G[Math.min(B - 1, k + 1)]) / 4;
        re[k] *= g; im[k] *= g; if (k > 0 && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; }
      }
      for (k = 0; k < N; k++) im[k] = -im[k]; D.fft(re, im);   // inverse
      for (i = 0; i < N; i++) if (pos + i >= 0 && pos + i < out.length) out[pos + i] += re[i] / N * win[i] / 2;
    }
    return out;
  }
  function frames(x, sr, sec) { var h = Math.round(sr * sec), n = Math.ceil(x.length / h), r = new Float32Array(n); for (var f = 0; f < n; f++) { var e = 0, m = Math.min(h, x.length - f * h); for (var i = 0; i < m; i++) { var v = x[f * h + i]; e += v * v; } r[f] = Math.sqrt(e / Math.max(1, m)); } return { r: r, h: h, n: n }; }
  function level(x, sr, amt) {
    var fr = frames(x, sr, 0.02), r = fr.r, n = fr.n, pk = pct(r, 0.98), gate = Math.max(pk * 0.09, Math.min(pk * 0.25, pct(r, 0.08) * 2.5)), on = new Uint8Array(n), L = new Float32Array(n), i, j;
    for (i = 0; i < n; i++) on[i] = r[i] > gate ? 1 : 0;
    var act = [];
    for (i = 0; i < n; i++) { if (!on[i]) continue; var e = 0, w = 0; for (j = Math.max(0, i - 20); j <= Math.min(n - 1, i + 20); j++) if (on[j]) { e += r[j] * r[j]; w++; } L[i] = 10 * Math.log10(e / w); act.push(L[i]); }
    if (act.length < 10) return x;
    var goal = median(act), g = new Float32Array(n), last = -1;
    for (i = 0; i < n; i++) if (on[i]) {
      g[i] = clamp((goal - L[i]) * amt * 0.85, -10, 10);
      for (j = last + 1; j < i; j++) { var a = last < 0 ? g[i] : g[last], t = last < 0 ? 1 : (j - last) / (i - last); g[j] = Math.min(2, a + (g[i] - a) * t); }   // a pause is never lifted: no breathing room noise
      last = i;
    }
    for (j = last + 1; j < n; j++) g[j] = Math.min(2, last < 0 ? 0 : g[last]);
    for (var pass = 0; pass < 2; pass++) { var s = new Float32Array(n), W = 6; for (i = 0; i < n; i++) { var q = 0, c = 0; for (j = Math.max(0, i - W); j <= Math.min(n - 1, i + W); j++) { q += g[j]; c++; } s[i] = q / c; } g = s; }
    var out = new Float32Array(x.length), top = 0;
    for (i = 0; i < x.length; i++) { var pos = i / fr.h - 0.5, k = Math.floor(pos), fr2 = pos - k, g0 = g[clamp(k, 0, n - 1)], g1 = g[clamp(k + 1, 0, n - 1)]; out[i] = x[i] * Math.pow(10, (g0 + (g1 - g0) * fr2) / 20); top = Math.max(top, Math.abs(out[i])); }
    if (top > 0.97) for (i = 0; i < out.length; i++) out[i] *= 0.97 / top;
    return out;
  }
  // how loud the pauses and the singing are, for the before / after line: {voice, room} in dB
  D.roomLevel = function (x, sr) { var r = Array.prototype.filter.call(frames(x, sr, 0.03).r, function (v) { return v > 1e-6; }); if (!r.length) return { voice: -99, room: -99 }; return { voice: 20 * Math.log10(pct(r, 0.85)), room: 20 * Math.log10(pct(r, 0.06)) }; };

  // ------------------------------------------------------------------ taps -> drums
  // -> [{t (s), lvl (0..1), f: [numbers that describe the sound]}]
  D.onsets = function (x, sr) {
    var h = Math.max(1, Math.round(sr * 0.0025)), n = Math.floor(x.length / h), env = new Float32Array(n), hp = 0, px = 0, i, j, a = Math.exp(-2 * Math.PI * 60 / sr);
    for (i = 0; i < n; i++) { var e = 0; for (j = 0; j < h; j++) { var v = x[i * h + j]; hp = a * (hp + v - px); px = v; e += hp * hp; } env[i] = Math.sqrt(e / h); }
    var pk = 0; for (i = 0; i < n; i++) pk = Math.max(pk, env[i]);
    var floor = pct(env, 0.3), gate = Math.max(0.004, pk * 0.045, floor * 5), out = [], last = -999;
    for (i = 4; i < n - 2; i++) {
      if (i - last < 26) continue;   // 65 ms: nobody taps faster with one hand
      var before = 0; for (j = 1; j <= 8; j++) before = Math.max(before, env[Math.max(0, i - 1 - j)]);
      var top = Math.max(env[i], env[i + 1], env[Math.min(n - 1, i + 2)]);
      if (top > gate && env[i] > gate * 0.5 && top > before * 2.4) { var s = i * h; while (s > i * h - h * 2 && s > 0 && Math.abs(x[s - 1]) > top * 0.25) s--; out.push({ t: s / sr, lvl: 0, s: s }); last = i; }
    }
    out.forEach(function (o) {
      var N = 1024; while (N / sr < 0.03) N *= 2; var re = new Float64Array(N), im = new Float64Array(N), e1 = 0, e2 = 0, mx = 0, k;
      for (k = 0; k < N; k++) { var v = x[o.s + k] || 0; re[k] = v * (0.5 + 0.5 * Math.cos(Math.PI * k / N)); mx = Math.max(mx, Math.abs(v)); if (k < N / 4) e1 += v * v; }
      for (k = 0; k < N; k++) { var q = x[o.s + N + k] || 0; e2 += q * q; }
      D.fft(re, im);
      var edges = [0, 220, 500, 1000, 2000, 4000, 8000, 16000], b = [], tot = 0;
      for (k = 0; k < 7; k++) b.push(1e-9);
      for (k = 1; k < N / 2; k++) { var hz = k * sr / N, p = re[k] * re[k] + im[k] * im[k], z = 0; while (z < 6 && hz >= edges[z + 1]) z++; b[z] += p; tot += p; }
      o.f = b.map(function (v) { return 10 * Math.log10(v / (tot + 1e-9) + 1e-4); }); o.f.push(10 * Math.log10((e2 + 1e-9) / (e1 + 1e-9) + 1e-3)); o.f.push(10 * Math.log10(mx + 1e-4));
      o.lvl = mx; delete o.s;
    });
    var m = 0; out.forEach(function (o) { m = Math.max(m, o.lvl); }); out.forEach(function (o) { o.lvl = m ? o.lvl / m : 0; });
    return out;
  };
  var KINDS = ['kick', 'snare', 'hat'], FW = [1, 1, 1, 1, 1, 1, 1, 0.8, 0.7];
  function dist(f, c, sd) { var d = 0; for (var i = 0; i < f.length; i++) { var z = (f[i] - c[i]) / sd[i]; d += z * z * FW[i]; } return Math.sqrt(d / f.length); }
  // examples {kick: [onset..], snare: [...], hat: [...]} -> {c, sd, sure (0..1), mix: 'kick and hat sound alike' or ''}
  D.teach = function (ex) {
    var ks = KINDS.filter(function (k) { return ex[k] && ex[k].length; }), dim = 9, sd = [], i;
    var mean = function (l) { return l[0].f.map(function (_, i) { return l.reduce(function (a, o) { return a + o.f[i]; }, 0) / l.length; }); };
    var c = {}; ks.forEach(function (k) { c[k] = mean(ex[k]); });
    for (i = 0; i < dim; i++) { var s = 0, n = 0; ks.forEach(function (k) { ex[k].forEach(function (o) { s += Math.pow(o.f[i] - c[k][i], 2); n++; }); }); sd.push(Math.max(2.2, Math.sqrt(s / Math.max(1, n)))); }
    var good = 0, all = 0, bad = {};   // each example against a model made without it
    ks.forEach(function (k) { ex[k].forEach(function (o) { var best = '', bd = 1e9; ks.forEach(function (q) { var l = q === k ? ex[q].filter(function (y) { return y !== o; }) : ex[q]; if (!l.length) return; var d = dist(o.f, mean(l), sd); if (d < bd) { bd = d; best = q; } }); all++; if (best === k) good++; else bad[[k, best].sort().join(' and ')] = 1; }); });
    return { c: c, sd: sd, sure: all ? good / all : 0, mix: Object.keys(bad)[0] || '' };
  };
  D.sortTaps = function (on, model) {
    if (!model) model = guessModel(on);
    var ks = Object.keys(model.c);
    on.forEach(function (o) { var d = ks.map(function (k) { return [dist(o.f, model.c[k], model.sd), k]; }).sort(function (a, b) { return a[0] - b[0]; }); o.lane = d[0][1]; o.sure = d.length < 2 ? 1 : clamp((d[1][0] - d[0][0]) / (d[1][0] + 1e-6) * 2.5, 0, 1); });
    return on;
  };
  function guessModel(on) {   // nothing taught: up to three groups of sounds, the dullest is the kick, the brightest the hat
    var sd = []; for (var i = 0; i < 9; i++) sd.push(4);
    if (!on.length) return { c: { kick: new Array(9).fill(0) }, sd: sd };
    var cs = [on[0].f]; while (cs.length < 3) { var far = null, fd = 0; on.forEach(function (o) { var d = Math.min.apply(null, cs.map(function (c) { return dist(o.f, c, sd); })); if (d > fd) { fd = d; far = o; } }); if (!far || fd < 1.1) break; cs.push(far.f); }
    for (var r = 0; r < 8; r++) { var g = cs.map(function () { return []; }); on.forEach(function (o) { var b = 0, bd = 1e9; cs.forEach(function (c, k) { var d = dist(o.f, c, sd); if (d < bd) { bd = d; b = k; } }); g[b].push(o); }); cs = cs.map(function (c, k) { return g[k].length ? c.map(function (_, i) { return g[k].reduce(function (a, o) { return a + o.f[i]; }, 0) / g[k].length; }) : c; }); }
    var bright = function (c) { var s = 0, w = 0; for (var k = 0; k < 7; k++) { var p = Math.pow(10, c[k] / 10); s += p * k; w += p; } return s / w; };
    cs.sort(function (a, b) { return bright(a) - bright(b); });
    var c = {}; (cs.length === 1 ? ['kick'] : cs.length === 2 ? ['kick', 'snare'] : KINDS).forEach(function (k, i) { c[k] = cs[i]; });
    return { c: c, sd: sd };
  }
  // sorted taps (t = seconds in the recording) -> hits in beats. start: where beat 0 is; tidy 0..1 pulls towards the grid
  D.tapHits = function (on, o) {
    var spb = 60 / o.bpm, grid = o.grid || 0.25, tidy = o.tidy === undefined ? 1 : o.tidy, seen = {}, hits = [], move = 0;
    on.forEach(function (x) {
      var b = (x.t - (o.start || 0)) / spb, q = Math.round(b / grid) * grid; if (b < -grid / 2) return; if (q < 0) q = 0;
      move += Math.abs(q - b) * spb; var t = Math.max(0, b + (q - b) * tidy); t = Math.round(t * 1000) / 1000;
      var k = x.lane + '|' + Math.round(b / 0.1); if (seen[k]) return; seen[k] = 1;
      hits.push({ t: t, lane: x.lane, v: Math.round(clamp(0.35 + 0.65 * Math.pow(x.lvl, 0.6), 0.3, 1) * 100) / 100, sure: x.sure === undefined ? 1 : x.sure });
    });
    hits.sort(function (a, b) { return a.t - b.t; });
    var end = hits.length ? hits[hits.length - 1].t : 0;
    return { hits: hits, len: Math.max(4, Math.ceil((end + 0.01) / 4) * 4), off: hits.length ? move / hits.length * 1000 : 0 };
  };

  // ------------------------------------------------------------------ pauses in a voice
  // -> {on: Uint8Array per 10 ms, hop}: 1 while there is a voice (gaps shorter than 90 ms are closed)
  D.voiced = function (x, sr) {
    var fr = frames(x, sr, 0.01), r = fr.r, n = fr.n, top = pct(r, 0.97), gate = Math.max(0.004, top * 0.075, Math.min(top * 0.25, pct(r, 0.05) * 2.2)), on = new Uint8Array(n), i, j;
    for (i = 0; i < n; i++) on[i] = r[i] > gate ? 1 : 0;
    for (i = 1; i < n; i++) if (!on[i] && on[i - 1]) { j = i; while (j < n && !on[j]) j++; if (j < n && j - i < 9) for (; i < j; i++) on[i] = 1; i = j; }
    return { on: on, hop: 0.01, r: r };
  };
  function isOn(v, t) { var i = Math.round(t / v.hop); return i >= 0 && i < v.on.length && v.on[i]; }
  function pauseNear(v, t, back, fwd) {   // the nearest pause to t (s), or null
    for (var d = 0; d <= Math.max(back, fwd); d += v.hop) { if (d <= fwd && !isOn(v, t + d)) return t + d; if (d <= back && !isOn(v, t - d)) return t - d; }
    return null;
  }
  function dip(v, a, b) { var bi = Math.round(a / v.hop), best = 9; for (var i = Math.max(0, Math.round(a / v.hop)); i <= Math.min(v.r.length - 1, Math.round(b / v.hop)); i++) if (v.r[i] < best) { best = v.r[i]; bi = i; } return bi * v.hop; }
  // The part [off, off + dur] of a recording for a cut. softStart / softEnd: this cut made the edge (not the arrangement).
  // more: how much longer the voice may run at the end to finish its word. -> {off, late, dur, clean}
  D.voiceCut = function (v, off, dur, softStart, softEnd, more) {
    var a = off, b = off + dur, clean = true, p;
    if (softStart && isOn(v, a)) { p = pauseNear(v, a, 0, 1.2); if (p === null) { p = dip(v, a, a + 0.6); clean = false; } a = p; }
    if (softEnd && isOn(v, b)) { p = pauseNear(v, b, 0, more); if (p === null) p = pauseNear(v, b, 2.5, 0); if (p === null || p <= a) { p = dip(v, Math.max(a, b - 0.8), b + Math.max(0, more)); clean = false; } b = p + 0.03; }
    return { off: a, late: a - off, dur: Math.max(0, b - a), clean: clean };
  };

  // ------------------------------------------------------------------ sections as blocks
  // order: [{id: existing section id, copy: bool} | {add: section}] -> changes doc in place. voices(clip) -> D.voiced data or null.
  D.arrange = function (doc, order, voices) {
    var secs = {}, b = 0, list = [], loop = doc.loop, loopSec = null;
    doc.sections.forEach(function (s) { var x = { s: s, a: b, b: b + s.bars * 4, parts: [] }; secs[s.id] = x; list.push(x); if (loop && Math.abs(loop.a - x.a) < 0.01 && Math.abs(loop.b - x.b) < 0.01) loopSec = s.id; b = x.b; });
    var end = b, spb = 60 / doc.bpm, tail = [];
    doc.clips.forEach(function (c, ci) {
      var a = c.start, z = c.start + c.len, cuts = [a];
      list.forEach(function (x) {
        if (x.a <= a + 1e-6 || x.a >= z - 1e-6) return;
        var at = x.a;
        if (c.take) { var v = voices ? voices(c) : null; if (v) { var t = (c.offset || 0) + (at - a) * spb, p = pauseNear(v, t, spb, spb * 0.5); if (p !== null) at = a + (p - (c.offset || 0)) / spb; } }
        at = Math.round(at * 1000) / 1000; if (at > cuts[cuts.length - 1] + 0.1 && at < z - 0.1) cuts.push(at);
      });
      cuts.push(z);
      for (var i = 0; i < cuts.length - 1; i++) {
        var p0 = cuts[i], p1 = cuts[i + 1], home = null, best = 0;
        list.forEach(function (x) { var o = Math.min(p1, x.b) - Math.max(p0, x.a); if (o > best) { best = o; home = x; } });
        if (!home) { tail.push(c); return; }
        home.parts.push({ c: c, ci: ci, i: i, rel: p0 - home.a, into: p0 - a, len: p1 - p0 });
      }
    });
    var clips = [], used = {}, pos = 0, sections = [], open = {}, map = {};
    order.forEach(function (o) {
      if (o.add) { sections.push(o.add); pos += o.add.bars * 4; open = {}; return; }
      var x = secs[o.id]; if (!x) return;
      var s = o.copy ? Object.assign({}, x.s, { id: o.newId || HB.uid('s'), name: o.name || x.s.name }) : x.s, now = {};
      if (o.copy && doc.lyrics && doc.lyrics[x.s.id]) { doc.lyrics[s.id] = doc.lyrics[x.s.id]; if (doc.words_by && doc.words_by[x.s.id]) doc.words_by[s.id] = doc.words_by[x.s.id]; }
      x.parts.forEach(function (p) {
        var prev = open[p.ci], at = pos + p.rel;
        if (prev && prev.i === p.i - 1 && Math.abs(prev.c.start + prev.c.len - at) < 1e-6) { prev.c.len = r3(prev.c.len + p.len); now[p.ci] = { i: p.i, c: prev.c }; return; }  // still in one piece
        var c = Object.assign({}, p.c), len = p.len, into = p.into;
        if (at < 0) { into -= at; len += at; at = 0; } if (len <= 0.05) return;
        if (used[p.c.id]) c.id = HB.uid('c'); used[p.c.id] = 1;
        c.start = r3(at); c.len = r3(len);
        if (c.take) { if (into) c.offset = Math.round(((c.offset || 0) + into * spb) * 1000) / 1000; }
        else if (into && doc.patterns[c.pat]) c.pat = turned(doc, c.pat, into, map);
        clips.push(c); now[p.ci] = { i: p.i, c: c };
      });
      open = now; sections.push(s); pos += s.bars * 4;
      if (loopSec === x.s.id && !o.copy) doc.loop = { a: pos - s.bars * 4, b: pos };
    });
    clips.forEach(function (c) { if (c.start + c.len > pos) c.len = r3(pos - c.start); });
    clips = clips.filter(function (c) { return c.len > 0.05; });
    var rank = {}; doc.clips.forEach(function (c, i) { rank[c.id] = i; });   // the same order on disk when nothing moved
    clips.sort(function (a, b) { var x = rank[a.id], y = rank[b.id]; return (x === undefined ? 1e6 : x) - (y === undefined ? 1e6 : y); });
    if (loop && (!loopSec || !sections.some(function (s) { return s.id === loopSec; }))) { if (Math.abs(pos - end) > 0.01 || loopSec) doc.loop = null; }
    doc.clips = clips.concat(tail.filter(function (c) { return c.start < pos; })); doc.sections = sections;
    Object.keys(doc.lyrics || {}).forEach(function (k) { if (!sections.some(function (s) { return s.id === k; })) delete doc.lyrics[k]; });
    return doc;
  };
  function r3(v) { return Math.round(v * 1000) / 1000; }
  function turned(doc, pid, into, map) {   // the same part, starting `into` beats later
    var p = doc.patterns[pid], k = ((into % p.len) + p.len) % p.len; if (k < 1e-6 || p.len - k < 1e-6) return pid;
    var key = pid + '|' + r3(k); if (map[key]) return map[key];
    var q = HB.clone(p), id = HB.uid('p');
    (q.notes || q.hits).forEach(function (n) { n.t = r3((n.t - k + p.len) % p.len); });
    doc.patterns[id] = q; map[key] = id; return id;
  }

  // ------------------------------------------------------------------ a cut that ends like a song
  // How many beats fit before the last chord of a cut of `sec` seconds: it gets 1.6 to about 4 s to ring out.
  D.reelPlan = function (bpm, sec) {
    var spb = 60 / bpm, room = Math.min(1.6, sec * 0.15), beats = Math.max(4, Math.floor((sec - room) / spb / 4) * 4);
    if (sec - beats * spb > room + 2.4 && sec - (beats + 2) * spb >= room) beats += 2;
    return { beats: beats, hit: beats * spb, ring: sec - beats * spb };
  };
  // the song from beat `from`, `beats` long (running on from `from` again if the song is shorter), then one last chord.
  // -> {doc, voices: [{track, take, off, start (beat), dur (s), gain, softStart, softEnd}]}
  D.reelDoc = function (doc, from, beats, ringBeats) {
    var total = HB.Doc.lengthBeats(doc), out = HB.clone(doc), voices = [], spb = 60 / doc.bpm, at = 0, a = from, anySolo = doc.tracks.some(function (t) { return t.solo; });
    out.clips = []; out.patterns = {}; out.takes = {}; out.lyrics = {}; out.loop = null; out.progs = doc.progs;
    var byTrack = {}, secs = [];
    while (at < beats - 1e-6) {
      var z = Math.min(total, a + beats - at), len = z - a; if (len <= 0) break;
      doc.clips.forEach(function (c) {
        var lo = Math.max(a, c.start), hi = Math.min(z, c.start + c.len); if (hi <= lo + 1e-6) return;
        if (c.take) { voices.push({ track: c.track, take: c.take, off: (c.offset || 0) + (lo - c.start) * spb, start: at + lo - a, dur: (hi - lo) * spb, gain: c.gain === undefined ? 1 : c.gain, softStart: lo > c.start + 1e-6, softEnd: hi < c.start + c.len - 1e-6 }); return; }
        var p = doc.patterns[c.pat]; if (!p || !p.len) return;
        var l = byTrack[c.track] = byTrack[c.track] || [];
        for (var k = Math.floor((lo - c.start) / p.len) * p.len + c.start; k < hi; k += p.len) (p.notes || p.hits).forEach(function (n) {
          var t = k + n.t; if (t < lo - 1e-6 || t >= hi - 1e-6) return;
          var m = Object.assign({}, n, { t: r3(at + t - a) }); if (m.d) m.d = r3(Math.min(m.d, hi - t)); l.push(m);
        });
      });
      var b = 0; doc.sections.forEach(function (s) { var lo = Math.max(a, b), hi = Math.min(z, b + s.bars * 4); if (hi > lo) secs.push({ id: 'r' + secs.length, kind: s.kind, name: s.name, bars: (hi - lo) / 4, trans: hi === b + s.bars * 4 ? s.trans : 'none' }); b += s.bars * 4; });
      at += len; a = from; if (total - from < 4) a = 0;
    }
    if (secs.length) secs[secs.length - 1].trans = 'none';
    secs.push({ id: 'rend', kind: 'outro', name: 'End', bars: Math.ceil(ringBeats + 1) / 4, trans: 'none' }); out.sections = secs;
    var scale = doc.scale, key = doc.key, sung = voices.length > 0;
    out.tracks.forEach(function (t) {
      if (t.kind === 'voice') return;
      var l = byTrack[t.id] || [], quiet = t.mute || (anySolo && !t.solo) || !l.length; if (quiet) return;
      if (t.kind === 'drums') { l.push({ t: beats, lane: 'kick', v: 1 }, { t: beats, lane: 'crash', v: 0.8 }); }
      else {
        var ps = l.map(function (n) { return n.p; }), mid = median(ps), near = function (pc) { return Math.round((mid - pc) / 12) * 12 + pc; }, add = function (p, v) { l.push({ t: beats, d: r3(ringBeats), p: p, v: v }); };
        var tri = [T.degreeNote(key, scale, 1, 4), T.degreeNote(key, scale, 3, 4), T.degreeNote(key, scale, 5, 4)];
        var chordal = t.role === 'chords' || t.role === 'pad' || maxTogether(l) > 1;
        if (t.role === 'bass' || HB.inst && HB.inst(t.inst).cat === 'Bass') add(near(tri[0]), 0.95);
        else if (chordal) tri.forEach(function (p) { add(near(p), 0.8); });
        else if (!sung || t.role !== 'guide') { var lastP = l.length ? l.reduce(function (x, n) { return n.t > x.t ? n : x; }).p : mid, best = tri.map(function (p) { return Math.round((lastP - p) / 12) * 12 + p; }).sort(function (x, y) { return Math.abs(x - lastP) - Math.abs(y - lastP); })[0]; add(best, 0.7); }
      }
      var pid = 'pr' + t.id, L = beats + ringBeats + 1; out.patterns[pid] = t.kind === 'drums' ? { kind: 'drums', len: L, hits: l } : { kind: 'notes', len: L, notes: l };
      out.clips.push({ id: 'cr' + t.id, track: t.id, start: 0, len: L, pat: pid });
    });
    return { doc: out, voices: voices };
  };
  function maxTogether(l) { var c = {}, m = 0; l.forEach(function (n) { c[n.t] = (c[n.t] || 0) + 1; m = Math.max(m, c[n.t]); }); return m; }

  // ------------------------------------------------------------------ beats onto the cuts of a video
  // cuts: seconds; -> {points: [[beat, sec], ...] (first is [0, 0]), hits: [{t, beat, on, change}], at(beat) -> sec, least, most}
  D.beatmap = function (cuts, dur, bpm, limit) {
    var spb = 60 / bpm, lim = limit === undefined ? 0.06 : limit, cs = cuts.filter(function (c) { return c > 0.15 && c < dur - 0.3; }).sort(function (a, b) { return a - b; });
    var nodes = [[{ b: 0, t: 0, cost: 0, prev: null, r: 0, i: -1 }]], best = nodes[0][0];
    cs.forEach(function (t, i) {
      var here = {};
      nodes.forEach(function (layer, li) {
        layer.forEach(function (n) {
          var dt = t - n.t, lo = dt / spb * (1 - lim), hi = dt / spb * (1 + lim);
          for (var k = Math.ceil(lo * 2 - 1e-9); k <= hi * 2 + 1e-9; k++) {
            if (k < 1) continue; var beats = k / 2, b = n.b + beats, r = beats * spb / dt - 1, cls = b % 4 === 0 ? 0 : b % 2 === 0 ? 0.12 : b % 1 === 0 ? 0.3 : 0.75;
            var cost = n.cost + (i - n.i - 1) * 1.6 + cls + (lim ? 0.35 * Math.pow(r / lim, 2) + 0.12 * Math.abs(r - n.r) / lim : 0);
            if (!here[b] || cost < here[b].cost) here[b] = { b: b, t: t, cost: cost, prev: n, r: r, i: i };
          }
        });
      });
      nodes.push(Object.keys(here).map(function (k) { return here[k]; }));
    });
    var bc = cs.length * 1.6;
    nodes.forEach(function (l) { l.forEach(function (n) { var c = n.cost + (cs.length - 1 - n.i) * 1.6; if (c < bc - 1e-9) { bc = c; best = n; } }); });
    var pts = [], n = best; while (n) { pts.unshift([n.b, n.t]); n = n.prev; }
    var at = function (b) { for (var i = 1; i < pts.length; i++) if (b <= pts[i][0]) { var p = pts[i - 1], q = pts[i]; return p[1] + (b - p[0]) / (q[0] - p[0]) * (q[1] - p[1]); } var z = pts[pts.length - 1]; return z[1] + (b - z[0]) * spb; };
    var beatOf = function (t) { for (var i = 1; i < pts.length; i++) if (t <= pts[i][1]) { var p = pts[i - 1], q = pts[i]; return p[0] + (t - p[1]) / (q[1] - p[1]) * (q[0] - p[0]); } var z = pts[pts.length - 1]; return z[0] + (t - z[1]) / spb; };
    var ch = pts.slice(1).map(function (p, i) { return (spb * (p[0] - pts[i][0]) / (p[1] - pts[i][1]) - 1) * 100; });
    return { points: pts, at: at, beatOf: beatOf, least: Math.min.apply(null, ch.concat([0])), most: Math.max.apply(null, ch.concat([0])),
      hits: cs.map(function (t) { var on = pts.some(function (p) { return p[1] === t && p[0] > 0; }); return { t: t, beat: beatOf(t), on: on }; }) };
  };
  // where the last chord goes: on a late cut if there is one, else on the last strong beat that leaves time to ring out
  D.lastHit = function (map, dur) {
    for (var i = map.points.length - 1; i > 0; i--) { var r = dur - map.points[i][1]; if (r >= 1.1 && r <= 4.5 && map.points[i][0] % 1 === 0) return map.points[i][0]; }
    var b = Math.floor(map.beatOf(Math.max(0.1, dur - 1.3))); while (b > 4 && b % 2) b--; return Math.max(1, b);
  };

  // ------------------------------------------------------------------ a harmony to follow
  // notes [{t, d, p}], kind third | sixth | fifth | below -> the second voice, always inside the key
  D.harmonyLine = function (notes, kind, key, scale) {
    var st = T.steps(scale === 'chromatic' ? 'major' : scale), step = { third: 2, fifth: 4, sixth: 5, below: -2 }[kind] || 2;
    return notes.map(function (n) {
      var p = T.snap(n.p, key, scale === 'chromatic' ? 'major' : scale), rel = p - key, o = Math.floor(rel / 12), deg = st.indexOf(((rel % 12) + 12) % 12), di = deg + step, o2 = Math.floor(di / st.length);
      return { t: n.t, d: n.d, p: key + 12 * (o + o2) + st[((di % st.length) + st.length) % st.length], v: 0.7 };
    });
  };

  // ------------------------------------------------------------------ loop of the day
  var ASKS = ['Hum a tune that climbs at the end.', 'Sing one line about today, then sing it again softer.', 'Use only three notes.', 'Beatbox over it, then hum on top.', 'Start your tune on the second beat, not the first.', 'Sing "oh" and "ah" only. No words needed.',
    'Leave a whole bar empty in the middle.', 'Say something you ate today, in rhythm.', 'Answer yourself: one high line, one low line.', 'Hum the bass, not the tune.', 'Hold one long note over the whole last line.', 'Write four words and repeat them.', 'Sing it like a lullaby.', 'Sing it like you are late for the bus.',
    'Tap a beat on the table and add it.', 'Finish on the note you started on.', 'Whisper the first half, sing the second.', 'Make up a name and sing about them.', 'Clap where you would clap at a concert.', 'Sing the weather.', 'Two voices: record it twice.', 'Make the last word the longest.', 'Hum with your mouth closed, then open it.'];
  D.daily = function (date) {
    var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(date)); if (!m) return null;
    var day = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5), G = HB.GENRES, r = HB.rng(day * 7919 + 13);
    if (new Date(day * 864e5).toISOString().slice(0, 10) !== date) return null;
    // a new style every day: a fixed shuffle of all styles for each run of days
    var deal = function (round) { var o = G.map(function (g) { return g.id; }), rr = HB.rng(round * 31 + 5); for (var i = o.length - 1; i > 0; i--) { var j = Math.floor(rr() * (i + 1)), t = o[i]; o[i] = o[j]; o[j] = t; } return o; };
    var round = Math.floor(day / G.length), order = deal(round), eve = deal(round - 1); if (eve[eve.length - 1] === order[0] || deal(round - 2)[G.length - 1] === eve[0] && eve[0] === order[0]) order.push(order.shift());
    var g = HB.genre(order[((day % G.length) + G.length) % G.length]), key = Math.floor(r() * 12), seed = 1000 + Math.floor(r() * 90000), full = HB.Doc.fromRecipe(g.id, { seed: seed, key: key }), src = null, b = 0, at = 0;
    full.sections.forEach(function (s) { if (!src && (s.kind === 'chorus' || s.kind === 'drop')) { src = s; at = b; } b += s.bars * 4; }); if (!src) { src = full.sections[0]; at = 0; }
    var bars = 8, len = bars * 4, doc = full, keep = {};
    doc.clips = doc.clips.filter(function (c) { return c.start >= at && c.start < at + src.bars * 4 && c.pat; }).map(function (c) { keep[c.pat] = 1; c.start = r3(c.start - at); c.len = Math.min(len - c.start, c.start === 0 ? len : c.len); return c; }).filter(function (c) { return c.len > 0; });
    Object.keys(doc.patterns).forEach(function (k) { if (!keep[k]) delete doc.patterns[k]; });
    doc.sections = [{ id: 's1', kind: src.kind, name: 'Loop', bars: bars, trans: 'none' }]; doc.lyrics = {}; doc.title = 'Loop of ' + date; doc.daily = date;
    // the same ids everywhere, so two people really get the same document
    var ids = {}, n = 0, pats = {}; Object.keys(doc.patterns).forEach(function (k) { ids[k] = 'pd' + (++n); pats[ids[k]] = doc.patterns[k]; }); doc.patterns = pats; doc.clips.forEach(function (c, i) { c.id = 'cd' + (i + 1); c.pat = ids[c.pat]; });
    return { date: date, genre: g.id, name: g.name, bpm: doc.bpm, key: key, scale: doc.scale, ask: ASKS[Math.floor(r() * ASKS.length)], seconds: Math.round(len * 60 / doc.bpm), doc: doc };
  };
  D.today = function (back) { var d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (back || 0)); var p = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
})(typeof window !== 'undefined' ? window : globalThis);
