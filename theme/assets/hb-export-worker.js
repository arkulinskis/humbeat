/* hb-export-worker.js: measures sound ({measure: true}) and turns rendered sound into a file (hb-master.js, and hb-lame.min.js only for MP3). */
importScripts('hb-master.js');
self.onmessage = function (e) {
  var o = e.data, M = self.HB_MASTER, info = {};
  try {
    var ch = o.ch;
    if (o.measure) { self.postMessage({ done: null, info: { after: M.loudness(ch, o.sr), peak: 20 * Math.log10(M.truePeak(ch) + 1e-9) } }); return; }
    if (o.target) { self.postMessage({ step: 'Setting the loudness...' }); var r = M.master(ch, o.sr, o.target, o.ceil); ch = r.ch; info.before = r.before; info.after = r.after; }
    if (o.format === 'pcm') { self.postMessage({ done: ch, info: info }); return; }
    var out;
    if (o.format === 'mp3') { importScripts('hb-lame.min.js'); out = M.mp3(ch, o.sr, o.kbps, self.lamejs, function (f) { self.postMessage({ step: 'Making the MP3: ' + Math.round(f * 100) + '%' }); }); }
    else out = o.format === 'wav24' ? M.wav24(ch, o.sr) : M.wav16(ch, o.sr);
    self.postMessage({ done: out, info: info }, [out]);
  } catch (err) { self.postMessage({ error: String(err && err.message || err) }); }
};
