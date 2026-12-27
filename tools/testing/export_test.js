// The export chain in Node: loudness, limiter, WAV 24-bit and MP3, measured (nobody can listen here). -> EXPORT OK
const path = require('path'), fs = require('fs'), vm = require('vm');
const A = path.join(__dirname, '../../theme/assets/');
globalThis.self = globalThis; require(A + 'hb-master.js');
vm.runInThisContext(fs.readFileSync(A + 'hb-lame.min.js', 'utf8'));
const M = globalThis.HB_MASTER; let bad = 0;
function check(c, m) { if (!c) bad++; console.log((c ? 'ok   ' : 'FAIL ') + m); }
const sr = 44100, n = sr * 12, L = new Float32Array(n), R = new Float32Array(n);
const s997 = new Float32Array(sr * 5).map((_, i) => Math.sin(2 * Math.PI * 997 * i / sr));
check(Math.abs(M.loudness([s997, s997], sr) - 0) < 0.15, 'full-scale 997 Hz in both channels reads ' + M.loudness([s997, s997], sr).toFixed(2) + ' LUFS (0.0 expected)');
check(Math.abs(M.loudness([s997], sr) + 3.01) < 0.15, 'in one channel ' + M.loudness([s997], sr).toFixed(2) + ' LUFS (-3.01 expected)');
let q = 7; const rnd = () => (q = (q * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff - 1;
for (let i = 0; i < n; i++) { const t = i / sr, k = Math.exp(-((t * 2) % 1) * 9); L[i] = 0.1 * Math.sin(2 * Math.PI * 220 * t) + 0.5 * k * Math.sin(2 * Math.PI * 60 * t) + 0.05 * k * rnd(); R[i] = 0.1 * Math.sin(2 * Math.PI * 221 * t) + 0.5 * k * Math.sin(2 * Math.PI * 60 * t); }
for (const t of [-14, -10]) {
  const r = M.master([L, R], sr, t);
  check(Math.abs(r.after - t) < 1 && M.peak(r.ch) <= 0.8914, 'loudness ' + r.before.toFixed(1) + ' -> ' + r.after.toFixed(1) + ' (asked ' + t + '), peak ' + (20 * Math.log10(M.peak(r.ch))).toFixed(2) + ' dBFS');
}
const q4 = new Float32Array(sr).map((_, i) => 0.9 * Math.sin(Math.PI / 2 * i + Math.PI / 4));   // its samples never touch its real top
check(Math.abs(M.truePeak([q4]) - 0.9) < 0.02 && M.peak([q4]) < 0.64, 'true peak finds the top between the samples: ' + M.truePeak([q4]).toFixed(3) + ' (0.900 expected, highest sample ' + M.peak([q4]).toFixed(3) + ')');
const loud = [q4, q4].map((c, j) => c.map((v, i) => v * (i % 9000 < 500 ? 1 : 0.06) * (0.9 + 0.1 * Math.sin(i / 900 + j))));
for (const [t, top] of [[-10, -1], [-14, -2]]) {
  const r = M.master(loud, sr, t, top), tp = 20 * Math.log10(M.truePeak(r.ch));
  check(tp <= top + 0.01, 'limiter: asked for at most ' + top + ' dBTP, got ' + tp.toFixed(2) + ' at ' + r.after.toFixed(1) + ' LUFS');
  if (process.env.OUT) fs.writeFileSync(path.join(process.env.OUT, 'limit' + t + '.wav'), Buffer.from(M.wav24(r.ch, sr)));
}
const w = Buffer.from(M.wav24([L, R], sr));
check(w.length === 44 + n * 6 && w.readUInt16LE(34) === 24 && Math.abs(w.readIntLE(44 + 6 * 1000, 3) / 8388607 - L[1000]) < 1e-6, '24-bit WAV: right size and samples');
for (const k of [192, 320]) {
  const b = Buffer.from(M.mp3([L, R], sr, k, globalThis.lamejs)), sec = b.length * 8 / (k * 1000);
  check(b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && Math.abs(sec - 12) < 0.2, k + ' kbps MP3: ' + Math.round(b.length / 1024) + ' KB = ' + sec.toFixed(2) + ' s');
  fs.writeFileSync(process.env.OUT ? path.join(process.env.OUT, k + '.mp3') : require('os').devNull, b);
}
console.log(bad ? 'EXPORT FAILED' : 'EXPORT OK'); process.exit(bad ? 1 : 0);
