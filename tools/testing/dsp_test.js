// Measures the round-2 tools (theme/assets/hb-dsp.js) on sounds made here, where the right answer is known:
// hums, table taps, a noisy voice, reels, video cuts, sections, loop of the day. node tools/testing/dsp_test.js -> DSP OK
// The hums and taps are synthetic: real rooms and real voices are harder, so read the numbers as an upper bound.
const path = require('path'), fs = require('fs');
global.window = undefined;
for (const f of ['music', 'audio', 'voice', 'dsp']) require(path.join(__dirname, '../../theme/assets/hb-' + f + '.js'));
const HB = globalThis.HB, V = HB.voice, T = HB.theory, D = HB.dsp, SR = 44100;
let fails = 0; const check = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const rnd = HB.rng(4242), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());

// ---- hums: 5 kinds of voice, wobble, slides into notes, breath, room noise
function hum(notes, spb, lead, v) {
  const x = new Float32Array(Math.ceil((lead + (notes[notes.length - 1].t + notes[notes.length - 1].d) * spb + 0.5) * SR)); let ph = 0, last = null;
  for (const n of notes) {
    const a = lead + n.t * spb + gauss() * v.late, dur = n.d * spb * v.legato, N = Math.floor(dur * SR), cents = gauss() * v.cents, from = last === null ? n.p - 2 : last;
    for (let i = 0; i < N; i++) {
      const t = i / SR, slide = Math.exp(-t / v.slide), m = n.p + cents / 100 + (from - n.p) * slide * v.scoop + v.vib * Math.sin(2 * Math.PI * 5.3 * t) * Math.min(1, t / 0.3);
      ph += 2 * Math.PI * T.freq(m) / SR; let s = 0; for (let h = 1; h <= v.h.length; h++) s += v.h[h - 1] * Math.sin(ph * h);
      const j = Math.floor(a * SR) + i; if (j >= 0 && j < x.length) x[j] += 0.2 * (s + v.breath * gauss()) * Math.min(1, i / (0.03 * SR), (N - i) / (0.04 * SR));
    }
    last = n.p;
  }
  for (let i = 0; i < x.length; i++) x[i] += v.room * gauss();
  return x;
}
const VOICES = {
  'clear, "da da"': { low: 57, h: [1, 0.5, 0.35, 0.2, 0.1], cents: 12, slide: 0.02, scoop: 0.6, vib: 0.1, breath: 0.02, room: 0.0008, late: 0.008, legato: 0.86 },
  'closed-mouth hum': { low: 55, h: [1, 0.18, 0.05], cents: 18, slide: 0.03, scoop: 0.8, vib: 0.15, breath: 0.03, room: 0.0015, late: 0.012, legato: 0.88 },
  'low voice': { low: 43, h: [0.35, 1, 0.8, 0.4, 0.3, 0.2], cents: 18, slide: 0.03, scoop: 0.8, vib: 0.15, breath: 0.04, room: 0.0015, late: 0.012, legato: 0.86 },
  'shaky, out of tune': { low: 57, h: [1, 0.4, 0.2, 0.1], cents: 34, slide: 0.05, scoop: 1, vib: 0.35, breath: 0.06, room: 0.002, late: 0.02, legato: 0.86 },
  'breathy, noisy room': { low: 60, h: [1, 0.25, 0.1], cents: 24, slide: 0.04, scoop: 0.9, vib: 0.2, breath: 0.22, room: 0.012, late: 0.015, legato: 0.88 }
};
{
  let all = 0, right = 0, wrong = 0, caught = 0, flagged = 0, rightFlagged = 0, extra = 0, missed = 0;
  for (const name in VOICES) {
    const v = VOICES[name]; let A = 0, R = 0, W = 0, C = 0, F = 0;
    for (let k = 0; k < 8; k++) {
      const bpm = 80 + Math.floor(rnd() * 50), spb = 60 / bpm, key = Math.floor(rnd() * 12), notes = []; let t = 0, deg = Math.floor(rnd() * 5);
      while (t < 14) { const d = [0.5, 0.5, 1, 1, 2][Math.floor(rnd() * 5)]; deg = Math.max(0, Math.min(9, deg + Math.floor(rnd() * 5) - 2)); notes.push({ t, d, p: T.degreeNote(0, 'major', 1 + deg, 0) - 12 + v.low + 0 }); t += d; if (rnd() < 0.15) t += 0.5; }
      const keyNow = ((notes[0].p % 12) + 12) % 12; void keyNow; void key;
      const r = V.humToNotes(hum(notes, spb, 0.4, v), SR, { bpm, start: 0.4, grid: 0.25, detail: true }), used = new Set(); D.doubts(r.notes);
      for (const n of notes) {
        const hit = r.notes.find((q) => !used.has(q) && Math.abs(q.t - n.t) <= 0.26 && Math.round(q.raw) === n.p); A++;
        if (hit) { used.add(hit); R++; if (hit.why.length) rightFlagged++; } else { const near = r.notes.find((q) => !used.has(q) && Math.abs(q.t - n.t) <= 0.26); if (near) { used.add(near); W++; if (near.why.length) C++; } else missed++; }
      }
      for (const q of r.notes) if (!used.has(q)) { extra++; if (q.why.length) C++; W++; }
      F += r.notes.filter((q) => q.why.length).length;
    }
    console.log('     ' + name + ': ' + R + ' of ' + A + ' notes right (' + Math.round(100 * R / A) + '%), wrong or extra ' + W + ', of those marked as guessed ' + C + ', marked in all ' + F);
    all += A; right += R; wrong += W; caught += C; flagged += F;
  }
  console.log('     all: right ' + right + '/' + all + ', missed ' + missed + ', extra ' + extra + ', wrong+extra ' + wrong + ' caught ' + caught + ', right ones marked anyway ' + rightFlagged);
  check(right / all > 0.85, 'hum to notes: ' + (100 * right / all).toFixed(1) + '% of ' + all + ' made-up hummed notes right');
  check(caught / Math.max(1, wrong) > 0.6, 'doubts: ' + caught + ' of ' + wrong + ' wrong notes are marked as guessed; ' + (100 * rightFlagged / right).toFixed(0) + '% of the right ones are marked too');
}

// ---- table taps: three different sounds, each a little different every time
function tap(x, at, kind, loud) {
  const K = { kick: [[95, 0.05, 1], [180, 0.03, 0.6], [420, 0.012, 0.2]], snare: [[330, 0.02, 0.7], [780, 0.016, 0.8], [1500, 0.008, 0.4]], hat: [[1900, 0.008, 0.3], [4200, 0.006, 0.8], [6800, 0.004, 0.6]] }[kind], w = 1 + gauss() * 0.06, s0 = Math.round(at * SR);
  K.forEach(([f, d, a]) => { const ff = f * w * (1 + gauss() * 0.03), aa = a * (1 + gauss() * 0.2), p = rnd() * 6; for (let i = 0; i < d * 7 * SR; i++) if (s0 + i < x.length) x[s0 + i] += loud * 0.5 * aa * Math.exp(-i / SR / d) * Math.sin(2 * Math.PI * ff * i / SR + p) * Math.min(1, i / 20); });
  for (let i = 0; i < 0.004 * SR; i++) if (s0 + i < x.length) x[s0 + i] += loud * 0.12 * gauss() * (1 - i / (0.004 * SR));
}
{
  const teachOne = (k) => { const x = new Float32Array(SR * 3); for (let i = 0; i < 4; i++) tap(x, 0.4 + i * 0.6, k, 0.5 + rnd() * 0.5); for (let i = 0; i < x.length; i++) x[i] += 0.0015 * gauss(); return D.onsets(x, SR); };
  let n = 0, ok = 0, lost = 0, ghosts = 0, err = [], okG = 0;
  const ex = { kick: teachOne('kick'), snare: teachOne('snare'), hat: teachOne('hat') }, model = D.teach(ex);
  check(ex.kick.length === 4 && ex.snare.length === 4 && ex.hat.length === 4 && model.sure > 0.9, 'teach me: 4 taps of each kind heard, told apart (' + Math.round(model.sure * 100) + '%)');
  const same = D.teach({ kick: teachOne('kick'), snare: teachOne('kick'), hat: teachOne('hat') });
  check(same.sure < 0.9 && same.mix === 'kick and snare', 'teach me says when two sounds are too alike (' + same.mix + ')');
  for (let r = 0; r < 12; r++) {
    const bpm = 85 + r * 5, spb = 60 / bpm, lag = 0.05 + rnd() * 0.12, x = new Float32Array(Math.ceil((8 * spb + 1.5) * SR)), truth = [];
    for (let b = 0; b < 8; b += 0.5) { const k = b % 2 === 0 ? 'kick' : b % 2 === 1 ? 'snare' : 'hat'; truth.push({ b, k, t: 0.5 + b * spb + gauss() * 0.012 }); }
    truth.forEach((q) => tap(x, q.t + lag, q.k, q.k === 'hat' ? 0.35 + rnd() * 0.3 : 0.5 + rnd() * 0.5)); for (let i = 0; i < x.length; i++) x[i] += 0.002 * gauss();
    const on = D.onsets(x, SR), g = D.sortTaps(on.map((o) => Object.assign({}, o)), null), h = D.tapHits(D.sortTaps(on, model), { bpm, start: 0.5 + lag, tidy: 0 }).hits, hg = D.tapHits(g, { bpm, start: 0.5 + lag, tidy: 1 }).hits;
    truth.forEach((q) => { n++; const m = h.find((y) => Math.abs(y.t * spb + 0.5 - q.t) < 0.05); if (!m) { lost++; return; } err.push(Math.abs(m.t * spb + 0.5 - q.t) * 1000); if (m.lane === q.k) ok++; const z = hg.find((y) => Math.abs(y.t - q.b) < 0.01); if (z && z.lane === q.k) okG++; });
    ghosts += h.length - truth.length + truth.filter((q) => !h.find((y) => Math.abs(y.t * spb + 0.5 - q.t) < 0.05)).length;
  }
  err.sort((a, b) => a - b);
  check(ok / n > 0.93 && lost / n < 0.03, 'taps: ' + ok + ' of ' + n + ' put on the right drum after teaching (' + okG + ' without), lost ' + lost + ', invented ' + ghosts + ', timing error ' + err[Math.floor(err.length / 2)].toFixed(1) + ' ms in the middle, ' + err[Math.floor(err.length * 0.95)].toFixed(1) + ' ms at worst 5%');
  const quiet = new Float32Array(SR * 2); for (let i = 0; i < quiet.length; i++) quiet[i] = 0.002 * gauss(); check(D.onsets(quiet, SR).length <= 1, 'an empty room gives no drum hits');
}

// ---- clean-up: a voice (a WAV of speech if there is one, else made here) + fan noise + uneven phrases
{
  const sr = 32000, file = process.env.VOICE_WAV; let clean;
  if (file) { const b = fs.readFileSync(file), n = (b.length - 44) >> 1; clean = new Float32Array(n); for (let i = 0; i < n; i++) clean[i] = b.readInt16LE(44 + i * 2) / 32768; }
  else { clean = new Float32Array(sr * 8); let ph = 0; for (let q = 0; q < 12; q++) { const p = 55 + [0, 4, 7, 5, 2, 9][q % 6], a = 0.3 + q * 0.62; for (let i = 0; i < 0.45 * sr; i++) { ph += 2 * Math.PI * T.freq(p) / sr; let s = 0; for (let h = 1; h <= 14; h++) { const f = T.freq(p) * h; s += Math.sin(ph * h) * (Math.exp(-Math.pow((f - 650) / 280, 2)) + 0.6 * Math.exp(-Math.pow((f - 1700) / 400, 2)) + 0.05); } clean[Math.floor(a * sr) + i] += 0.12 * s * Math.min(1, i / 900, (0.45 * sr - i) / 1200); } } }
  const run = (snr) => {
    const g = new Float32Array(clean.length); let lp = 0; const noise = g.map(() => { const w = gauss(); lp = 0.9 * lp + 0.1 * w; return lp * 2 + w * 0.25; });
    const E = (x) => x.reduce((a, v) => a + v * v, 0); const act = E(clean), k = Math.sqrt(act / E(noise) / Math.pow(10, snr / 10)), mix = clean.map((v, i) => v + noise[i] * k), out = D.clean(mix, sr, { noise: 0.7 });
    const sdr = (x) => { let c = 0; for (let i = 0; i < x.length; i++) c += x[i] * clean[i]; const a = c / act; let e = 0; for (let i = 0; i < x.length; i++) { const d = x[i] - a * clean[i]; e += d * d; } return 10 * Math.log10(a * a * act / e); };
    const v = D.voiced(clean, sr), f = 320, pause = [], sung = []; for (let q = 4; q < v.on.length - 4; q++) { let a = 0, b = 0; for (let i = 0; i < f; i++) { a += mix[q * f + i] ** 2; b += out[q * f + i] ** 2; } const quiet = [-3, -2, -1, 0, 1, 2, 3].every((z) => !v.on[q + z]); (quiet ? pause : sung).push([10 * Math.log10(a / f + 1e-12), 10 * Math.log10(b / f + 1e-12)]); }
    const mean = (l, i) => l.reduce((a, x) => a + x[i], 0) / l.length, sdv = (l, i) => { const m = mean(l, i); return Math.sqrt(l.reduce((a, x) => a + (x[i] - m) ** 2, 0) / l.length); };
    return { inSdr: sdr(mix), outSdr: sdr(out), drop: mean(pause, 0) - mean(pause, 1), voice: mean(sung, 0) - mean(sung, 1), wob0: sdv(pause, 0), wob: sdv(pause, 1), n: pause.length };
  };
  [20, 12].forEach((snr) => { const r = run(snr); check(r.drop > 9 && r.outSdr > r.inSdr + 1 && r.wob < 3.2, 'clean-up at ' + snr + ' dB: room ' + r.drop.toFixed(1) + ' dB quieter in the pauses, voice level moved ' + r.voice.toFixed(1) + ' dB, likeness to the clean voice ' + r.inSdr.toFixed(1) + ' -> ' + r.outSdr.toFixed(1) + ' dB, pause level wobbles ' + r.wob0.toFixed(1) + ' -> ' + r.wob.toFixed(1) + ' dB'); });
  const un = clean.map((v, i) => v * [1, 0.32, 0.7, 0.25][Math.floor(i / sr / 2) % 4]), ev = D.clean(un, sr, { even: 0.8 }), spread = (x) => { const l = []; for (let q = 0; q * 2 * sr + 2 * sr <= x.length; q++) { let e = 0, c = 0; for (let i = 0; i < 2 * sr; i++) { const s = x[q * 2 * sr + i]; if (Math.abs(clean[q * 2 * sr + i]) > 0.01) { e += s * s; c++; } } l.push(10 * Math.log10(e / Math.max(1, c) + 1e-9)); } return Math.max(...l) - Math.min(...l); };
  check(spread(ev) < spread(un) * 0.5, 'even out: phrases ' + spread(un).toFixed(1) + ' dB apart -> ' + spread(ev).toFixed(1) + ' dB');
  const s = clean.slice(); D.clean(s, sr, { noise: 1, even: 1 }); check(s.every((v, i) => v === clean[i]), 'the original recording is not touched');
  if (process.env.OUT_WAV) { const k = 0.02, mix = clean.map((v) => v + k * gauss()), w = (x, n) => { const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40); x.forEach((v, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, v * 32767)) | 0, 44 + i * 2)); fs.writeFileSync(process.env.OUT_WAV + n + '.wav', b); }; w(mix, '-before'); w(D.clean(mix, sr, { noise: 0.7, even: 0.6 }), '-after'); }
}

// ---- sections as blocks
{
  const doc = HB.Doc.fromRecipe('storypop', { seed: 3 }), J = (o) => JSON.stringify(o), ids = doc.sections.map((s) => s.id), before = J(doc);
  // a recording sung straight over the border of sections 2 and 3, starting a beat early on the third
  const spb = 60 / doc.bpm, st = HB.Doc.sectionStart(doc, ids[2]); doc.takes.k1 = { sec: 60 }; const vt = doc.tracks.find((t) => t.kind === 'voice').id;
  const L = doc.sections[1].bars * 4, c0 = { id: 'cv', track: vt, start: st - L, len: L + doc.sections[2].bars * 4, take: 'k1', offset: 0.5 }; doc.clips.push(c0);
  const sr = 8000, x = new Float32Array(sr * 60), bt = 0.5 + L * spb; for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = (t > bt - 1.5 * spb && t < bt - 0.5 * spb) ? 0 : 0.3 * Math.sin(i * 0.4); } const vo = D.voiced(x, sr);
  const same = HB.clone(doc); D.arrange(same, ids.map((id) => ({ id })), () => vo); check(J(same) === J(doc), 'an old song put back in its own order is the same to the letter');
  const mv = HB.clone(doc), order = ids.slice(); const s2 = order.splice(2, 1)[0]; order.splice(1, 0, s2); D.arrange(mv, order.map((id) => ({ id })), () => vo);
  const parts = mv.clips.filter((c) => c.take), [a, b] = parts.slice().sort((p, q) => p.offset - q.offset);
  const chor = HB.Doc.sectionStart(mv, ids[2]), ver = HB.Doc.sectionStart(mv, ids[1]);
  check(parts.length === 2 && Math.abs(a.start - ver) < 0.01 && b.start < chor && b.start > chor - 1.05, 'a recording over two sections goes with each of them, cut in the pause (pickup starts ' + (chor - b.start).toFixed(2) + ' beats early)');
  check(Math.abs(b.offset - (0.5 + (L - (chor - b.start)) * spb)) < 0.01, 'the second half still starts at the same word');
  const back = HB.clone(mv); D.arrange(back, ids.map((id) => ({ id })), () => vo); check(back.clips.filter((c) => c.take).length <= 2 && HB.Doc.lengthBeats(back) === HB.Doc.lengthBeats(doc), 'moving it back keeps everything');
  const dup = HB.clone(doc), o2 = []; ids.forEach((id) => { o2.push({ id }); if (id === ids[2]) o2.push({ id, copy: true, newId: 'sx', name: 'Copy' }); }); D.arrange(dup, o2, () => vo);
  check(HB.Doc.lengthBeats(dup) === HB.Doc.lengthBeats(doc) + doc.sections[2].bars * 4 && dup.clips.filter((c) => c.start >= HB.Doc.sectionStart(dup, 'sx') && c.start < HB.Doc.sectionStart(dup, 'sx') + 4).length > 2, 'a copy plays the same parts');
  const uids = new Set(dup.clips.map((c) => c.id)); check(uids.size === dup.clips.length, 'every clip has its own id'); check(!dup.clips.some((c) => c.start < 0 || c.start + c.len > HB.Doc.lengthBeats(dup) + 1e-6), 'nothing hangs over the end');
  const rm = HB.clone(doc); D.arrange(rm, ids.slice(1).map((id) => ({ id })), () => vo); check(!rm.sections.find((s) => s.id === ids[0]) && HB.Doc.lengthBeats(rm) === HB.Doc.lengthBeats(doc) - doc.sections[0].bars * 4, 'a removed section takes its bars with it'); void before;
}

// ---- reels
{
  let bad = 0, least = 9, most = 0; HB.GENRES.forEach((g) => [15, 30, 60].forEach((sec) => { const p = D.reelPlan(g.bpm, sec); least = Math.min(least, p.ring); most = Math.max(most, p.ring); if (Math.abs(p.hit + p.ring - sec) > 1e-9 || p.ring < 1.2 || p.ring > 4.6) bad++;
    const doc = HB.Doc.fromRecipe(g.id, { seed: 5 }), ch = doc.sections.find((s) => s.kind === 'chorus' || s.kind === 'drop'), r = D.reelDoc(doc, HB.Doc.sectionStart(doc, ch.id), p.beats, p.ring * g.bpm / 60), last = Object.values(r.doc.patterns).reduce((a, q) => a.concat((q.notes || []).filter((n) => n.t === p.beats)), []);
    const over = Object.values(r.doc.patterns).some((q) => (q.notes || []).some((n) => n.t < p.beats && n.t + n.d > p.beats + 0.01)); if (!last.length || over || !last.every((n) => [0, 2, 4].map((k) => (T.degreeNote(doc.key, doc.scale, 1 + k, 4)) % 12).includes(n.p % 12))) { bad++; console.log('     ' + g.id, sec, last.length, over); } }));
  check(!bad, 'reel cuts: all 18 styles at 15, 30 and 60 s end on the home chord, which rings ' + least.toFixed(1) + ' to ' + most.toFixed(1) + ' s');
  const sr = 8000, x = new Float32Array(sr * 20); for (let w = 0; w < 25; w++) for (let i = 0; i < 0.6 * sr; i++) x[Math.floor(w * 0.8 * sr) + i] = 0.3 * Math.sin(i); const v = D.voiced(x, sr); let chop = 0;
  for (let k = 0; k < 40; k++) { const q = D.voiceCut(v, 1 + k * 0.05, 6 + k * 0.07, true, true, 1.1), inWord = (t) => { const z = t % 0.8; return z > 0.02 && z < 0.58; }; if (inWord(q.off) || inWord(q.off + q.dur) || !q.clean) chop++; } check(!chop, 'no word is cut when there are pauses (40 cuts)');
}

// ---- beats onto video cuts
{
  const near = (map, cuts) => cuts.filter((c) => map.hits.find((h) => h.t === c && h.on)).length;
  const a = [2.1, 4.3, 6.35, 8.5, 12.8], m = D.beatmap(a, 15, 112, 0.06); check(near(m, a) === 5 && Math.abs(m.least) <= 6.01 && m.most <= 6.01, 'cuts every couple of seconds: all 5 on a beat, tempo moves ' + m.least.toFixed(1) + '% to +' + m.most.toFixed(1) + '%');
  let tot = 0, hit = 0; for (let k = 0; k < 40; k++) { const c = []; let t = 0; while ((t += 0.7 + rnd() * 3) < 28) c.push(Math.round(t * 30) / 30); const q = D.beatmap(c, 30, 70 + rnd() * 90, 0.06); tot += c.length; hit += near(q, c); let mono = true; for (let i = 1; i < q.points.length; i++) if (q.points[i][0] <= q.points[i - 1][0]) mono = false; if (!mono || q.least < -6.01 || q.most > 6.01) fails++; c.forEach((z) => { const h = q.hits.find((y) => y.t === z); if (h.on && Math.abs(q.at(h.beat) - z) > 1e-6) fails++; }); }
  check(hit / tot > 0.8, 'random cuts: ' + hit + ' of ' + tot + ' land on a beat or half beat within 6% (' + Math.round(100 * hit / tot) + '%)');
}

// ---- loop of the day
{
  const a = D.daily('2026-12-26'), b = D.daily('2026-12-26'); check(JSON.stringify(a) === JSON.stringify(b), 'the same date gives everybody the same loop: ' + a.name + ', ' + a.bpm + ' BPM, ' + a.seconds + ' s');
  const words = require('fs').readFileSync(require('path').join(__dirname, '../../server_code/starter_words.py'), 'utf8'), lost = [];
  HB.GENRES.forEach((g) => { const l = HB.Doc.fromRecipe(g.id, { seed: 1 }).lyrics || {}; Object.keys(l).forEach((k) => String(l[k]).split('\n').forEach((x) => { x = x.trim(); if (x && !words.includes(JSON.stringify(x)) && !words.includes("'" + x + "'")) lost.push(x); })); });
  check(!lost.length, 'every starter line is known to the server, so it never counts as your words' + (lost.length ? ': ' + lost.slice(0, 5).join(' / ') : ''));
  const seen = {}; let bad = 0; for (let i = 0; i < 400; i++) { const d = new Date(Date.UTC(2026, 11, 1) + i * 864e5).toISOString().slice(0, 10), q = D.daily(d); seen[q.genre + q.key] = 1; if (!q.doc.clips.length || q.doc.clips.some((c) => c.start + c.len > 32 || !q.doc.patterns[c.pat])) bad++; if (i && q.genre === D.daily(new Date(Date.UTC(2026, 11, i) ).toISOString().slice(0, 10)).genre) bad++; }
  check(!bad && Object.keys(seen).length > 100, '400 days of loops, all playable, never the same style two days running'); check(D.daily('2026-02-31') === null && D.daily('x') === null, 'not a date, no loop');
}
{ const h = D.harmonyLine([{ t: 0, d: 1, p: 60 }, { t: 1, d: 1, p: 64 }, { t: 2, d: 1, p: 67 }], 'third', 0, 'major').map((n) => n.p).join(); check(h === '64,67,71', 'harmony a third up in C: ' + h); }
console.log(fails ? fails + ' FAILED' : 'DSP OK'); process.exit(fails ? 1 : 0);
