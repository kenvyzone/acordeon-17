// Sonido: un acordeón sintético sencillo.
let ctx = null;
export const ac = () => {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
};
export const hz = m => 440 * 2 ** ((m - 69) / 12);

export function tone(fs, dur, vol, when = 0) {
  try {
    const c = ac(), t = c.currentTime + when, g = c.createGain(), f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 2400;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol, t + Math.max(0.04, dur - 0.06));
    g.gain.linearRampToValueAtTime(0, t + dur);
    f.connect(g); g.connect(c.destination);
    fs.forEach(fr => [-7, 7].forEach(dt => {
      const o = c.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = fr; o.detune.value = dt;
      o.connect(f); o.start(t); o.stop(t + dur + 0.05);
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
export const bassTone = (pc, dur, when) => tone([hz(36 + pc)], dur, 0.16, when);
export const chordTone = (pc, dur, when) => tone([hz(48 + pc), hz(52 + pc), hz(55 + pc)], dur, 0.07, when);
