/* hb-export-worker.js: turns rendered sound into a file (hb-master.js, and hb-lame.min.js only for MP3). */
importScripts('hb-master.js');
self.onmessage = function (e) {
  var o = e.data, M = self.HB_MASTER, info = {};
  try {
    var ch = o.ch;
    if (o.target) { self.postMessage({ step: 'Setting the loudness...' }); var r = M.master(ch, o.sr, o.target); ch = r.ch; info.before = r.before; info.after = r.after; }
    var out;
    if (o.format === 'mp3') { importScripts('hb-lame.min.js'); out = M.mp3(ch, o.sr, o.kbps, self.lamejs, function (f) { self.postMessage({ step: 'Making the MP3: ' + Math.round(f * 100) + '%' }); }); }
    else out = o.format === 'wav24' ? M.wav24(ch, o.sr) : M.wav16(ch, o.sr);
    info.peak = M.peak(ch);
    self.postMessage({ done: out, info: info }, [out]);
  } catch (err) { self.postMessage({ error: String(err && err.message || err) }); }
};
