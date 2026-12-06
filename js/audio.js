// Sonido: acordeón sintético con timbre norteño.
// Truco: tres lengüetas por nota (una afinada, una arriba y una abajo) → el "trémolo" mojado típico del norteño;
// onda de pulso angosta (nasal, como lengüeta) y un filtro que resalta los medios.
let ctx = null, bus = null, reed = null;
export const ac = () => {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
};
export const hz = m => 440 * 2 ** ((m - 69) / 12);

// Cadena común: medios nasales → brillo controlado → compresor → un poquito de "cuarto".
function master() {
  const c = ac();
  if (bus) return bus;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 120;
  const honk = c.createBiquadFilter(); honk.type = 'peaking'; honk.frequency.value = 1400; honk.Q.value = 1.1; honk.gain.value = 6;
  const air = c.createBiquadFilter(); air.type = 'peaking'; air.frequency.value = 3200; air.Q.value = 1.4; air.gain.value = 2.5;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200; lp.Q.value = 0.5;
  const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.005; comp.release.value = 0.15;
  const out = c.createGain(); out.gain.value = 0.9;
  hp.connect(honk); honk.connect(air); air.connect(lp); lp.connect(comp); comp.connect(out); out.connect(c.destination);
  // reflejo corto, como tocar en un cuarto
  const d = c.createDelay(0.2); d.delayTime.value = 0.045;
  const fb = c.createGain(); fb.gain.value = 0.18;
  const wet = c.createGain(); wet.gain.value = 0.16;
  comp.connect(d); d.connect(fb); fb.connect(d); d.connect(wet); wet.connect(c.destination);
  bus = hp;
  return bus;
}

let sess = null;
function synthSess() { if (!sess) { sess = ac().createGain(); sess.connect(master()); } return sess; }
export function cutSynth() {
  if (!sess) return;
  const s = sess; sess = null;
  try { s.gain.setTargetAtTime(0, ac().currentTime, 0.02); setTimeout(() => s.disconnect(), 200); } catch (e) { s.disconnect(); }
}

// Onda de pulso (30%) con caída suave: suena a lengüeta, no a teclado electrónico.
function reedWave() {
  if (reed) return reed;
  const c = ac(), N = 32, re = new Float32Array(N), im = new Float32Array(N), d = 0.3;
  for (let n = 1; n < N; n++) im[n] = (2 / (n * Math.PI)) * Math.sin(n * Math.PI * d) * (1 / (1 + n * 0.04));
  reed = c.createPeriodicWave(re, im);
  return reed;
}

// Afinación de las 3 lengüetas en cents. Norteño = bastante "mojado".
const VOICES = [{ dt: 0, g: 1 }, { dt: 17, g: 0.8 }, { dt: -15, g: 0.8 }];

export function tone(fs, dur, vol, when = 0, opts = {}) {
  try {
    const c = ac(), t = c.currentTime + when, g = c.createGain(), dest = synthSess();
    const voices = opts.voices || VOICES;
    // fuelle: entra rápido con un pequeño empujón y se asienta; al soltar cierra rápido
    const a = 0.018, peak = vol * 1.25, end = t + Math.max(0.06, dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.linearRampToValueAtTime(vol, t + a + 0.07);
    g.gain.setValueAtTime(vol, Math.max(t + a + 0.08, end - 0.05));
    g.gain.linearRampToValueAtTime(0.0001, end);
    g.connect(dest);
    // ligera respiración del fuelle en notas largas
    if (dur > 0.6) {
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 4.5; lg.gain.value = vol * 0.06;
      lfo.connect(lg); lg.connect(g.gain); lfo.start(t + 0.15); lfo.stop(end + 0.05);
    }
    const w = reedWave(), norm = 1 / voices.reduce((s, v) => s + v.g, 0);
    fs.forEach(fr => voices.forEach(v => {
      const o = c.createOscillator(), vg = c.createGain();
      o.setPeriodicWave(w); o.frequency.value = fr * (opts.oct || 1); o.detune.value = v.dt + (Math.random() - 0.5) * 2;
      vg.gain.value = v.g * norm;
      o.connect(vg); vg.connect(g); o.start(t); o.stop(end + 0.05);
    }));
  } catch (e) { /* sin audio */ }
}
export function click(accent) {
  try {
    const c = ac(), t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = accent ? 1500 : 1000;
    g.gain.setValueAtTime(0.15, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.06);
  } catch (e) { /* sin audio */ }
}
// Bajos y acordes de la izquierda: lengüetas secas (sin trémolo), bajo con su octava, como en el acordeón real.
const DRY = [{ dt: 0, g: 1 }, { dt: 3, g: 0.5 }];
export const bassTone = (pc, dur, when) => tone([hz(36 + pc), hz(48 + pc)], dur, 0.17, when, { voices: DRY });
export const chordTone = (pc, dur, when) => tone([hz(48 + pc), hz(52 + pc), hz(55 + pc)], Math.min(dur, 0.35), 0.06, when, { voices: DRY });
