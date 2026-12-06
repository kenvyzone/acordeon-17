// Detección de notas: en vivo con el micrófono y sacando la melodía de un audio.
import { ac } from './audio.js';

export function yin(buf, sr, thr = 0.15, minF = 70, maxF = 1200) {
  const W = Math.floor(buf.length / 2);
  const tauMin = Math.max(2, Math.floor(sr / maxF)), tauMax = Math.min(W - 1, Math.floor(sr / minF));
  const d = new Float32Array(tauMax + 2);
  for (let tau = 1; tau <= tauMax + 1; tau++) {
    let s = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; s += x * x; }
    d[tau] = s;
  }
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax + 1; tau++) { run += d[tau]; d[tau] = run ? d[tau] * tau / run : 1; }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < thr) { while (t + 1 <= tauMax && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) return null;
  const x0 = d[tau - 1], x1 = d[tau], x2 = d[tau + 1], den = x0 + x2 - 2 * x1;
  const better = den ? tau + (x0 - x2) / (2 * den) : tau;
  return { f: sr / better, conf: 1 - x1 };
}
export const toMidi = f => 69 + 12 * Math.log2(f / 440);

export class Listener {
  async start(onNote, gate, onLevel) {
    this.onNote = onNote; this.gate = gate; this.onLevel = onLevel || (() => {});
    const c = ac();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    this.src = c.createMediaStreamSource(this.stream);
    this.an = c.createAnalyser();
    this.an.fftSize = 2048;
    this.src.connect(this.an);
    this.buf = new Float32Array(this.an.fftSize);
    this.hist = []; this.rmsH = []; this.last = null; this.pendingOnset = false; this.on = true;
    this.tick();
  }
  tick = () => {
    if (!this.on) return;
    const c = ac();
    this.an.getFloatTimeDomainData(this.buf);
    let s = 0;
    for (let i = 0; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(s / this.buf.length);
    const prev = this.rmsH.length ? Math.min(...this.rmsH) : 0;
    this.rmsH.push(rms); if (this.rmsH.length > 6) this.rmsH.shift();
    this.onLevel(Math.min(1, rms / (this.gate * 6)));
    let m = null;
    if (rms > this.gate) {
      const p = yin(this.buf, c.sampleRate, 0.15, 70, 1300);
      if (p && p.conf > 0.8) m = Math.round(toMidi(p.f));
    }
    if (rms > this.gate && rms > prev * 2.2) this.pendingOnset = true;
    this.hist.push(m); if (this.hist.length > 3) this.hist.shift();
    const stable = this.hist.length === 3 && this.hist.every(x => x === m);
    if (m == null && this.hist.every(x => x == null) && this.last !== null) {
      this.last = null; this.onNote(null, false);
    } else if (stable && m != null && (m !== this.last || this.pendingOnset)) {
      this.last = m; this.onNote(m, this.pendingOnset); this.pendingOnset = false;
    }
    this.raf = requestAnimationFrame(this.tick);
  };
  stop() {
    this.on = false;
    cancelAnimationFrame(this.raf);
    try { this.src.disconnect(); } catch (e) { /* ya */ }
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
  }
}

// Saca la melodía (una nota a la vez) de un audio decodificado. Devuelve notas en tiempos (negras).
export async function transcribe(buf, { from = 0, to = null, bpm = 100, onProgress = () => {} } = {}) {
  const SR = 11025;
  to = Math.min(to == null ? buf.duration : to, buf.duration);
  from = Math.max(0, Math.min(from, to - 0.5));
  const len = Math.max(1, Math.ceil((to - from) * SR));
  const off = new OfflineAudioContext(1, len, SR);
  const src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start(0, from, to - from);
  const x = (await off.startRendering()).getChannelData(0);
  const N = 1024, H = 128, frames = Math.max(0, Math.floor((x.length - N) / H));
  const mid = new Array(frames).fill(null), rms = new Float32Array(frames), win = new Float32Array(N);
  for (let i = 0; i < frames; i++) {
    const o = i * H;
    let s = 0;
    for (let k = 0; k < N; k++) { const v = x[o + k]; win[k] = v; s += v * v; }
    rms[i] = Math.sqrt(s / N);
    const p = yin(win, SR, 0.2, 80, 1100);
    if (p && p.conf > 0.7) mid[i] = Math.round(toMidi(p.f));
    if (i % 150 === 0) { onProgress(i / frames); await new Promise(r => setTimeout(r)); }
  }
  let mx = 0;
  for (const v of rms) mx = Math.max(mx, v);
  const gate = mx * 0.06;
  for (let i = 0; i < frames; i++) if (rms[i] < gate) mid[i] = null;
  const med = mid.map((m, i) => {
    if (m == null) return null;
    const w = [];
    for (let j = i - 2; j <= i + 2; j++) if (j >= 0 && j < frames && mid[j] != null) w.push(mid[j]);
    if (w.length < 3) return null;
    w.sort((a, b) => a - b);
    return w[w.length >> 1];
  });
  const fs = H / SR, raw = [];
  let cur = null;
  const push = () => { if (cur && (cur.end - cur.start + 1) * fs >= 0.07) raw.push({ midi: cur.m, s: cur.start * fs, d: (cur.end - cur.start + 1) * fs }); cur = null; };
  for (let i = 0; i < frames; i++) {
    const m = med[i];
    const onset = i > 3 && rms[i] > 1.7 * rms[i - 3] && rms[i] > gate * 2;
    if (m != null && cur && m === cur.m && !onset) { cur.end = i; continue; }
    if (m == null && cur && i - cur.end <= 2) continue;
    push();
    if (m != null) cur = { m, start: i, end: i };
  }
  push();
  onProgress(1);
  if (!raw.length) return [];
  const b = bpm / 60, t0 = raw[0].s;
  return raw.map(n => ({ midi: n.midi, start: (n.s - t0) * b, dur: n.d * b }));
}

// Graba audio del micrófono (para sacar la melodía después).
export async function recordAudio(maxSec, onTick) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  const rec = new MediaRecorder(stream);
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  const t0 = Date.now();
  let iv;
  const done = new Promise(res => {
    rec.onstop = async () => {
      clearInterval(iv);
      stream.getTracks().forEach(t => t.stop());
      res(await new Blob(chunks, { type: rec.mimeType }).arrayBuffer());
    };
  });
  rec.start();
  iv = setInterval(() => { const s = (Date.now() - t0) / 1000; onTick(s); if (s >= maxSec && rec.state === 'recording') rec.stop(); }, 250);
  return { stop: () => rec.state === 'recording' && rec.stop(), done };
}
