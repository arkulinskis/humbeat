/* hb-nd.js: the song as a 3D relief (window.HB.relief). Along the tray runs time, one lane per track; every clip is a raised
   block, every note a chrome bar on it (its place = its pitch, its height = how hard it is played), a recording is its real
   waveform. Fuller sections stand higher, so a chorus is a step up. The lime bar is the play position; notes light up when
   they sound. Clicking a spot jumps there.
     r = HB.relief(el, st, {dark, onSeek(beat), light})   st = a Studio (studio, listen, duet) -> {dispose, redraw}
     d = HB.reliefDemo(el, {genre, change(on)})            a labelled example with its own player -> {toggle, set, dispose, st}
   Drawing steps back when it is slow and the audio is scheduled ahead first (A.cushion), so it can't cause gaps. */
(function (root) {
  'use strict';
  var HB = root.HB, A = HB.audio, V = HB.voice;
  var DARK = ['#00CCFF', '#CCFF00', '#FF5CC8', '#FFB020', '#8B7BFF', '#2FE0B0', '#FF5A6E', '#9AA5C4'];
  var DEPTH = 0.94, GAP = 0.16;

  function isDark(o) { return o.dark || document.documentElement.classList.contains('ui-dark'); }

  // what there is to draw: pieces of clips cut at section borders, notes, how full each section is
  function model(st) {
    var d = st.doc, len = Math.max(4, st.len()), secs = [], b = 0, tracks = {}, pieces = [], notes = [];
    d.sections.forEach(function (s) { secs.push({ s: s, a: b, b: b + s.bars * 4, n: 0 }); b += s.bars * 4; });
    d.tracks.forEach(function (t, i) { tracks[t.id] = { t: t, i: i }; });
    d.clips.forEach(function (c) {
      var tr = tracks[c.track]; if (!tr || c.gain === 0) return;
      var p = c.pat ? d.patterns[c.pat] : null;
      secs.forEach(function (S, si) {
        var x0 = Math.max(S.a, c.start), x1 = Math.min(S.b, c.start + c.len); if (x1 - x0 < 0.05) return;
        pieces.push({ x0: x0, x1: x1, lane: tr.i, sec: si, color: tr.t.color || 0, mute: tr.t.mute, id: pieces.length });
      });
      if (p && p.len) {
        var ps = (p.notes || []).map(function (n) { return n.p; }), lo = Math.min.apply(null, ps), hi = Math.max.apply(null, ps), L = HB.LANES;
        for (var base = c.start; base < c.start + c.len - 0.01; base += p.len) (p.notes || p.hits || []).forEach(function (n) {
          var at = base + n.t; if (at >= c.start + c.len || at >= len) return;
          notes.push({ b: at, d: Math.min(n.d || 0.18, c.start + c.len - at), v: n.v || 0.8, z: p.notes ? (hi > lo ? (n.p - lo) / (hi - lo) : 0.5) : 1 - L.indexOf(n.lane) / (L.length - 1), lane: tr.i });
        });
      } else if (c.take) {
        var tk = st.takes[c.take], step = Math.max(0.25, len / 400); if (!tk || !tk.samples) return;
        var spb = 60 / d.bpm;
        for (var q = 0; q < c.len; q += step) {
          var i0 = Math.floor(((c.offset || 0) + q * spb) * tk.sr), i1 = Math.min(tk.samples.length, i0 + Math.floor(step * spb * tk.sr)), pk = 0;
          for (var i = i0; i < i1; i += 8) pk = Math.max(pk, Math.abs(tk.samples[i]));
          if (pk > 0.01) notes.push({ b: c.start + q, d: step * 0.62, v: Math.min(1, pk * 1.8), z: 0.5, lane: tr.i, voice: true });
        }
      }
    });
    notes.sort(function (x, y) { return x.b - y.b; });
    notes.forEach(function (n) { for (var i = 0; i < secs.length; i++) if (n.b < secs[i].b) { secs[i].n += n.v; n.sec = i; break; } });
    var top = 0.001; secs.forEach(function (S) { S.den = S.n / (S.b - S.a); top = Math.max(top, S.den); });
    secs.forEach(function (S) { S.h = 0.1 + 0.62 * Math.pow(S.den / top, 1.6); });
    return { len: len, secs: secs, pieces: pieces, notes: notes, lanes: Math.max(1, d.tracks.length), tracks: d.tracks };
  }
  function sign(st) {
    var d = st.doc;
    return [d.sections.map(function (s) { return s.name + s.bars; }).join(), d.tracks.map(function (t) { return t.id + t.color + t.name + (t.mute ? 1 : 0); }).join(),
      d.clips.map(function (c) { var p = d.patterns[c.pat]; return [c.track, c.start, c.len, c.gain, c.offset, c.take ? (st.takes[c.take] && st.takes[c.take].samples ? 'y' : 'n') : JSON.stringify(p && (p.notes || p.hits))].join(':'); }).join('|')].join('#');
  }

  function rounded(T, w, h, d, r) {  // a block with rounded corners seen from above and a soft top edge
    r = Math.min(r, w / 2.05, d / 2.05); var bev = Math.min(0.05, r * 0.6), s = new T.Shape(), x = w / 2 - bev, y = d / 2 - bev; r = Math.max(0.01, r - bev);
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y);
    s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
    var g = new T.ExtrudeGeometry(s, { depth: Math.max(0.01, h - bev), bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 6 });
    g.rotateX(-Math.PI / 2); return g;  // base at y = 0 (the lower bevel sinks in), top at h
  }
  function words(T, text, color, size, right) {
    var c = document.createElement('canvas'), x = c.getContext('2d'), f = '600 ' + size + 'px Manrope, "Segoe UI", sans-serif'; x.font = f;
    c.width = Math.ceil(x.measureText(text).width) + 12; c.height = Math.ceil(size * 1.4); x = c.getContext('2d'); x.font = f; x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(text, 6, c.height / 2);
    var t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
    return { tex: t, w: c.width / c.height };
  }

  // without WebGL (and until the first frame): the same song as a flat picture
  function still(st) {
    var m = model(st), o = ['<svg class="nd-still" viewBox="0 0 100 ' + (m.lanes * 6 + 2) + '" preserveAspectRatio="none" aria-hidden="true">'];
    m.secs.forEach(function (S, i) { if (i % 2) o.push('<rect x="' + S.a / m.len * 100 + '" y="0" width="' + (S.b - S.a) / m.len * 100 + '" height="100%" fill="var(--c-surface-2)"/>'); });
    m.pieces.forEach(function (p) { o.push('<rect x="' + (p.x0 / m.len * 100 + 0.2) + '" y="' + (p.lane * 6 + 1.6) + '" width="' + Math.max(0.3, (p.x1 - p.x0) / m.len * 100 - 0.4) + '" height="4.8" rx=".6" fill="var(--tk-' + p.color % 8 + ')"/>'); });
    return o.join('') + '</svg>';
  }
  // the parts of the song as real buttons: the same jump as a click on the relief, for keyboards and screen readers
  function sectionBar(el, st, o) {
    var box = document.createElement('div'), key = '', on = -1; box.className = 'rel-secs'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Jump to a part of the song'); el.after(box);
    function starts() { var b = 0; return st.doc.sections.map(function (s) { var a = b; b += s.bars * 4; return a; }); }
    function draw() {
      var k = st.doc.sections.map(function (s) { return s.name + s.bars; }).join('|'); if (k === key) return; key = k; on = -1;
      box.textContent = ''; var at = starts();
      st.doc.sections.forEach(function (s, i) { var b = document.createElement('button'); b.type = 'button'; b.textContent = s.name; b.onclick = function () { if (st.mode === 'rec') return; if (o.onSeek) o.onSeek(at[i]); else st.seek(at[i]); mark(); }; box.appendChild(b); });
      mark();
    }
    function mark() {
      var p = st.position() + 0.01, at = starts(), n = 0; for (var i = 0; i < at.length; i++) if (at[i] <= p) n = i;
      if (n === on) return; on = n;
      for (i = 0; i < box.children.length; i++) { if (i === n) box.children[i].setAttribute('aria-current', 'true'); else box.children[i].removeAttribute('aria-current'); }
      var c = box.children[n]; if (c && box.scrollWidth > box.clientWidth) box.scrollLeft = c.offsetLeft - box.clientWidth / 2 + c.offsetWidth / 2;
    }
    draw(); var t = setInterval(function () { if (box.isConnected) mark(); }, 300);
    return { draw: draw, dispose: function () { clearInterval(t); box.remove(); } };
  }

  HB.relief = function (el, st, o) {
    o = o || {};
    if (!el) return { dispose: function () {}, redraw: function () {} };
    var stage = null, sig = '', timer = 0, wait = 0, slow = 0, X = null, gone = false, bar = sectionBar(el, st, o), calmT = 0;
    el.classList.remove('nd-on'); el.innerHTML = still(st);
    var api = {
      dispose: function () { gone = true; clearTimeout(timer); clearTimeout(wait); A.heavy = false; clearInterval(calmT); bar.dispose(); mo.disconnect(); mq.removeEventListener('change', again); st.views = st.views.filter(function (v) { return v !== view; }); A.ahead(0); if (stage) stage.dispose(); stage = null; X = null; },
      redraw: function () { if (X) X.build(); }
    };
    function again() {
      if (!X) return;
      if (slow > 700 && A.playing()) { clearTimeout(wait); wait = setTimeout(again, 500); return; }  // a slow device: redraw the shapes when the music stops
      var t0 = performance.now(); A.cushion(2.5); X.build(); slow = performance.now() - t0;
    }
    var mo = new MutationObserver(again), mq = matchMedia('(prefers-color-scheme: dark)');
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); mq.addEventListener('change', again);
    var view = {
      draw: function () {  // the document may have changed: look again once things are quiet
        clearTimeout(timer);
        timer = setTimeout(function () { if (gone) return; bar.draw(); if (!X) return; var s = sign(st); if (s !== sig) again(); else if (stage) stage.redraw(); }, 350);
      }
    };
    st.views.push(view);
    if (!root.ND) return api;

    // the first build is the heavy one (shapes, shaders): three.js is fetched first, then it waits for a moment without sound
    A.ahead(0.35);
    root.ND.three().then(begin, function () {});  // no three.js: the flat picture stays
    function begin() {
      if (gone) return;
      if (A.playing()) { wait = setTimeout(begin, 400); return; }
      A.heavy = true; setTimeout(function () { A.heavy = false; }, 5000);
    stage = root.ND.stage(el, { fov: 26, camera: [0, 9, 14], look: [0, 0, 0], build: function (ctx) {
      A.cushion(2.5);
      var T = ctx.THREE, scene = ctx.scene, R = ctx.renderer, cam = ctx.camera, group = null, M = null, size = { w: 1, h: 1 }, L = 16, D = 6, look = new T.Vector3(), dist = 16;
      var notesMesh, blocks = [], head, live = [], ptr = 0, lastB = -1, dummy = new T.Object3D(), hot = new T.Color(), cold = new T.Color(), pops = [], ema = 16, lastT = 0, lastDraw = 0, moved = true, lv = 0;
      R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.shadowMap.autoUpdate = false; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.1;
      // a small light tent for the reflections: two softboxes, a cyan and a lime edge light
      var tent = new T.Scene(), pm = new T.PMREMGenerator(R);
      [[0, 6, 2, 9, 0.2, 4, '#ffffff', 5], [-8, 3, 0, 0.2, 4, 8, '#7fe3ff', 3.2], [8, 2.5, 2, 0.2, 3, 7, '#eaffb0', 1.6], [0, 1.5, -9, 12, 2.5, 0.2, '#c8d2ee', 1.6], [0, -5, 0, 30, 0.2, 30, '#1b2440', 0.6]].forEach(function (b) {
        var m = new T.Mesh(new T.BoxGeometry(b[3], b[4], b[5]), new T.MeshBasicMaterial({ color: new T.Color(b[6]).multiplyScalar(b[7]) })); m.position.set(b[0], b[1], b[2]); tent.add(m);
      });
      var env = pm.fromScene(tent, 0.03); scene.environment = env.texture; pm.dispose();
      tent.traverse(function (m) { if (m.geometry) { m.geometry.dispose(); m.material.dispose(); } });
      var key = new T.DirectionalLight('#ffffff', 2.1); key.position.set(-6, 11, 6); key.castShadow = true; key.shadow.mapSize.set(ctx.small ? 1024 : 2048, ctx.small ? 1024 : 2048); key.shadow.radius = 5; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02;
      scene.add(key, key.target); var rim = new T.DirectionalLight('#8fe9ff', 0.8); rim.position.set(8, 4, -8); scene.add(rim);

      function xOf(b) { return (b / M.len - 0.5) * L; }
      function zOf(i) { return (i - (M.lanes - 1) / 2) * DEPTH; }
      function clear() { if (!group) return; scene.remove(group); group.traverse(function (m) { if (m.geometry) m.geometry.dispose(); if (m.material) { if (m.material.map) m.material.map.dispose(); m.material.dispose(); } if (m.isInstancedMesh) m.dispose(); }); group = null; }
      function build() {
        clear(); lastDraw = 0; sig = sign(st); M = model(st); blocks = []; pops = []; live = []; ptr = 0; lastB = -1;
        var dark = isDark(o), asp = size.w / size.h, pal = M.tracks.map(function (t) { return dark ? new T.Color(DARK[(t.color || 0) % 8]) : ctx.color('--tk-' + ((t.color || 0) % 8), DARK[(t.color || 0) % 8]); });
        D = M.lanes * DEPTH; L = Math.max(D * 1.05, Math.min(30, D * asp * 0.86)); if (asp < 1.6) L = Math.max(L, 8.4);
        group = new T.Group(); scene.add(group);
        var std = function (c, m, r, e) { return new T.MeshStandardMaterial({ color: c, metalness: m, roughness: r, envMapIntensity: e === undefined ? 1 : e }); };
        // the tray: a chrome rim around a dark (or brushed silver) bed
        var rimM = new T.Mesh(rounded(T, L + 0.75, 0.34, D + 0.75, 0.42), std(dark ? '#aebad6' : '#c9d3e6', 0.55, 0.22, 1.2)); rimM.position.y = -0.42; rimM.receiveShadow = true; group.add(rimM);
        var bed = new T.Mesh(rounded(T, L + 0.42, 0.12, D + 0.42, 0.28), std(dark ? '#0d1428' : '#aab5cc', 0.35, 0.5, 0.5)); bed.position.y = -0.17; bed.receiveShadow = true; group.add(bed);
        // section plates: fuller = higher
        M.secs.forEach(function (S) {
          var w = (S.b - S.a) / M.len * L; S.x = xOf((S.a + S.b) / 2);
          var p = new T.Mesh(rounded(T, Math.max(0.1, w - 0.07), S.h, D + 0.1, 0.12), std(dark ? '#24315a' : '#d3dbea', 0.45, 0.42, 0.75)); p.position.set(S.x, 0, 0); p.receiveShadow = p.castShadow = true; group.add(p); ctx.pickables.push(p);
          if (w > 0.85) {
            var t = words(T, S.s.name, dark ? '#F5F7FF' : '#0B1020', 44), hh = Math.min(0.34, (w - 0.16) / t.w), lab = new T.Mesh(new T.PlaneGeometry(hh * t.w, hh), new T.MeshBasicMaterial({ map: t.tex, transparent: true }));
            lab.position.set(S.x - w / 2 + 0.12 + hh * t.w / 2, S.h * 0.5 - 0.02, D / 2 + 0.36); lab.rotation.x = -0.95; if (hh > 0.12) group.add(lab); else { t.tex.dispose(); lab.geometry.dispose(); lab.material.dispose(); }
          }
        });
        // an empty voice lane keeps its place: that is where you come in
        M.tracks.forEach(function (t, i) {
          if (M.pieces.some(function (p) { return p.lane === i; })) return;
          M.secs.forEach(function (S) {
            var w = (S.b - S.a) / M.len * L - 0.34; if (w < 0.2) return;
            var g = new T.Mesh(rounded(T, w, 0.03, DEPTH * 0.5, 0.2), new T.MeshStandardMaterial({ color: pal[i], metalness: 0.2, roughness: 0.6, transparent: true, opacity: 0.34 })); g.position.set(S.x, S.h, zOf(i)); group.add(g);
          });
        });
        // the blocks: one shared shape per length, so a whole song is a handful of draw calls
        var byLen = {};
        M.pieces.forEach(function (p) { var w = Math.max(0.09, (p.x1 - p.x0) / M.len * L - 0.13); p.w = Math.round(w * 50) / 50; (byLen[p.w] = byLen[p.w] || []).push(p); });
        Object.keys(byLen).forEach(function (k) {
          var l = byLen[k], m = new T.InstancedMesh(rounded(T, Number(k), 0.24, DEPTH - GAP, 0.13), std('#ffffff', 0.28, 0.3), l.length); m.castShadow = m.receiveShadow = true;
          l.forEach(function (p, i) {
            p.mesh = m; p.i = i; p.x = xOf((p.x0 + p.x1) / 2); p.y = M.secs[p.sec].h; p.z = zOf(p.lane);
            dummy.position.set(p.x, p.y, p.z); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
            m.setColorAt(i, p.mute ? new T.Color(dark ? '#4a5677' : '#9aa5bd') : pal[p.lane]);
          });
          m.computeBoundingSphere(); group.add(m); ctx.pickables.push(m); blocks.push(m);
        });
        // the notes
        var cap = ctx.small ? 1300 : 3000, every = Math.max(1, Math.ceil(M.notes.length / cap)); if (every > 1) M.notes = M.notes.filter(function (n, i) { return i % every === 0; });
        cold = new T.Color(dark ? '#eef3ff' : '#f8faff'); hot = new T.Color('#CCFF00').multiplyScalar(2.4);
        notesMesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), std('#ffffff', 0.12, 0.3, 1), Math.max(1, M.notes.length)); notesMesh.castShadow = !ctx.small; notesMesh.count = M.notes.length;
        M.notes.forEach(function (n, i) {
          n.i = i; var S = M.secs[n.sec || 0], sw = (S.b - S.a) / M.len * L - 0.17, sx = xOf(S.a) + 0.085, k = sw / (S.b - S.a), x0 = sx + (n.b - S.a) * k; n.w = Math.max(0.035, Math.min(n.d * k - 0.02, sx + sw - x0)); n.h = n.voice ? 0.05 + n.v * 0.42 : 0.025 + n.v * 0.05; n.dz = n.voice ? 0.1 + n.v * (DEPTH - GAP) * 0.62 : 0.085;
          n.x = Math.min(x0 + n.w / 2, sx + sw - n.w / 2); n.y = M.secs[n.sec || 0].h + 0.24; n.zz = zOf(n.lane) + (n.voice ? 0 : (0.5 - n.z) * (DEPTH - GAP - 0.2)); place(n, 0); notesMesh.setColorAt(i, cold);
        });
        notesMesh.computeBoundingSphere(); group.add(notesMesh);
        // the play position
        head = new T.Group(); var lime = new T.MeshStandardMaterial({ color: '#CCFF00', emissive: '#CCFF00', emissiveIntensity: dark ? 1.1 : 0.55, roughness: 0.4 });
        var bar = new T.Mesh(new T.CapsuleGeometry(0.035, D + 0.7, 4, 10), lime); bar.rotation.x = Math.PI / 2; bar.position.y = 1.36; head.add(bar);
        [-1, 1].forEach(function (s) { var leg = new T.Mesh(new T.CapsuleGeometry(0.035, 1.42, 4, 10), lime.clone()); leg.position.set(0, 0.65, s * (D / 2 + 0.35)); head.add(leg); });
        group.add(head);
        // soft shadow on the ground
        var c = document.createElement('canvas'); c.width = 128; c.height = 64; var g2 = c.getContext('2d'), gr = g2.createRadialGradient(64, 32, 4, 64, 32, 62); gr.addColorStop(0, 'rgba(3,6,18,' + (dark ? 0.75 : 0.34) + ')'); gr.addColorStop(1, 'rgba(3,6,18,0)');
        g2.setTransform(1, 0, 0, 0.5, 0, 16); g2.fillStyle = gr; g2.fillRect(0, -32, 128, 128);
        var sh = new T.Mesh(new T.PlaneGeometry((L + 2) * 1.35, (D + 2) * 1.5), new T.MeshBasicMaterial({ map: new T.CanvasTexture(c), transparent: true, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.y = -0.62; group.add(sh);
        var s2 = Math.max(L, D) * 0.62; Object.assign(key.shadow.camera, { left: -s2, right: s2, top: s2, bottom: -s2, near: 1, far: 40 }); key.shadow.camera.updateProjectionMatrix(); R.shadowMap.needsUpdate = true;
        fit();
      }
      function place(n, pop) { var h = n.h + pop * 0.62; dummy.position.set(n.x, n.y + h / 2, n.zz); dummy.scale.set(n.w * (1 + pop * 0.25), h, n.dz * (1 + pop * 0.5)); dummy.updateMatrix(); notesMesh.setMatrixAt(n.i, dummy.matrix); }
      // move the camera back until the whole tray is in the picture
      function fit() {
        var asp = size.w / size.h, el0 = asp > 3 ? 0.62 : asp > 1.6 ? 0.66 : 0.78, yaw = asp > 3 ? 0 : asp > 1.6 ? -0.2 : -0.42, dir = new T.Vector3(Math.sin(yaw) * Math.cos(el0), Math.sin(el0), Math.cos(yaw) * Math.cos(el0)), pts = [], v = new T.Vector3();
        [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) { pts.push([a * (L / 2 + 0.5), -0.4, b * (D / 2 + 0.55)], [a * (L / 2 + 0.3), 1.45, b * (D / 2 + 0.4)]); }); });
        look.set(0, 0.3, 0); dist = 6;
        for (var pass = 0; pass < 60; pass++) {
          cam.position.copy(look).addScaledVector(dir, dist); cam.lookAt(look); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
          var x0 = 9, x1 = -9, y0 = 9, y1 = -9; pts.forEach(function (p) { v.set(p[0], p[1], p[2]).project(cam); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); });
          var need = Math.max((x1 - x0) / 1.93, (y1 - y0) / 1.88); look.y += (y0 + y1) / 2 * dist * 0.2; if (Math.abs(need - 1) < 0.01 && Math.abs(y0 + y1) < 0.03) break; dist *= 0.5 + 0.5 * need;
        }
        dir.multiplyScalar(dist); cam.userData = { dir: dir, look: look.clone() };
      }
      X = { build: build };
      // step back when frames are slow: the sound always comes first
      var paint = R.render.bind(R);
      R.render = function (s, c) { var now = performance.now(); if (lastDraw && (!moved || st._exporting || now - lastDraw < (ema > 45 ? 240 : A.playing() ? 0 : 30))) return; moved = false; lastDraw = now; paint(s, c); if (A.heavy) requestAnimationFrame(function () { A.heavy = false; }); };

      return {
        frame: function (t, dt) {
          var now = performance.now(); if (lastT) ema = ema * 0.92 + Math.min(400, now - lastT) * 0.08; lastT = now;
          if (!M || !head) return;
          var b = Math.min(st.position(), M.len), on = st.mode !== 'idle' && A.playing(), spb = 60 / st.doc.bpm, i, n;
          if (on || b !== lastB || live.length || (o.sway && !ctx.still)) moved = true;  // a working screen at rest draws nothing
          head.position.x = xOf(b); lv = lv * 0.8 + (on ? Math.min(1, A.level()) : 0) * 0.2;
          if (b < lastB - 0.01 || b > lastB + 2) { live.forEach(function (q) { place(q, 0); notesMesh.setColorAt(q.i, cold); }); live = []; ptr = 0; while (ptr < M.notes.length && M.notes[ptr].b < b - 0.05) ptr++; }
          var dirty = live.length > 0;
          if (on) while (ptr < M.notes.length && M.notes[ptr].b <= b) { live.push(M.notes[ptr++]); dirty = true; }
          lastB = b;
          live = live.filter(function (q) {
            var age = (b - q.b) * spb, hold = q.d * spb, k = age < 0 || !on ? 0 : age < hold ? 1 : Math.max(0, 1 - (age - hold) / 0.28);
            place(q, k * (0.5 + q.v * 0.5) * (0.55 + lv)); notesMesh.setColorAt(q.i, k ? cold.clone().lerp(hot, k) : cold); return k > 0;
          });
          if (dirty) { notesMesh.instanceMatrix.needsUpdate = true; if (notesMesh.instanceColor) notesMesh.instanceColor.needsUpdate = true; }
          var sway = ctx.still || !o.sway ? 0 : Math.sin(t * 0.35) * 0.035, d2 = cam.userData.dir; if (!d2) return;
          cam.position.set(cam.userData.look.x + d2.x * Math.cos(sway) + d2.z * Math.sin(sway), cam.userData.look.y + d2.y, d2.z * Math.cos(sway) - d2.x * Math.sin(sway)); cam.lookAt(cam.userData.look);
        },
        pick: function (obj, hit) { var beat = Math.max(0, Math.min(M.len - 0.01, (hit.point.x / L + 0.5) * M.len)); beat = Math.floor(beat / 4) * 4; if (o.onSeek) o.onSeek(beat); else st.seek(beat); },
        resize: function (w, h) { var was = size.w / size.h; size = { w: w, h: h }; lastDraw = 0; if (!M || Math.abs(w / h / was - 1) > 0.12) build(); else fit(); },
        dispose: function () { X = null; clear(); env.dispose(); }
      };
    } });
    }
    // reduced motion: no drifting, but the bar still shows where the song is, twice a second
    calmT = setInterval(function () { if (stage && root.ND.calm() && st.mode !== 'idle') stage.redraw(); }, 500);
    return api;
  };

  // the example on the front page: a style's own starter song, clearly labelled, with its own player
  HB.reliefDemo = function (el, o, change) {   // o.doc: this song instead of a style's own
    var d = { st: null, rel: null, genre: '' }, player = null;
    d.set = function (genre, play) {
      if (HB.endPreview) HB.endPreview();
      if (player) { d.rel.dispose(); player.destroy(); }
      d.genre = genre;
      player = new HB.Player(o.doc ? JSON.parse(JSON.stringify(o.doc)) : HB.Doc.fromRecipe(genre, { seed: 4, title: 'Example' }), { keys: false, change: function (s) { if (change || o.change) (change || o.change)(s); } });
      d.st = player.st; d.rel = HB.relief(el, player.st, { dark: o.dark, sway: true, onSeek: function (b) { if (HB.endPreview) HB.endPreview(); player.st.pos = b; if (player.st.mode === 'play') player.st.seek(b); else player.st.play(b); } });
      if (!play) return;
      A.unlock(); var mine = player, t0 = Date.now();   // the picture first, then the sound: nothing heavy happens while it plays
      (function go() { if (player !== mine) return; if (el.classList.contains('nd-on') || Date.now() - t0 > 2500) mine.st.play(0); else setTimeout(go, 60); })();
    };
    d.toggle = function () { if (HB.endPreview) HB.endPreview(); player.st.toggle(); };
    d.stop = function () { if (player.st.mode === 'play') player.st.toggle(); };
    d.dispose = function () { if (player) { d.rel.dispose(); player.destroy(); player = null; } if (HB.demo === d) HB.demo = null; };
    HB.demo = d;
    d.set(o.genre || 'storypop');
    return d;
  };
})(window);
