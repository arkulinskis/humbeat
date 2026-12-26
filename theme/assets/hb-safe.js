/* hb-safe.js: nothing you sang or arranged gets lost (window.HB.safe). A small IndexedDB ("humbeat-safe") beside the takes:
     rec / recmeta   a recording is written here every second WHILE you sing; if the tab closes, the next visit offers it back
     pending         a member's finished takes until the server has them (uploads are retried)
     backup          the open song's unsaved state, one entry per tab, removed when the server has it
     versions        a visitor's saved versions (members' versions live on the server, Versions.py)
   saveGuest writes a visitor's song into localStorage with a revision mark, so two tabs can't overwrite each other, and
   says so when the browser's storage is full instead of pretending. hb-studio.js uses all of this. */
(function (root) {
  'use strict';
  var HB = root.HB = root.HB || {}, X = HB.safe = {}, GKEY = 'humbeat.guest.song';
  X.tab = Math.random().toString(36).slice(2, 9);
  X.db = function () {
    if (X._p) return X._p;
    X._p = new Promise(function (res, rej) {
      if (!root.indexedDB) { rej(new Error('This browser has no storage for recordings.')); return; }
      var r = root.indexedDB.open('humbeat-safe', 1);
      r.onupgradeneeded = function () { ['rec', 'recmeta', 'pending', 'backup', 'versions'].forEach(function (s) { r.result.createObjectStore(s); }); };
      r.onsuccess = function () { r.result.onclose = function () { X._p = null; }; res(r.result); };
      r.onerror = function () { X._p = null; rej(r.error); };
    });
    return X._p;
  };
  function tx(store, mode, fn) {
    return X.db().then(function (db) {
      return new Promise(function (res, rej) {
        var t = db.transaction(store, mode), out = fn(t.objectStore(store));
        t.oncomplete = function () { res(out && 'result' in out ? out.result : undefined); };
        t.onerror = t.onabort = function () { rej(t.error || new Error('storage failed')); };
      });
    });
  }
  X.put = function (s, k, v) { return tx(s, 'readwrite', function (o) { o.put(v, k); }); };
  X.get = function (s, k) { return tx(s, 'readonly', function (o) { return o.get(k); }).then(function (v) { return v === undefined ? null : v; }); };
  X.del = function (s, k) { return tx(s, 'readwrite', function (o) { o.delete(k); }); };
  function range(p) { return root.IDBKeyRange.bound(p, p + '\uffff'); }
  X.all = function (s, prefix) {  // -> [{key, value}] in key order
    var out = [];
    return tx(s, 'readonly', function (o) {
      o.openCursor(prefix ? range(prefix) : null).onsuccess = function (e) { var c = e.target.result; if (c) { out.push({ key: c.key, value: c.value }); c.continue(); } };
    }).then(function () { return out; });
  };
  X.persist = function () { try { if (root.navigator.storage && root.navigator.storage.persist) root.navigator.storage.persist(); } catch (e) { /* only a request */ } };

  // ------------------------------------------------------------------ the recording journal
  // meta {song, track, from, beat0, lat, bpm, sr, title}; blocks arrive as Float32Array and are kept as 16-bit
  X.recStart = function (meta) {
    var id = 'r' + Date.now().toString(36) + X.tab, seq = 0, buf = [], n = 0, dead = false, chain = Promise.resolve(), j = { id: id, failed: false };
    meta = Object.assign({ id: id, at: Date.now(), beat: Date.now() }, meta);
    chain = X.put('recmeta', id, meta).catch(function () { j.failed = true; });
    function flush() {
      if (!n) return;
      var a = new Int16Array(n), p = 0;
      buf.forEach(function (c) { for (var i = 0; i < c.length; i++) { var v = Math.max(-1, Math.min(1, c[i])); a[p++] = v < 0 ? v * 32768 : v * 32767; } });
      buf = []; n = 0;
      var k = id + ':' + String(100000 + seq++);
      chain = chain.then(function () { return X.put('rec', k, a); }).then(function () { meta.beat = Date.now(); return X.put('recmeta', id, meta); }).catch(function () { j.failed = true; });
    }
    j.block = function (chunk, t0) { if (dead) return; if (meta.t0 === undefined) meta.t0 = t0; buf.push(chunk); n += chunk.length; if (n >= meta.sr) flush(); };
    j.flush = function () { flush(); return chain; };
    j.end = function () { dead = true; buf = []; n = 0; return chain.then(function () { return X.recDrop(id); }); };
    return j;
  };
  X.recDrop = function (id) { return tx('rec', 'readwrite', function (o) { o.delete(range(id + ':')); }).then(function () { return X.del('recmeta', id); }); };
  // recordings of this song that were cut off (not being made in another tab right now)
  X.recFind = function (song) {
    return X.all('recmeta').then(function (l) {
      var mine = l.map(function (x) { return x.value; }).filter(function (m) { return m.song === song; }), fresh = mine.filter(function (m) { return Date.now() - (m.beat || 0) <= 6000; });
      if (!fresh.length) return mine;
      // written seconds ago: another tab may still be recording it, or the page was reloaded right after a crash. Look again: a live one has moved on
      return new Promise(function (r) { setTimeout(r, 6000); }).then(function () { return Promise.all(fresh.map(function (m) { return X.get('recmeta', m.id); })); }).then(function (now) {
        return mine.filter(function (m) { var i = fresh.indexOf(m); return i < 0 || (now[i] && now[i].beat === m.beat); });
      });
    });
  };
  X.recRead = function (id) {
    return X.all('rec', id + ':').then(function (l) {
      var n = 0; l.forEach(function (x) { n += x.value.length; });
      var out = new Float32Array(n), p = 0;
      l.forEach(function (x) { for (var i = 0; i < x.value.length; i++) out[p++] = x.value[i] / 32768; });
      return out;
    });
  };

  // ------------------------------------------------------------------ comparing song documents (the server reorders keys)
  X.canon = function (doc) {
    function c(v) {
      if (Array.isArray(v)) return '[' + v.map(c).join(',') + ']';
      if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(function (k) { return v[k] !== undefined; }).map(function (k) { return JSON.stringify(k) + ':' + c(v[k]); }).join(',') + '}';
      return JSON.stringify(v === undefined ? null : v);
    }
    var d = Object.assign({}, doc); delete d.takes; delete d.rev; delete d.savedAt;
    return c(d);
  };

  // ------------------------------------------------------------------ a visitor's song
  function rawGuest() { try { var r = root.localStorage.getItem(GKEY); return r && r !== 'null' ? r : null; } catch (e) { return null; } }
  X.guestRev = function () { var r = rawGuest(); try { return r ? (JSON.parse(r).rev || '') : ''; } catch (e) { return ''; } };
  // base: the rev this tab last read or wrote; force: replace whatever is there. -> {ok, rev} | {conflict} | {full}
  X.saveGuest = function (doc, base, force) {
    if (!force && rawGuest() && X.guestRev() !== (base || '')) return { conflict: true };
    var rev = HB.uid('v'), text = JSON.stringify(Object.assign({}, doc, { rev: rev, savedAt: Date.now() }));
    try { root.localStorage.setItem(GKEY, text); return { ok: true, rev: rev }; } catch (e) { return { full: true, text: text, rev: rev }; }
  };
  // the newest copy: normally localStorage; the bigger IndexedDB copy when localStorage was full
  X.loadGuest = function () {
    var raw = rawGuest(), at = 0;
    try { at = raw ? JSON.parse(raw).savedAt || 0 : 0; } catch (e) { raw = null; }
    return X.get('backup', 'guest').then(function (b) { return b && b.at > at ? b.doc : raw; }, function () { return raw; });
  };
  // a new song takes the visitor's one place: the old one is kept as a version first
  X.newGuest = function (text) {
    var prev = rawGuest(), keep = prev ? X.addVersion(prev, 'Before the next song', true).catch(function (e) { console.warn('version', e); }) : Promise.resolve();
    return keep.then(function () { var r = X.saveGuest(JSON.parse(text), '', true); return r.ok ? X.del('backup', 'guest').then(function () { return true; }, function () { return true; }) : X.put('backup', 'guest', { doc: r.text, at: Date.now() }).then(function () { return true; }); });
  };
  X.clearGuest = function () { try { root.localStorage.removeItem(GKEY); } catch (e) { /* nothing stored */ } return X.del('backup', 'guest').catch(function () {}); };

  // ------------------------------------------------------------------ a visitor's versions
  var KEEP = 12;
  X.addVersion = function (docText, name, auto) {
    var d = JSON.parse(docText), at = Date.now(), id = 'g' + at.toString(36) + Math.random().toString(36).slice(2, 5);
    return X.put('versions', id, { id: id, name: name, auto: !!auto, at: at, title: d.title || '', doc: docText }).then(function () { return X.all('versions'); }).then(function (l) {
      var v = l.map(function (x) { return x.value; }).sort(function (a, b) { return (a.auto ? 0 : 1) - (b.auto ? 0 : 1) || a.at - b.at; });
      return Promise.all(v.slice(0, Math.max(0, v.length - KEEP)).map(function (x) { return X.del('versions', x.id); }));
    }).then(function () { return id; });
  };
  X.versions = function () {
    return X.all('versions').then(function (l) {
      return JSON.stringify(l.map(function (x) { var v = x.value; return { id: v.id, name: v.name, auto: v.auto, at: new Date(v.at).toISOString(), title: v.title }; }).sort(function (a, b) { return a.at < b.at ? 1 : -1; }));
    });
  };
  X.version = function (id) { return X.get('versions', id).then(function (v) { return v ? v.doc : null; }); };
  X.dropVersion = function (id) { return X.del('versions', id).then(function () { return true; }); };

  // ------------------------------------------------------------------ one file with everything (song + recordings)
  function b64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1] || ''); }; r.onerror = function () { rej(r.error); }; r.readAsDataURL(blob); }); }
  X.pack = function (doc, takes) {  // takes {id: {samples, sr}}
    var out = {}, chain = Promise.resolve(), missing = 0;
    Object.keys(doc.takes || {}).forEach(function (id) {
      var t = takes[id]; if (!t || !t.samples) { missing++; return; }
      chain = chain.then(function () { return b64(HB.audio.wavMono(t.samples, t.sr)); }).then(function (s) { out[id] = s; });
    });
    return chain.then(function () {
      var d = JSON.parse(JSON.stringify(doc)); delete d.rev; Object.keys(d.takes || {}).forEach(function (id) { delete d.takes[id].key; });
      return { blob: new Blob([JSON.stringify({ humbeat: 1, saved: new Date().toISOString(), doc: d, audio: out })], { type: 'application/json' }), missing: missing };
    });
  };
  // a File or Blob -> {doc, takes: {id: Blob}}; throws with a readable message
  X.unpack = function (file) {
    if (file.size > 400e6) return Promise.reject(new Error('That file is too big to be a Humbeat backup.'));
    return file.text().then(function (t) {
      var o; try { o = JSON.parse(t); } catch (e) { throw new Error('That is not a Humbeat backup file.'); }
      if (!o || o.humbeat !== 1 || !o.doc || !Array.isArray(o.doc.tracks) || !Array.isArray(o.doc.sections)) throw new Error('That is not a Humbeat backup file.');
      var takes = {};
      Object.keys(o.audio || {}).forEach(function (id) {
        if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) return;
        var bin = atob(o.audio[id]), u = new Uint8Array(bin.length); for (var i = 0; i < u.length; i++) u[i] = bin.charCodeAt(i);
        takes[id] = new Blob([u], { type: 'audio/wav' });
      });
      return { doc: o.doc, takes: takes };
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
