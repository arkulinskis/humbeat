/* hb-video.js: the song under a video, all on this device (window.HB.VideoFit). It finds the cuts in the clip, moves the
   song's beats onto them (HB.dsp.beatmap, a few percent faster or slower at most), and writes a new MP4 or MOV: the picture's own bytes are copied
   as they are, the song goes in as a new sound track, and the clip's old sound and its hidden details (place, phone) are
   overwritten with zeros. Nothing is uploaded. Python (Dialogs/VideoFit) owns the buttons and texts. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {}, A = HB.audio, D = HB.dsp, U = HB.util, MAX_S = 180, MAX_B = 1.5e9;

  // ------------------------------------------------------------------ MP4 / MOV boxes
  function str4(v, p) { return String.fromCharCode(v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2), v.getUint8(p + 3)); }
  function u64(v, p) { return v.getUint32(p) * 4294967296 + v.getUint32(p + 4); }
  function kids(v, a, z) {   // boxes between a and z -> [{type, at, size, head}]
    var out = []; while (a + 8 <= z) { var s = v.getUint32(a), h = 8; if (s === 1) { s = u64(v, a + 8); h = 16; } else if (s === 0) s = z - a; if (s < h || a + s > z) break; out.push({ type: str4(v, a + 4), at: a, size: s, head: h }); a += s; }
    return out;
  }
  function find(v, box, path) { var b = box; for (var i = 0; i < path.length; i++) { b = kids(v, b.at + b.head, b.at + b.size).filter(function (k) { return k.type === path[i]; })[0]; if (!b) return null; } return b; }
  function topBoxes(file) {
    var out = [], a = 0;
    return (function next() {
      if (a + 8 > file.size) return Promise.resolve(out);
      return file.slice(a, a + 16).arrayBuffer().then(function (ab) {
        var v = new DataView(ab), s = v.getUint32(0), h = 8; if (s === 1 && ab.byteLength >= 16) { s = u64(v, 8); h = 16; } else if (s === 0) s = file.size - a;
        if (s < h) throw new Error('This file is damaged, or not an MP4 or MOV.'); out.push({ type: str4(v, 4), at: a, size: Math.min(s, file.size - a), head: h }); a += s; if (out.length > 5000) throw new Error('This file is built in a way Humbeat can\'t change.'); return next();
      });
    })();
  }
  // what of the file is picture: -> {boxes, moov (DataView), vtrak, ranges [[from, to]], timescale, seconds}
  function readMovie(file) {
    return topBoxes(file).then(function (boxes) {
      var m = boxes.filter(function (b) { return b.type === 'moov'; })[0];
      if (!m || !boxes.some(function (b) { return b.type === 'mdat'; })) throw new Error('Humbeat can put the song under MP4 and MOV clips. This one is another kind: export the cut on its own and add it in your video app.');
      if (boxes.some(function (b) { return b.type === 'moof'; })) throw new Error('This MP4 was saved in pieces (a live recording). Save it again from your video app, then open it here.');
      return file.slice(m.at, m.at + m.size).arrayBuffer().then(function (ab) {
        var v = new DataView(ab), mv = kids(v, 0, ab.byteLength)[0], tr = kids(v, mv.at + mv.head, mv.at + mv.size).filter(function (k) { return k.type === 'trak'; });
        var vt = tr.filter(function (t) { var h = find(v, t, ['mdia', 'hdlr']); return h && str4(v, h.at + h.head + 8) === 'vide'; })[0]; if (!vt) throw new Error('There is no picture in this file.');
        var sb = find(v, vt, ['mdia', 'minf', 'stbl']), g = function (t) { return find(v, sb, [t]); }, sz = g('stsz'), sc = g('stsc'), co = g('stco'), c64 = g('co64'); if (!sz || !sc || !(co || c64)) throw new Error('This file is built in a way Humbeat can\'t change.');
        var p = sz.at + sz.head, one = v.getUint32(p + 4), n = v.getUint32(p + 8), size = function (i) { return one || v.getUint32(p + 12 + i * 4); };
        var q = sc.at + sc.head, ne = v.getUint32(q + 4), run = []; for (var i = 0; i < ne; i++) run.push([v.getUint32(q + 8 + i * 12), v.getUint32(q + 12 + i * 12)]);
        var o = (co || c64), w = o.at + o.head, nc = v.getUint32(w + 4), s = 0, r = 0, ranges = [];
        for (var c = 1; c <= nc; c++) { while (r + 1 < run.length && c >= run[r + 1][0]) r++; var off = co ? v.getUint32(w + 4 + c * 4) : u64(v, w + 8 + (c - 1) * 8), len = 0; for (var k = 0; k < run[r][1] && s < n; k++) len += size(s++); var last = ranges[ranges.length - 1]; if (last && last[1] === off) last[1] += len; else ranges.push([off, off + len]); }
        ranges.sort(function (a, b) { return a[0] - b[0]; });
        var mh = find(v, mv, ['mvhd']), v1 = v.getUint8(mh.at + mh.head) === 1, ts = v.getUint32(mh.at + mh.head + (v1 ? 20 : 12)), tk = find(v, vt, ['tkhd']), t1 = v.getUint8(tk.at + tk.head) === 1, dur = t1 ? u64(v, tk.at + tk.head + 28) : v.getUint32(tk.at + tk.head + 20);
        return { boxes: boxes, v: v, moov: mv, mvhd: mh, v1: v1, vtrak: vt, ranges: ranges, scale: ts, dur: dur, seconds: dur / ts, sound: tr.some(function (t) { var h = find(v, t, ['mdia', 'hdlr']); return h && str4(v, h.at + h.head + 8) === 'soun'; }) };
      });
    });
  }
  function cat(list) { var n = 0; list.forEach(function (x) { n += x.length; }); var o = new Uint8Array(n), p = 0; list.forEach(function (x) { o.set(x, p); p += x.length; }); return o; }
  function n32() { var o = new Uint8Array(arguments.length * 4), v = new DataView(o.buffer); for (var i = 0; i < arguments.length; i++) v.setUint32(i * 4, arguments[i]); return o; }
  function n16() { var o = new Uint8Array(arguments.length * 2), v = new DataView(o.buffer); for (var i = 0; i < arguments.length; i++) v.setUint16(i * 2, arguments[i]); return o; }
  function box(type) { var parts = [].slice.call(arguments, 1), body = cat(parts), h = n32(body.length + 8, 0); for (var i = 0; i < 4; i++) h[4 + i] = type.charCodeAt(i); return cat([h, body]); }
  function desc(tag, body) { var n = body.length; return cat([new Uint8Array([tag, 128 | n >> 21 & 127, 128 | n >> 14 & 127, 128 | n >> 7 & 127, n & 127]), body]); }
  function matrix() { return n32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000); }
  // the sound track: s = {frames: [Uint8Array], per: samples per frame, sr, delay: samples to skip, oti, asc}
  function soundTrak(id, s, at, ts, dur) {
    var media = s.frames.length * s.per, big = 0, tot = 0; s.frames.forEach(function (f) { big = Math.max(big, f.length); tot += f.length; }); var rate = Math.round(tot * 8 * s.sr / media);
    var es = desc(3, cat([new Uint8Array([0, 0, 0]), desc(4, cat([new Uint8Array([s.oti, 0x15, big >> 16 & 255, big >> 8 & 255, big & 255]), n32(rate, rate), s.asc ? desc(5, s.asc) : new Uint8Array(0)])), desc(6, new Uint8Array([2]))]));
    var mp4a = box('mp4a', new Uint8Array(6), n16(1), new Uint8Array(8), n16(2, 16, 0, 0, s.sr, 0), box('esds', n32(0), es));
    var stbl = box('stbl', box('stsd', n32(0, 1), mp4a), box('stts', n32(0, 1, s.frames.length, s.per)), box('stsc', n32(0, 1, 1, s.frames.length, 1)), box('stsz', cat([n32(0, 0, s.frames.length), cat(s.frames.map(function (f) { return n32(f.length); }))])), at > 4294967295 ? box('co64', n32(0, 1, Math.floor(at / 4294967296), at % 4294967296)) : box('stco', n32(0, 1, at)));
    var hdlr = box('hdlr', n32(0, 0), new Uint8Array([115, 111, 117, 110]), new Uint8Array(12), new Uint8Array([83, 111, 110, 103, 0]));
    var minf = box('minf', box('smhd', n32(0, 0)), box('dinf', box('dref', n32(0, 1), box('url ', n32(1)))), stbl);
    return box('trak', box('tkhd', n32(7, 0, 0, id, 0, dur, 0, 0), n16(0, 1, 0x0100, 0), matrix(), n32(0, 0)), box('edts', box('elst', n32(0, 1, dur, s.delay, 0x10000))), box('mdia', box('mdhd', n32(0, 0, 0, s.sr, media), n16(0x55c4, 0)), hdlr, minf));
  }
  function slim(v, b, drop) {   // a box without the named children (the place it was filmed, the phone it was filmed with)
    var parts = kids(v, b.at + b.head, b.at + b.size).filter(function (k) { return drop.indexOf(k.type) < 0; }).map(function (k) { return new Uint8Array(v.buffer, k.at, k.size).slice(); });
    return box.apply(null, [b.type].concat(parts));
  }
  function writeMovie(file, m, s) {
    var parts = [], zeros = {}, end = file.size, blank = function (n) { while (n > 0) { var k = Math.min(n, 1 << 20); if (!zeros[k]) zeros[k] = new Uint8Array(k); parts.push(zeros[k]); n -= k; } };
    m.boxes.forEach(function (b) {
      if (b.type === 'ftyp') { parts.push(file.slice(b.at, b.at + b.size)); return; }
      if (b.type !== 'mdat') { var h = new Uint8Array(b.head), hv = new DataView(h.buffer); if (b.head === 16) { hv.setUint32(0, 1); hv.setUint32(8, Math.floor(b.size / 4294967296)); hv.setUint32(12, b.size % 4294967296); } else hv.setUint32(0, b.size); h.set([102, 114, 101, 101], 4); parts.push(h); blank(b.size - b.head); return; }
      var p = b.at, z = b.at + b.size, hd = b.head, head = new Uint8Array(hd), v = new DataView(head.buffer); if (hd === 16) { v.setUint32(0, 1); v.setUint32(8, Math.floor(b.size / 4294967296)); v.setUint32(12, b.size % 4294967296); } else v.setUint32(0, b.size); head.set([109, 100, 97, 116], 4); parts.push(head); p += hd;
      m.ranges.forEach(function (r) { var a = Math.max(p, r[0]), e = Math.min(z, r[1]); if (e <= a) return; blank(a - p); parts.push(file.slice(a, e)); p = e; }); blank(z - p);
    });
    var size = 0; s.frames.forEach(function (f) { size += f.length; }); parts.push(n32(size + 8)); parts.push(new Uint8Array([109, 100, 97, 116])); s.frames.forEach(function (f) { parts.push(f); });
    var mh = new Uint8Array(m.v.buffer, m.mvhd.at, m.mvhd.size).slice(), hv = new DataView(mh.buffer), id = hv.getUint32(mh.length - 4) || 100; hv.setUint32(mh.length - 4, id + 1);
    if (m.v1) { hv.setUint32(m.mvhd.head + 24, 0); hv.setUint32(m.mvhd.head + 28, m.dur); } else hv.setUint32(m.mvhd.head + 16, m.dur);
    parts.push(box('moov', mh, slim(m.v, m.vtrak, ['udta', 'meta', 'tref']), soundTrak(id, s, end + 8, m.scale, m.dur)));
    return new Blob(parts, { type: /quicktime/.test(file.type) || /\.mov$/i.test(file.name) ? 'video/quicktime' : 'video/mp4' });
  }
  HB.movie = { read: readMovie, write: writeMovie };

  // ------------------------------------------------------------------ the song as AAC (or MP3 where the browser can't make AAC)
  var AAC = { codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, bitrate: 192000 }, primed = null;
  function aacFrames(ch) {
    return new Promise(function (res, rej) {
      var out = [], asc = null, enc = new root.AudioEncoder({ output: function (c, meta) { var b = new Uint8Array(c.byteLength); c.copyTo(b); out.push(b); if (meta && meta.decoderConfig && meta.decoderConfig.description && !asc) { var d = meta.decoderConfig.description; asc = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0)); } }, error: rej });
      enc.configure(AAC); var n = ch[0].length, B = 4410;
      for (var i = 0; i < n; i += B) { var m = Math.min(B, n - i), pl = new Float32Array(m * 2); pl.set(ch[0].subarray(i, i + m), 0); pl.set(ch[1].subarray(i, i + m), m); var ad = new root.AudioData({ format: 'f32-planar', sampleRate: 44100, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(i / 44100 * 1e6), data: pl }); enc.encode(ad); ad.close(); }
      enc.flush().then(function () { enc.close(); if (!out.length || !asc) rej(new Error('no AAC')); else res({ frames: out, asc: asc, per: 1024, sr: 44100, oti: 0x40 }); }, rej);
    });
  }
  function priming() {   // how many samples this browser's encoder puts in front: a click in, where does it come out?
    if (primed) return primed;
    var x = new Float32Array(30000); x[12000] = 0.9; x[12001] = -0.9;
    return (primed = aacFrames([x, x]).then(function (r) {
      return new Promise(function (res, rej) {
        var got = [], dec = new root.AudioDecoder({ output: function (d) { var a = new Float32Array(d.numberOfFrames); d.copyTo(a, { planeIndex: 0, format: 'f32-planar' }); got.push(a); d.close(); }, error: rej });
        dec.configure({ codec: 'mp4a.40.2', sampleRate: 44100, numberOfChannels: 2, description: r.asc });
        r.frames.forEach(function (f, i) { dec.decode(new root.EncodedAudioChunk({ type: 'key', timestamp: Math.round(i * 1024 / 44100 * 1e6), data: f })); });
        dec.flush().then(function () { var p = 0, m = 0, at = 0; got.forEach(function (a) { for (var i = 0; i < a.length; i++) if (Math.abs(a[i]) > m) { m = Math.abs(a[i]); at = p + i; } p += a.length; }); if (m < 0.05 || at < 11990) rej(new Error('AAC delay unclear')); else res(Math.round((at - 12000) / 8) * 8); }, rej);
      });
    }));
  }
  function canAac() { if (!root.AudioEncoder || !root.AudioDecoder) return Promise.resolve(false); return root.AudioEncoder.isConfigSupported(AAC).then(function (r) { return r.supported ? priming().then(function () { return true; }, function (e) { console.warn('aac', e); return false; }) : false; }, function () { return false; }); }
  function mp3Frames(ab) {
    var u = new Uint8Array(ab), p = 0, out = [], BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
    while (p + 4 < u.length) { if (u[p] !== 255 || (u[p + 1] & 0xe0) !== 0xe0) { p++; continue; } var len = Math.floor(144000 * BR[u[p + 2] >> 4] / 44100) + (u[p + 2] >> 1 & 1); out.push(u.slice(p, p + len)); p += len; }
    return { frames: out, per: 1152, sr: 44100, oti: 0x6b, asc: null, delay: 1105 };
  }
  // -> Promise({frames, ..., kind})
  function pack(st, ch, target) {
    return HB.encode(st, ch, 44100, { format: 'pcm', target: target || 0, ceil: -1.5 }).then(function (r) {
      var c = r.data;
      return canAac().then(function (ok) {
        if (ok) return aacFrames(c).then(function (s) { return priming().then(function (d) { s.delay = d; s.kind = 'AAC'; return s; }); });
        return HB.encode(st, c, 44100, { format: 'mp3', kbps: 256 }).then(function (m) { var s = mp3Frames(m.data); s.kind = 'MP3'; return s; });
      });
    });
  }

  // ------------------------------------------------------------------ the clip and its cuts
  HB.VideoFit = function (st, video, strip, on) {
    var F = this; F.st = st; F.v = video; F.cuts = []; F.sel = -1; F.map = null; F.on = on;
    F.tell = function (x) { on(JSON.stringify(x)); };
    F.pick = function () {   // the file chooser -> Promise(json)
      return new Promise(function (res) { var i = document.createElement('input'); i.type = 'file'; i.accept = 'video/mp4,video/quicktime,.mp4,.mov,.m4v'; i.addEventListener('cancel', function () { res(''); }); i.onchange = function () { if (!i.files[0]) res(''); else F.open(i.files[0]).then(res); }; i.click(); });
    };
    F.open = function (file) {
      F.stop(); F.file = null; F.map = null; F.cuts = []; F.draw();
      if (file.size > MAX_B) return Promise.resolve(JSON.stringify({ ok: false, error: 'That file is over 1.5 GB. Make a smaller copy first.' }));
      return readMovie(file).then(function (m) {
        F.m = m; if (F.url) URL.revokeObjectURL(F.url); F.url = URL.createObjectURL(file);
        return new Promise(function (res, rej) { video.onloadeddata = function () { res(); }; video.onerror = function () { rej(new Error('This browser can\'t show that clip (often: a phone video in HEVC). Save it as H.264, or try Safari or Chrome.')); }; video.muted = true; video.playsInline = true; video.src = F.url; video.load(); });
      }).then(function () {
        F.dur = F.m.seconds > 0 ? F.m.seconds : video.duration; if (F.dur < 3) throw new Error('That clip is shorter than 3 seconds, too short for a song to end in.');
        if (F.dur > MAX_S) throw new Error('That clip is ' + U.fmtTime(F.dur) + ' long. Humbeat fits songs to clips of up to 3 minutes.');
        F.file = file; return JSON.stringify({ ok: true, name: file.name, seconds: F.dur, sound: F.m.sound, mb: Math.round(file.size / 104857.6) / 10 });
      }).catch(function (e) { F.file = null; return JSON.stringify({ ok: false, error: e.message || String(e) }); });
    };
    var cv = document.createElement('canvas'); cv.width = 48; cv.height = 36; var cx = cv.getContext('2d', { willReadFrequently: true });
    function shot(t) {   // the picture at second t, small
      return new Promise(function (res, rej) {
        var done = function () { video.removeEventListener('seeked', done); clearTimeout(to); try { cx.drawImage(video, 0, 0, 48, 36); res(cx.getImageData(0, 0, 48, 36).data); } catch (e) { rej(e); } }, to = setTimeout(done, 3000);
        video.addEventListener('seeked', done); video.currentTime = Math.min(F.dur - 0.001, t);
      });
    }
    function diff(a, b) {   // colours moved (histogram) and picture changed (pixels), 0..1
      var s = 0, h = new Float32Array(96), n = 48 * 36; for (var i = 0; i < a.length; i += 4) for (var c = 0; c < 3; c++) { s += Math.abs(a[i + c] - b[i + c]); h[c * 32 + (a[i + c] >> 3)]++; h[c * 32 + (b[i + c] >> 3)]--; }
      var q = 0; for (i = 0; i < 96; i++) q += Math.abs(h[i]); return 0.5 * s / (n * 3 * 255) * 2.2 + 0.5 * q / (n * 6);
    }
    F.find = function () {   // -> Promise(json {ok, n})
      if (!F.file) return Promise.resolve('{}'); F.stop(); var job = F.job = {}, step = F.dur <= 40 ? 0.12 : F.dur <= 90 ? 0.2 : 0.3, ts = [], pics = []; for (var t = 0.02; t < F.dur - 0.02; t += step) ts.push(t);
      var i = 0, gone = function () { return F.job !== job; };
      return (function next() {
        if (gone()) return Promise.reject(new Error('stopped')); if (i >= ts.length) return Promise.resolve();
        return shot(ts[i]).then(function (p) { pics.push(p); i++; if (i % 8 === 0) F.tell({ step: Math.round(i / ts.length * 90) }); return next(); });
      })().then(function () {
        var d = []; for (var k = 1; k < pics.length; k++) d.push(diff(pics[k - 1], pics[k]));
        var todo = []; d.forEach(function (x, k) { var near = d.slice(Math.max(0, k - 5), k + 6).filter(function (_, j) { return j !== Math.min(k, 5); }).sort(function (a, b) { return a - b; }), mid = near[Math.floor(near.length / 2)] || 0; if (x > 0.07 && x > mid * 2.2 + 0.03) todo.push([ts[k], ts[k + 1], pics[k], pics[k + 1], x]); });
        var found = [], j = 0;
        return (function narrow() {   // close in on the exact picture where it changes
          if (gone()) return Promise.reject(new Error('stopped')); if (j >= todo.length) return Promise.resolve(found); var q = todo[j]; F.tell({ step: 90 + Math.round(j / todo.length * 10) });
          return (function half() {
            if (q[1] - q[0] < 0.009) { if (diff(q[2], q[3]) > q[4] * 0.55) found.push(Math.round(q[1] * 1000) / 1000); j++; return narrow(); }
            var m = (q[0] + q[1]) / 2; return shot(m).then(function (p) { if (diff(q[2], p) < diff(p, q[3])) { q[0] = m; q[2] = p; } else { q[1] = m; q[3] = p; } return half(); });
          })();
        })();
      }).then(function (l) { F.job = null; F.cuts = l.filter(function (t, k) { return k === 0 || t - l[k - 1] > 0.1; }); F.sel = -1; video.currentTime = 0; F.draw(); return JSON.stringify({ ok: true, n: F.cuts.length }); }, function (e) { F.job = null; return JSON.stringify({ ok: false, error: e.message === 'stopped' ? '' : 'The cuts could not be read: ' + e.message }); });
    };
    // ---- the strip: every cut is a button you can drag, nudge with the arrows, or delete
    F.draw = function (focus) {
      strip.textContent = ''; if (!F.file) return; var hits = F.map ? F.map.hits : [];
      F.cuts.forEach(function (t, i) {
        var h = hits.filter(function (x) { return x.t === t; })[0], b = U.el('button', 'vf-cut' + (i === F.sel ? ' sel' : '') + (h ? h.on ? ' on' : ' off' : ''), strip); b.type = 'button'; b.style.left = t / F.dur * 100 + '%'; b.dataset.i = i; b.setAttribute('aria-pressed', i === F.sel ? 'true' : 'false');
        b.setAttribute('aria-label', 'Cut at ' + t.toFixed(2) + ' seconds' + (h ? h.on ? ', on a beat' : ', not on a beat' : '')); if (focus && i === F.sel) b.focus();
      });
      if (F.map && F.end) { var e = U.el('span', 'vf-end', strip); e.style.left = F.end / F.dur * 100 + '%'; e.title = 'Last chord'; }
      F.head = U.el('span', 'vf-head', strip); F.head.setAttribute('aria-hidden', 'true'); F.head.style.left = video.currentTime / F.dur * 100 + '%';
    };
    var drag = null;
    F.select = function (i, focus) { F.sel = i; if (F.cuts[i] !== undefined) video.currentTime = F.cuts[i]; F.draw(focus); F.tell({ sel: i >= 0 ? { n: i + 1, t: F.cuts[i] } : null }); };
    F.moveCut = function (i, t, live) { t = Math.round(U.clamp(t, 0.1, F.dur - 0.1) * 1000) / 1000; F.cuts[i] = t; F.cuts.sort(function (a, b) { return a - b; }); F.sel = F.cuts.indexOf(t); F.map = null; video.currentTime = t; F.draw(true); F.tell({ sel: { n: F.sel + 1, t: t }, changed: !live }); };
    F.addCut = function () { var t = Math.round(video.currentTime * 1000) / 1000; if (t < 0.1 || t > F.dur - 0.1) return false; if (F.cuts.some(function (c) { return Math.abs(c - t) < 0.08; })) return false; F.cuts.push(t); F.cuts.sort(function (a, b) { return a - b; }); F.map = null; F.select(F.cuts.indexOf(t), false); return true; };
    F.dropCut = function () { if (F.sel < 0) return; F.cuts.splice(F.sel, 1); F.map = null; F.sel = Math.min(F.sel, F.cuts.length - 1); F.draw(F.sel >= 0); F.tell({ sel: F.sel >= 0 ? { n: F.sel + 1, t: F.cuts[F.sel] } : null, changed: true }); };
    function sec(ev) { var r = strip.getBoundingClientRect(); return (ev.clientX - r.left) / r.width * F.dur; }
    function down(ev) { if (!F.file) return; var b = ev.target.closest('.vf-cut'); if (b) { var i = Number(b.dataset.i); drag = { i: i, x: ev.clientX, on: false }; } else { F.halt(); video.currentTime = U.clamp(sec(ev), 0, F.dur - 0.01); drag = { seek: true }; } }
    function move(ev) { if (!drag) return; if (drag.seek) { video.currentTime = U.clamp(sec(ev), 0, F.dur - 0.01); return; } if (!drag.on && Math.abs(ev.clientX - drag.x) < 5) return; drag.on = true; F.sel = drag.i; F.moveCut(drag.i, sec(ev), true); drag.i = F.sel; }
    function up() { var d = drag; drag = null; if (!d || d.seek) return; if (d.on) F.tell({ changed: true }); else F.select(d.i, true); }
    function key(ev) { var b = ev.target.closest('.vf-cut'); if (!b) return; var i = Number(b.dataset.i), d = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (d) { ev.preventDefault(); F.halt(); F.moveCut(i, F.cuts[i] + d * (ev.shiftKey ? 0.25 : 0.02)); } else if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); F.sel = i; F.dropCut(); } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); F.select(i, true); } }
    strip.addEventListener('pointerdown', down); root.addEventListener('pointermove', move); root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); strip.addEventListener('keydown', key);
    var headT = setInterval(function () { if (F.head && F.file) F.head.style.left = video.currentTime / F.dur * 100 + '%'; }, 60);
    // ---- the song on the cuts. o: {section, stretch: bool}
    F.plan = function (o) {
      if (!F.file) return '{}'; var d = st.doc, voice = d.clips.some(function (c) { return c.take; }), lim = o.stretch === false ? 0 : voice ? 0.04 : 0.06;
      F.o = o; F.map = D.beatmap(F.cuts, F.dur, d.bpm, Math.max(lim, 0.0005)); F.beats = D.lastHit(F.map, F.dur); F.end = F.map.at(F.beats); F.key = ''; F.draw();
      var on = F.map.hits.filter(function (h) { return h.on; }).length, bar = function (b) { return 'bar ' + (Math.floor(b / 4 + 1e-6) + 1) + ', beat ' + (Math.round((b % 4) * 100) / 100 + 1); };
      return JSON.stringify({ ok: true, cuts: F.cuts.length, on: on, least: Math.round(F.map.least * 10) / 10, most: Math.round(F.map.most * 10) / 10, limit: lim * 100, voice: voice, bpm: d.bpm, end: Math.round(F.end * 100) / 100, seconds: F.dur,
        list: F.map.hits.map(function (h) { return { t: h.t, on: h.on, at: bar(Math.round(h.beat * 4) / 4) }; }) });
    };
    F.beatTimes = function () {   // for a video app: when each bar and beat of the song falls, at its own tempo
      var d = st.doc, spb = 60 / d.bpm, l = [d.title + ', ' + d.bpm + ' BPM. Seconds from the start of the cut:']; for (var b = 0; b * spb <= F.dur; b++) l.push((b % 4 === 0 ? 'Bar ' + (b / 4 + 1) : '  beat ' + (b % 4 + 1)) + '\t' + (b * spb).toFixed(2)); return l.join('\n');
    };
    F.mix = function () {
      var k = JSON.stringify([F.cuts, F.o, F.dur, st.undo.length, JSON.stringify(st.doc).length]); if (F.key === k && F.buf) return Promise.resolve(F.buf); if (!F.map) F.plan(F.o || {});
      return st.cut({ sec: F.dur, from: F.o && F.o.section ? st.sectionStart(F.o.section) : 0, map: F.map, beats: F.beats, progress: function (x) { F.tell({ mix: Math.round(x * 100) }); } }).then(function (r) { F.key = k; F.buf = r; return r; });
    };
    F.play = function () {   // picture and song together (close, not exact: the file is)
      if (F.playing) { F.halt(); return Promise.resolve(''); } if (st.mode !== 'idle') st.stop(); A.unlock(); var job = F.pj = {};
      return F.mix().then(function (r) {
        if (F.pj !== job) return ''; video.currentTime = 0;
        return video.play().then(function () { var at = video.currentTime + (A.ctx().outputLatency || 0) + 0.06; F.playing = true; HB.sound([{ ch: r.ch, sr: r.sr, from: at }], F.dur - at, { end: function () { F.playing = false; video.pause(); F.tell({ played: true }); } }); return JSON.stringify({ ok: true, clean: r.clean }); });
      }).catch(function (e) { return JSON.stringify({ ok: false, error: 'It could not play: ' + e.message }); });
    };
    F.halt = function () { F.pj = null; if (F.playing) HB.quiet(); video.pause(); };
    F.stop = function () { F.job = null; F.halt(); };
    F.save = function (o) {   // o: {target, noDownload} -> Promise(json)
      F.halt(); var file = F.file; if (!file) return Promise.resolve('{}');
      return F.mix().then(function (r) { F.tell({ write: true }); return pack(st, [r.ch[0].slice(), r.ch[1].slice()], o && o.target); }).then(function (s) {
        var blob = writeMovie(file, F.m, s), mov = /\.mov$/i.test(file.name), name = U.safeName(file.name.replace(/\.[^.]+$/, '')) + '-humbeat.' + (mov ? 'mov' : 'mp4'); F.out = blob; F.sound = { kind: s.kind, delay: s.delay };
        if (!(o && o.noDownload)) U.download(blob, name); if (st.editable) st.markDone('out');
        return JSON.stringify({ ok: true, name: name, kind: s.kind, mb: Math.round(blob.size / 104857.6) / 10 });
      }).catch(function (e) { console.warn('video', e); return JSON.stringify({ ok: false, error: 'The video could not be written: ' + (e.message || e) }); });
    };
    F.destroy = function () { F.stop(); clearInterval(headT); root.removeEventListener('pointermove', move); root.removeEventListener('pointerup', up); root.removeEventListener('pointercancel', up); video.removeAttribute('src'); video.load(); if (F.url) URL.revokeObjectURL(F.url); };
  };
})(window);
