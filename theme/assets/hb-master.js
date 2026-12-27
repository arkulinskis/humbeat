/* hb-master.js: the last step of an export, outside the page's own thread (hb-export-worker.js) so the studio never stutters.
   HB_MASTER.loudness(channels, sr)        integrated loudness in LUFS (ITU-R BS.1770: K-weighting, two gates)
   HB_MASTER.truePeak(channels, sr)        the highest point between the samples too (8x oversampled, BS.1770 annex 2)
   HB_MASTER.master(channels, sr, target, ceil)  gain to the target loudness, true peaks held under ceil (dBTP) by a look-ahead limiter
   HB_MASTER.wav24 / wav16 / mp3           files; mp3 uses lamejs (LGPL, hb-lame.min.js, unmodified) */
(function (root) {
  'use strict';
  var M = root.HB_MASTER = {};
  function biquad(x, b0, b1, b2, a1, a2) {
    var y = new Float32Array(x.length), x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (var i = 0; i < x.length; i++) { var v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    return y;
  }
  function kWeight(x, sr) {  // the standard's two filters, worked out for any sample rate
    var f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan(Math.PI * f0 / sr), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416), a0 = 1 + K / Q + K * K;
    x = biquad(x, (Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
    f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / sr); a0 = 1 + K / Q + K * K;
    return biquad(x, 1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0);
  }
  M.loudness = function (ch, sr) {
    var k = ch.map(function (c) { return kWeight(c, sr); }), blk = Math.round(sr * 0.4), hop = Math.round(sr * 0.1), p = [];
    for (var s = 0; s + blk <= ch[0].length; s += hop) { var e = 0; k.forEach(function (c) { for (var i = s; i < s + blk; i++) e += c[i] * c[i]; }); p.push(e / blk); }
    var L = function (z) { return -0.691 + 10 * Math.log10(z); }, mean = function (a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; };
    p = p.filter(function (z) { return z > 0 && L(z) > -70; }); if (!p.length) return -Infinity;
    var gate = L(mean(p)) - 10; p = p.filter(function (z) { return L(z) > gate; });
    return L(mean(p));
  };
  M.peak = function (ch) { var pk = 0; ch.forEach(function (c) { for (var i = 0; i < c.length; i++) { var a = Math.abs(c[i]); if (a > pk) pk = a; } }); return pk; };
  // seven points between every two samples, from a 32-tap windowed sinc
  var TAPS = 32, PH = [1, 2, 3, 4, 5, 6, 7].map(function (k) { return k / 8; }).map(function (f) {
    var h = [], s = 0; for (var k = 0; k < TAPS; k++) { var d = k - (TAPS / 2 - 1) - f, w = 0.5 + 0.5 * Math.cos(Math.PI * d / (TAPS / 2 + 0.25)), v = Math.abs(d) < 1e-9 ? 1 : Math.sin(Math.PI * d) / (Math.PI * d); h.push(v * w); s += v * w; }
    return h.map(function (v) { return v / s; });
  });
  function between(c, i) {   // the highest of the points after sample i
    var m = 0; for (var p = 0; p < PH.length; p++) { var s = 0, h = PH[p]; for (var k = 0; k < TAPS; k++) { var j = i + k - (TAPS / 2 - 1); if (j >= 0 && j < c.length) s += c[j] * h[k]; } s = Math.abs(s); if (s > m) m = s; } return m;
  }
  M.truePeak = function (ch) {
    var pk = M.peak(ch), near = pk * 0.55, best = pk;   // a point between samples can't tower over neighbours that are this low
    ch.forEach(function (c) { for (var i = 0; i < c.length - 1; i++) if (Math.abs(c[i]) > near || Math.abs(c[i + 1]) > near) { var v = between(c, i); if (v > best) best = v; } });
    return best;
  };
  function limit(ch, sr, ceil) {  // 5 ms look-ahead, 80 ms release, same gain on both sides
    var n = ch[0].length, look = Math.round(sr * 0.005), rel = Math.exp(-1 / (sr * 0.08)), need = new Float32Array(n), i, j;
    for (i = 0; i < n; i++) need[i] = 1;
    for (j = 0; j < ch.length; j++) for (i = 0; i < n; i++) {
      var a = Math.abs(ch[j][i]); if (a > ceil && ceil / a < need[i]) need[i] = ceil / a;
      if (i + 1 < n && (a > ceil * 0.55 || Math.abs(ch[j][i + 1]) > ceil * 0.55)) { var q = between(ch[j], i); if (q > ceil) { q = ceil / q; if (q < need[i]) need[i] = q; if (q < need[i + 1]) need[i + 1] = q; } }
    }
    // sliding minimum of the gain needed over the next `look` samples, then a moving average of it: reaches every peak in time
    var min = new Float32Array(n), dq = new Int32Array(n), h = 0, t = 0;
    for (i = n - 1; i >= 0; i--) { while (t > h && need[dq[t - 1]] >= need[i]) t--; dq[t++] = i; while (dq[h] > i + look) h++; min[i] = need[dq[h]]; }
    var g = 1; for (i = 0; i < n; i++) { g = Math.min(min[i], 1 - (1 - g) * rel); min[i] = g; }
    var sum = 0, out = ch.map(function () { return new Float32Array(n); });
    for (i = 0; i < n; i++) { sum += min[i]; if (i >= look) sum -= min[i - look]; var gg = Math.min(sum / Math.min(i + 1, look), need[i]); for (j = 0; j < ch.length; j++) out[j][i] = ch[j][i] * gg; }
    return out;
  }
  M.master = function (ch, sr, target, top) {
    var ceil = Math.pow(10, ((top === undefined ? -1 : top) - 0.05) / 20), before = M.loudness(ch, sr); if (!isFinite(before)) return { ch: ch, before: before, after: before };
    var out = ch, now = before;
    for (var pass = 0; pass < 3; pass++) {  // limiting takes a little loudness away: correct for it twice
      var gain = Math.min(8, Math.pow(10, (target - now) / 20));
      out = limit(out.map(function (c) { var o = new Float32Array(c.length); for (var i = 0; i < c.length; i++) o[i] = c[i] * gain; return o; }), sr, ceil);
      now = M.loudness(out, sr); if (Math.abs(now - target) < 0.3) break;
    }
    var tp = M.truePeak(out); if (tp > ceil * 1.005) { out = out.map(function (c) { return c.map(function (v) { return v * ceil / tp; }); }); now = M.loudness(out, sr); }
    return { ch: out, before: before, after: now };
  };
  function wav(ch, sr, bits) {
    var n = ch[0].length, by = bits / 8, size = n * ch.length * by, v = new DataView(new ArrayBuffer(44 + size)), p = 44, str = function (o, s) { for (var i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); v.setUint32(4, 36 + size, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch.length, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * ch.length * by, true); v.setUint16(32, ch.length * by, true); v.setUint16(34, bits, true); str(36, 'data'); v.setUint32(40, size, true);
    for (var i = 0; i < n; i++) for (var c = 0; c < ch.length; c++) {
      var s = Math.max(-1, Math.min(1, ch[c][i]));
      if (bits === 24) { var q = Math.round(s * 8388607); v.setUint8(p, q & 255); v.setUint8(p + 1, (q >> 8) & 255); v.setUint8(p + 2, (q >> 16) & 255); p += 3; }
      else { v.setInt16(p, s < 0 ? s * 0x8000 : s * 0x7fff, true); p += 2; }
    }
    return v.buffer;
  }
  M.wav16 = function (ch, sr) { return wav(ch, sr, 16); };
  M.wav24 = function (ch, sr) { return wav(ch, sr, 24); };
  M.mp3 = function (ch, sr, kbps, lame, tick) {
    var enc = new lame.Mp3Encoder(2, sr, kbps), n = ch[0].length, B = 1152, parts = [], total = 0, conv = function (c, i) {
      var len = Math.min(B, n - i), o = new Int16Array(len); for (var k = 0; k < len; k++) { var s = Math.max(-1, Math.min(1, c[i + k])); o[k] = s < 0 ? s * 0x8000 : s * 0x7fff; } return o; };
    for (var i = 0; i < n; i += B) {
      var b = enc.encodeBuffer(conv(ch[0], i), conv(ch[1] || ch[0], i)); if (b.length) { parts.push(new Uint8Array(b)); total += b.length; }
      if (tick && (i / B) % 400 === 0) tick(i / n);
    }
    var e = enc.flush(); if (e.length) { parts.push(new Uint8Array(e)); total += e.length; }
    var out = new Uint8Array(total), p = 0; parts.forEach(function (x) { out.set(x, p); p += x.length; });
    return out.buffer;
  };
})(typeof self !== 'undefined' ? self : globalThis);
