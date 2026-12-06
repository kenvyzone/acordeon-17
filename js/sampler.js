// Instrumentos grabados (banco FluidR3 GM, licencia MIT) cargados nota por nota bajo demanda.
// Si no hay internet, cada función devuelve false y la app usa el sintetizador.
import { ac } from './audio.js';

const HOSTS = ['https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/', 'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/'];
export const GM = ['acoustic_grand_piano','bright_acoustic_piano','electric_grand_piano','honkytonk_piano','electric_piano_1','electric_piano_2','harpsichord','clavinet','celesta','glockenspiel','music_box','vibraphone','marimba','xylophone','tubular_bells','dulcimer','drawbar_organ','percussive_organ','rock_organ','church_organ','reed_organ','accordion','harmonica','tango_accordion','acoustic_guitar_nylon','acoustic_guitar_steel','electric_guitar_jazz','electric_guitar_clean','electric_guitar_muted','overdriven_guitar','distortion_guitar','guitar_harmonics','acoustic_bass','electric_bass_finger','electric_bass_pick','fretless_bass','slap_bass_1','slap_bass_2','synth_bass_1','synth_bass_2','violin','viola','cello','contrabass','tremolo_strings','pizzicato_strings','orchestral_harp','timpani','string_ensemble_1','string_ensemble_2','synth_strings_1','synth_strings_2','choir_aahs','voice_oohs','synth_choir','orchestra_hit','trumpet','trombone','tuba','muted_trumpet','french_horn','brass_section','synth_brass_1','synth_brass_2','soprano_sax','alto_sax','tenor_sax','baritone_sax','oboe','english_horn','bassoon','clarinet','piccolo','flute','recorder','pan_flute','blown_bottle','shakuhachi','whistle','ocarina','lead_1_square','lead_2_sawtooth','lead_3_calliope','lead_4_chiff','lead_5_charang','lead_6_voice','lead_7_fifths','lead_8_bass__lead','pad_1_new_age','pad_2_warm','pad_3_polysynth','pad_4_choir','pad_5_bowed','pad_6_metallic','pad_7_halo','pad_8_sweep','fx_1_rain','fx_2_soundtrack','fx_3_crystal','fx_4_atmosphere','fx_5_brightness','fx_6_goblins','fx_7_echoes','fx_8_scifi','sitar','banjo','shamisen','koto','kalimba','bagpipe','fiddle','shanai','tinkle_bell','agogo','steel_drums','woodblock','taiko_drum','melodic_tom','synth_drum','reverse_cymbal','guitar_fret_noise','breath_noise','seashore','bird_tweet','telephone_ring','helicopter','applause','gunshot'];
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const file = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);

const cache = new Map(); // "inst/midi" -> Promise<AudioBuffer|null>
let failed = false;

function get(inst, m) {
  m = Math.max(21, Math.min(108, m));
  const k = inst + '/' + m;
  if (!cache.has(k)) {
    const path = inst + '-mp3/' + file(m) + '.mp3';
    const tryHost = i => fetch(HOSTS[i] + path).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })
      .catch(e => { if (i + 1 < HOSTS.length) return tryHost(i + 1); throw e; });
    cache.set(k, tryHost(0)
      .then(b => new Promise((res, rej) => ac().decodeAudioData(b, res, rej)))
      .catch(() => { failed = true; cache.delete(k); return null; }));
  }
  return cache.get(k);
}
const ready = new Map(); // mismo índice, ya decodificado
export const instFor = program => GM[program] || 'acoustic_grand_piano';

// Descarga de antemano las notas que se van a usar. Devuelve true si todo cargó.
export async function preload(list, onProgress) {
  const todo = [...new Set(list.map(([i, m]) => i + '/' + Math.max(21, Math.min(108, m))))].filter(k => !ready.has(k));
  let done = 0;
  const queue = todo.slice();
  const worker = async () => {
    while (queue.length) {
      const k = queue.shift(), [i, m] = k.split('/');
      const b = await get(i, +m);
      if (b) ready.set(k, b);
      done++; onProgress && onProgress(done / todo.length);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return todo.every(k => ready.has(k));
}
export const has = (inst, m) => ready.has(inst + '/' + Math.max(21, Math.min(108, m)));

let comp = null, sess = null;
function dest() {
  const c = ac();
  if (!comp) { comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(c.destination); }
  if (!sess) { sess = c.createGain(); sess.connect(comp); }
  return sess;
}
// Calla de golpe todo lo que ya estaba programado (al darle Parar).
export function cut() {
  if (!sess) return;
  const s = sess, c = ac();
  sess = null;
  try { s.gain.setTargetAtTime(0, c.currentTime, 0.02); setTimeout(() => s.disconnect(), 200); } catch (e) { s.disconnect(); }
}

// Toca una nota grabada. Devuelve false si esa nota no está cargada.
export function play(inst, m, dur, vol, when = 0) {
  const k = inst + '/' + Math.max(21, Math.min(108, m)), b = ready.get(k);
  if (!b) { if (!cache.has(k)) get(inst, m).then(x => x && ready.set(k, x)); return false; }
  try {
    const c = ac(), t = c.currentTime + when, s = c.createBufferSource(), g = c.createGain();
    s.buffer = b;
    const clamped = Math.max(21, Math.min(108, m));
    if (clamped !== m) s.playbackRate.value = 2 ** ((m - clamped) / 12);
    const rel = 0.09, end = t + Math.max(0.05, dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.setValueAtTime(vol, end);
    g.gain.linearRampToValueAtTime(0.0001, end + rel);
    s.connect(g); g.connect(dest());
    s.start(t); s.stop(end + rel + 0.02);
    return true;
  } catch (e) { return false; }
}

// Batería sintética sencilla (el banco no trae batería GM): bombo, tarola y platillo.
let noise = null;
export function drum(m, vol, when = 0) {
  try {
    const c = ac(), t = c.currentTime + when, g = c.createGain();
    g.connect(dest());
    if (m === 35 || m === 36) {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
      g.gain.setValueAtTime(vol * 1.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      o.connect(g); o.start(t); o.stop(t + 0.2);
      return;
    }
    if (!noise) {
      noise = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = c.createBufferSource(), f = c.createBiquadFilter();
    s.buffer = noise;
    const hat = m === 42 || m === 44 || m === 46 || m >= 49;
    f.type = hat ? 'highpass' : 'bandpass'; f.frequency.value = hat ? 7000 : 1800; f.Q.value = hat ? 0.7 : 0.8;
    const len = m === 46 || m >= 49 ? 0.25 : hat ? 0.05 : 0.14;
    g.gain.setValueAtTime(vol * (hat ? 0.5 : 1.1), t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    s.connect(f); f.connect(g); s.start(t); s.stop(t + len + 0.02);
  } catch (e) { /* sin audio */ }
}
export const anyFailed = () => failed;
