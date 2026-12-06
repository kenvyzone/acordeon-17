// Notas, formato de texto y acomodo de una pista al teclado de 17 teclas.
export const ES = ["Do","Do#","Re","Re#","Mi","Fa","Fa#","Sol","Sol#","La","La#","Si"];
export const EN = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const PCM = { C:0, D:2, E:4, F:5, G:7, A:9, B:11 };

export const pcOf = s => {
  const m = /^([A-G])([#b]?)/.exec(s || '');
  if (!m) return null;
  return (PCM[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? 11 : 0)) % 12;
};
export const midiOf = s => {
  const m = /^([A-G][#b]?)(-?\d)$/.exec(s);
  if (!m) return null;
  return 12 * (+m[2] + 1) + pcOf(m[1]);
};
export const midiName = m => EN[m % 12] + (Math.floor(m / 12) - 1);
const fmt = d => String(+(+d).toFixed(3));

// Texto -> eventos. Ej: "G3:1@C A3:.5 -:1 LB-C:.5 LA-C:.5"
export function parseText(txt) {
  let ch = null;
  return (txt || '').trim().split(/\s+/).filter(Boolean).map(t => {
    const [main, c] = t.split('@');
    const [n, d] = main.split(':');
    const ev = { dur: parseFloat(d) || 1 };
    if (c) ch = c;
    ev.chord = ch;
    if (n.startsWith('LB-') || n.startsWith('LA-')) {
      ev.kind = n[1] === 'B' ? 'lb' : 'la';
      ev.tok = n.slice(3);
      ev.pc = pcOf(ev.tok);
    } else if (n === '-') {
      ev.kind = 'r';
    } else {
      const fold = n.endsWith('*');
      ev.midi = midiOf(fold ? n.slice(0, -1) : n);
      ev.kind = ev.midi == null ? 'r' : 'n';
      if (fold) ev.fold = true;
    }
    return ev;
  });
}

export function toText(evs) {
  let last = null;
  return evs.map(e => {
    let t;
    if (e.kind === 'n') t = midiName(e.midi) + (e.fold ? '*' : '');
    else if (e.kind === 'r') t = '-';
    else t = (e.kind === 'lb' ? 'LB-' : 'LA-') + (e.tok || EN[e.pc]);
    t += ':' + fmt(e.dur);
    if (e.chord && e.chord !== last) { t += '@' + e.chord; last = e.chord; }
    return t;
  }).join(' ');
}

export function trackInfo(t) {
  if (!t.notes.length) return { count: 0 };
  let lo = 127, hi = 0;
  for (const n of t.notes) { lo = Math.min(lo, n.midi); hi = Math.max(hi, n.midi); }
  return { count: t.notes.length, lo, hi };
}

// De una pista (posiblemente con acordes) saca una sola línea de melodía.
export function melodyFrom(notes, { pick = 'high', grid = 0.25 } = {}) {
  const q = x => Math.round(x / grid) * grid;
  const groups = new Map();
  for (const n of notes) {
    if (n.dur < 0.06 || n.midi < 24) continue; // notas fantasma o de control, no son melodía
    const s = q(n.start);
    const g = groups.get(s);
    if (!g || (pick === 'high' ? n.midi > g.midi : n.midi < g.midi)) groups.set(s, { ...n, start: s });
  }
  const arr = [...groups.values()].sort((a, b) => a.start - b.start);
  const out = [];
  for (let i = 0; i < arr.length; i++) {
    const n = arr[i];
    const next = i + 1 < arr.length ? arr[i + 1].start : Infinity;
    let end = Math.min(Math.max(q(n.start + n.dur), n.start + grid), next);
    if (end > n.start) out.push({ midi: n.midi, start: n.start, dur: end - n.start });
  }
  return out;
}

function chordWindows(all, measure, offset) {
  const total = all.reduce((m, n) => Math.max(m, n.start + n.dur), 0);
  const wins = [];
  for (let s = offset; s < total; s += measure) wins.push({ start: s, w: new Float32Array(12) });
  for (const n of all) {
    const a = n.start, b = n.start + n.dur;
    const i0 = Math.max(0, Math.floor((a - offset) / measure)), i1 = Math.min(wins.length - 1, Math.floor((b - offset - 1e-6) / measure));
    for (let i = i0; i <= i1; i++) {
      const ws = wins[i].start, ov = Math.min(b, ws + measure) - Math.max(a, ws);
      if (ov > 0) wins[i].w[n.midi % 12] += ov * (n.midi < 52 ? 2 : 1);
    }
  }
  return wins;
}

function bestChord(w, shift, cols) {
  let total = 0;
  for (const v of w) total += v;
  if (total <= 0) return null;
  let best = null;
  for (const c of cols) {
    if (c.pc == null) continue;
    const at = k => w[((c.pc - shift + k) % 12 + 12) % 12];
    const explained = at(0) * 1.2 + at(4) + at(7) - at(3) * 0.6;
    if (!best || explained > best.score) best = { tok: c.t, score: explained, frac: Math.max(0, explained) / (total * 1.2) };
  }
  return best;
}

function bestOctave(mel, shift, low) {
  let best = { o: 0, n: -1 };
  for (const o of [0, -1, 1, -2, 2, -3, 3]) {
    const s = shift + 12 * o;
    let n = 0;
    for (const x of mel) if (x.midi + s >= low && x.midi + s <= low + 16) n++;
    if (n > best.n) best = { o, n };
  }
  return best;
}

// Acomoda una pista al teclado: elige transporte, dobla notas que no caben y propone acordes de la izquierda.
export function arrange({ track, all, low, cols, ts = [4, 4], pick = 'high', shift = null, capRests = true }) {
  const mel = melodyFrom(track.notes, { pick });
  if (!mel.length) return null;
  const measure = ts[0] * 4 / ts[1];
  const offset = Math.floor(mel[0].start / measure) * measure;
  const wins = chordWindows(all.filter(n => n.start + n.dur > offset), measure, offset);

  const evalShift = s => {
    const o = bestOctave(mel, s, low);
    let fit = 0, n = 0;
    for (const w of wins) { const b = bestChord(w.w, s, cols); if (b) { fit += b.frac; n++; } }
    return { s, o: o.o, inFrac: o.n / mel.length, fit: n ? fit / n : 0 };
  };
  let pickRes;
  if (shift == null) {
    let best = null;
    for (let s = -6; s <= 6; s++) {
      const r = evalShift(s);
      r.score = r.inFrac * 0.6 + r.fit * 0.4 + (s === 0 ? 0.03 : 0) - Math.abs(s) * 0.002;
      if (!best || r.score > best.score) best = r;
    }
    pickRes = best;
  } else pickRes = evalShift(shift);

  const total = pickRes.s + 12 * pickRes.o;
  const events = [];
  let cursor = offset;
  for (const n of mel) {
    // Sin banda de fondo, los silencios largos (cuando canta la voz) se recortan a 2 compases para no esperar de más.
    // Con banda se respetan completos, para que todo vaya a tiempo con la grabación.
    if (n.start > cursor + 1e-6) events.push({ kind: 'r', dur: capRests ? Math.min(n.start - cursor, measure * 2) : n.start - cursor, start: cursor });
    let m = n.midi + total, fold = false;
    while (m < low) { m += 12; fold = true; }
    while (m > low + 16) { m -= 12; fold = true; }
    const e = { kind: 'n', midi: m, dur: n.dur, start: n.start };
    if (fold) e.fold = true;
    events.push(e);
    cursor = n.start + n.dur;
  }
  const used = new Set();
  let last = null;
  for (const w of wins) {
    const b = bestChord(w.w, pickRes.s, cols);
    if (!b || b.frac < 0.25) continue;
    const e = events.find(x => x.kind === 'n' && x.start >= w.start - 1e-6 && x.start < w.start + measure);
    if (e && b.tok !== last) { e.chord = b.tok; last = b.tok; }
    if (e) used.add(b.tok);
  }
  let cur = null;
  for (const e of events) { if (e.chord) cur = e.chord; else e.chord = cur; delete e.start; }
  return { events, offset, shift: pickRes.s, oct: pickRes.o, inFrac: pickRes.inFrac, fit: pickRes.fit, chords: [...used] };
}
