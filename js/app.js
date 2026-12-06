import { EN, ES, pcOf, midiOf, midiName, parseText, toText, trackInfo, arrange } from './arrange.js';
import { parseMidi } from './midi.js';
import { parseMusicXML, readMXL } from './musicxml.js';
import { Listener, transcribe, recordAudio } from './pitch.js';
import { ac, tone, click, hz, bassTone, chordTone, cutSynth, unlockAudio } from './audio.js';
import { play as S_play, cut as S_cut, drum as S_drum, preload as S_preload, has as S_has, instFor } from './sampler.js';
import { BUILT } from './songs.js';
import { DEDICATORIA } from './config.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const BLACK = [1, 3, 6, 8, 10];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { toast('No se pudo guardar en este teléfono'); } }
};
let S = Object.assign({ low: 55, bass: 'F C G D', lang: 'es', sens: 5 }, LS.get('acd-set', {}));
let custom = LS.get('acd-songs', []);
const store = () => { LS.set('acd-set', S); LS.set('acd-songs', custom); };
const nm = pc => (S.lang === 'es' ? ES : EN)[pc];
const cols = () => S.bass.trim().split(/\s+/).slice(0, 4).map(t => ({ t, pc: pcOf(t) }));
const allSongs = () => [...BUILT, ...custom.map(c => ({ ...c, g: 'Tus canciones' }))];

let toastT;
function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- Vistas ---------- */
function showView(v) {
  $$('.view').forEach(x => { x.hidden = x.id !== 'v-' + v; });
  const tabV = v === 'import' ? 'canciones' : v;
  $$('.tab').forEach(b => b.classList.toggle('sel', b.dataset.v === tabV));
  window.scrollTo(0, 0);
  if (v !== 'practicar') stop();
}
$$('.tab').forEach(b => b.addEventListener('click', () => showView(b.dataset.v)));

/* ---------- Teclado ---------- */
const inRange = m => m >= S.low && m <= S.low + 16;
const keyNo = m => m - S.low + 1;
function keysHTML() {
  const whites = [];
  for (let i = 0; i < 17; i++) if (!BLACK.includes((S.low + i) % 12)) whites.push(i);
  const w = 100 / whites.length;
  let h = '', wi = 0;
  for (let i = 0; i < 17; i++) {
    const m = S.low + i;
    if (!BLACK.includes(m % 12)) { h += `<button class="w" data-m="${m}" style="left:${wi * w}%;width:${w}%"><span>${nm(m % 12)}</span><b>${i + 1}</b></button>`; wi++; }
    else h += `<button class="b" data-m="${m}" style="left:${wi * w - w * 0.32}%;width:${w * 0.64}%"><span>${nm(m % 12)}</span><b>${i + 1}</b></button>`;
  }
  return h;
}
function drawKeys() { $('#keys').innerHTML = keysHTML(); $('#edkeys').innerHTML = keysHTML(); }
function drawBass() {
  const c = cols();
  let h = '<span class="lab">Acorde</span>' + c.map((x, i) => `<button class="bt" data-r="la" data-i="${i}">${x.pc == null ? '?' : nm(x.pc)}</button>`).join('');
  h += '<span class="lab">Bajo</span>' + c.map((x, i) => `<button class="bt" data-r="lb" data-i="${i}">${x.pc == null ? '?' : nm(x.pc)}</button>`).join('');
  $('#lh').innerHTML = h;
  $('#chd').innerHTML = '<option value="">Sin cambio de acorde</option>' + c.map(x => `<option value="${esc(x.t)}">Acorde ${x.pc == null ? esc(x.t) : nm(x.pc)}</option>`).join('');
}

/* ---------- Reproductor ---------- */
let nextT = null, beatPos = 0, song = null, evs = [], idx = 0, playing = false, timer = null, metro = null, mode = 'esc';
let A = null, B = null, hits = [];

function evLabel(e) {
  if (e.kind === 'n') return { a: nm(e.midi % 12), b: inRange(e.midi) ? 'tecla ' + keyNo(e.midi) + (e.fold ? '↕' : '') : 'no cabe' };
  if (e.kind === 'r') return { a: '·', b: 'pausa' };
  return { a: e.pc == null ? '?' : nm(e.pc), b: e.kind === 'lb' ? 'bajo' : 'acorde' };
}
function drawStrip() {
  $('#strip').innerHTML = evs.map((e, i) => {
    const l = evLabel(e);
    let cl = '';
    if (e.kind === 'n' && (e.fold || !inRange(e.midi))) cl += ' out';
    if (e.kind === 'lb' || e.kind === 'la') cl += ' left';
    if (e.kind === 'r') cl += ' rest';
    if (A != null && i >= A && i <= (B ?? evs.length - 1)) cl += ' inab';
    return `<button class="chip${cl}" data-i="${i}">${l.a}<small>${l.b}</small></button>`;
  }).join('');
}
function markChip(i, ok) {
  const c = $('#strip').children[i];
  if (c) { c.classList.remove('ok', 'bad'); c.classList.add(ok ? 'ok' : 'bad'); }
}
function show(i) {
  const e = evs[i];
  $$('.keys .on, .lh .on, .lh .soft').forEach(b => b.classList.remove('on', 'soft'));
  $$('.chip.cur').forEach(b => b.classList.remove('cur'));
  if (!e) return;
  updSeek(i);
  const chip = $('#strip').children[i];
  if (chip) { chip.classList.add('cur'); const s = $('#strip'); s.scrollTo({ left: chip.offsetLeft - s.clientWidth / 2 + chip.clientWidth / 2, behavior: 'smooth' }); }
  const c = cols();
  if (e.kind === 'n') {
    const k = $(`#keys [data-m="${e.midi}"]`);
    if (k) k.classList.add('on');
    $('#big').textContent = nm(e.midi % 12);
    $('#sub').textContent = inRange(e.midi) ? `Tecla ${keyNo(e.midi)} · mano derecha${e.fold ? ' (movida de octava)' : ''}` : 'Esta nota no cabe en tu teclado';
  } else if (e.kind === 'r') {
    $('#big').textContent = '—'; $('#sub').textContent = 'Silencio, respira';
  } else {
    const ci = c.findIndex(x => x.pc === e.pc);
    const b = $(`.lh [data-r="${e.kind}"][data-i="${ci}"]`);
    if (b) b.classList.add('on');
    $('#big').textContent = e.pc == null ? '?' : nm(e.pc);
    $('#sub').textContent = (e.kind === 'lb' ? 'Botón de bajo' : 'Botón de acorde') + (ci < 0 ? ' (no está en tus bajos)' : ' · mano izquierda');
  }
  if (e.kind === 'n' && e.chord) {
    const pc = pcOf(e.chord), ci = c.findIndex(x => x.pc === pc);
    $$(`.lh [data-i="${ci}"]`).forEach(b => b.classList.add('soft'));
  }
  const nx = evs.slice(i + 1).filter(x => x.kind !== 'r').slice(0, 3).map(x => evLabel(x).a).join('  ·  ');
  $('#next').textContent = nx ? 'Sigue: ' + nx : 'Última nota';
}
const beatMs = () => 60000 / ((song.bpm || 90) * (+$('#tempo').value / 100));
// ---- Sonido: instrumentos grabados (sampler) con el sintetizador como respaldo ----
const leadInst = () => instFor(song.band ? song.band.lead : 21);
function playNote(inst, m, dur, vol, when) { if (!S_play(inst, m, dur, vol, when)) tone([hz(m)], dur, vol * 0.16, when); }
function playBass(pc, dur, when) { if (!S_play('acoustic_bass', 36 + pc, dur, 0.9, when)) bassTone(pc, dur, when); }
function playChord(pc, dur, when) {
  let ok = true;
  for (const k of [0, 4, 7]) ok = S_play('accordion', 60 + pc + k - (pc + k >= 7 ? 12 : 0), dur, 0.32, when) && ok;
  if (!ok) chordTone(pc, dur, when);
}
// Acompañamiento de polka (bajo-acorde) para canciones sin banda propia.
function accomp(e, sb, startBeat, at) {
  if (!$('#acomp').checked || band || !e.chord || evs.some(x => x.kind === 'lb' || x.kind === 'la')) return;
  const pc = pcOf(e.chord); if (pc == null) return;
  const end = startBeat + e.dur - 1e-6;
  for (let b = Math.ceil(startBeat * 2 - 1e-6) / 2; b < end; b += 0.5) {
    const when = at + (b - startBeat) * sb, k = Math.round(b * 2);
    if (k % 2 === 0) playBass((k / 2) % 2 === 0 ? pc : (pc + 7) % 12, sb * 0.45, when);
    else playChord(pc, sb * 0.3, when);
  }
}
// Banda de la canción original (bajo, bajo sexto, sax, batería) en la ventana de tiempo de este evento.
function bandWindow(b0, b1, sb, at) {
  if (!band || !$('#acomp').checked) return;
  for (const n of band.notes) {
    if (n.s < b0 - 1e-6) continue;
    if (n.s >= b1 - 1e-6) break;
    playNote(n.i, n.m, Math.max(0.06, n.d * sb * 0.95), n.v, at + (n.s - b0) * sb);
  }
  for (const n of band.drums) {
    if (n.s < b0 - 1e-6) continue;
    if (n.s >= b1 - 1e-6) break;
    S_drum(n.m, 0.35, at + (n.s - b0) * sb);
  }
}
function sound(e, sb, at) {
  const d = Math.max(0.08, e.dur * sb * 0.92);
  if (e.kind === 'n') playNote(leadInst(), e.midi, d, 0.85, at);
  else if (e.kind === 'lb' && e.pc != null) playBass(e.pc, d, at);
  else if (e.kind === 'la' && e.pc != null) playChord(e.pc, d, at);
}
let band = null;
function loadBand() {
  band = null;
  const b = song && song.band;
  if (!b) return;
  const notes = [];
  for (const t of b.tr) {
    const inst = instFor(t.p), v = t.p >= 32 && t.p <= 39 ? 0.75 : t.p >= 24 && t.p <= 31 ? 0.38 : 0.5;
    for (const x of t.n.split(';')) { const [s0, m, d] = x.split(',').map(Number); notes.push({ s: s0, m, d, i: inst, v }); }
  }
  const drums = b.dr ? b.dr.split(';').map(x => { const [s0, m] = x.split(',').map(Number); return { s: s0, m }; }) : [];
  notes.sort((x, y) => x.s - y.s); drums.sort((x, y) => x.s - y.s);
  band = { notes, drums };
}
// Descarga las notas grabadas que necesita la canción (la primera vez tarda unos segundos).
async function loadSounds() {
  const need = evs.filter(e => e.kind === 'n').map(e => [leadInst(), e.midi]);
  if (band && $('#acomp').checked) band.notes.forEach(n => need.push([n.i, n.m]));
  if (!band && evs.some(e => e.chord)) for (let pc = 0; pc < 12; pc++) need.push(['acoustic_bass', 36 + pc], ['accordion', 60 + pc]);
  if (need.every(([i, m]) => S_has(i, m))) return;
  const btn = $('#play');
  btn.disabled = true;
  await Promise.race([
    S_preload(need, f => { btn.textContent = `Cargando sonidos ${Math.round(f * 100)}%`; }),
    new Promise(r => setTimeout(r, 20000)),
  ]);
  btn.disabled = false;
}
const startIdx = () => A ?? 0;
const endIdx = () => B ?? evs.length - 1;
function stop() {
  playing = false; clearTimeout(timer); clearInterval(metro); S_cut(); cutSynth(); nextT = null;
  $('#play').textContent = idx > startIdx() && idx <= endIdx() ? '▶ Seguir' : '▶ Tocar';
}
function finishRun() {
  if (mic.on && mode === 'yo') {
    let n = 0, ok = 0;
    for (let i = startIdx(); i <= endIdx(); i++) if (evs[i].kind === 'n') { n++; if (hits[i]) ok++; }
    if (n) showScore(ok, n);
  }
}
function showScore(ok, n) {
  const pct = Math.round(ok / n * 100);
  const msg = pct >= 90 ? '¡Eres un crack!' : pct >= 70 ? '¡Muy bien, ya casi!' : pct >= 40 ? 'Vas bien, a darle otra vez.' : 'Bájale la velocidad y vuelve a intentar.';
  $('#score').hidden = false;
  $('#score').textContent = `Le atinaste a ${ok} de ${n} notas (${pct}%). ${msg}`;
}
function stepRun() {
  if (!playing) return;
  const e = evs[idx];
  show(idx);
  const sb = beatMs() / 1000, c = ac();
  if (nextT == null || nextT < c.currentTime) nextT = c.currentTime + 0.05;
  const at = nextT - c.currentTime;
  if (mode === 'esc') { sound(e, sb, at); accomp(e, sb, beatPos, at); }
  if (mode !== 'paso') bandWindow(beatPos, beatPos + e.dur, sb, at);
  beatPos += e.dur; nextT += e.dur * sb;
  // el reloj de audio manda; el temporizador solo despierta un poquito antes para programar lo siguiente
  const ms = Math.max(0, (nextT - c.currentTime - 0.06) * 1000);
  timer = setTimeout(() => {
    if (mode === 'yo' && mic.on && e.kind === 'n') markChip(idx, !!hits[idx]);
    idx++;
    if (idx > endIdx()) {
      finishRun();
      if ($('#loop').checked) { idx = startIdx(); hits = []; beatPos = beatAt(idx); if (mode === 'yo') { clearChips(); } }
      else { stop(); idx = startIdx(); show(idx); $('#play').textContent = '▶ Tocar'; return; }
    }
    stepRun();
  }, ms);
}
function clearChips() { $$('.chip.ok, .chip.bad').forEach(c => c.classList.remove('ok', 'bad')); }
const beatAt = i => evs.slice(0, i).reduce((s, e) => s + e.dur, 0);
async function play() {
  if (playing) { stop(); return; }
  if (!evs.length) return;
  unlockAudio();
  const c0 = ac();
  if (c0.state !== 'running') await Promise.race([c0.resume().catch(() => {}), new Promise(r => setTimeout(r, 1000))]);
  if (c0.state !== 'running') { toast('El teléfono no dejó prender el sonido. Toca ▶ otra vez.'); return; }
  if (mode !== 'paso') await loadSounds();
  if (idx < startIdx() || idx > endIdx()) idx = startIdx();
  playing = true; hits = []; clearChips(); $('#score').hidden = true; beatPos = beatAt(idx); nextT = null;
  $('#play').textContent = '⏸ Pausa';
  if (mode === 'yo') {
    let n = 0;
    const b = song.beats || 4;
    $('#big').textContent = b; $('#sub').textContent = 'Cuenta y entra…';
    click(true);
    metro = setInterval(() => {
      n++;
      if (n < b) { click(false); $('#big').textContent = b - n; }
      else if (n === b) { click(true); stepRun(); }
      else click((n - b) % b === 0);
    }, beatMs());
  } else stepRun();
}
function setSong(id) {
  stop();
  song = allSongs().find(s => s.id === id) || BUILT[0];
  evs = parseText(song.notes);
  loadBand();
  idx = 0; A = null; B = null; hits = [];
  $('#song').value = song.id;
  $('#score').hidden = true;
  seekSong = null; updateAB(); drawStrip(); show(0);
  $('#play').textContent = '▶ Tocar';
  LS.set('acd-last', song.id);
}
function drawSongs() {
  const g = {};
  allSongs().forEach(s => (g[s.g] = g[s.g] || []).push(s));
  const sel = $('#song'), v = song ? song.id : 'e1';
  sel.innerHTML = Object.keys(g).map(k => `<optgroup label="${esc(k)}">` + g[k].map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') + '</optgroup>').join('');
  sel.value = v;
  let h = '';
  if (custom.length) {
    h += custom.slice().reverse().map(c => `<li class="card"><button class="cmain" data-use="${esc(c.id)}"><span class="ico" aria-hidden="true">${c.band ? '🎺' : '🎵'}</span><span class="ct">${esc(c.name)}<small>${parseText(c.notes).filter(e => e.kind === 'n').length} notas${c.band ? ' · con banda' : ''}</small></span><span class="go" aria-hidden="true">▶</span></button><div class="cact"><button data-edit="${esc(c.id)}">✎ Corregir</button><button data-share="${esc(c.id)}">↗ Compartir</button><button data-del="${esc(c.id)}">✕ Quitar</button></div></li>`).join('');
  } else h += '<li class="empty">Todavía no tienes canciones tuyas. Dale a <b>Agregar una canción</b> arriba, o empieza con una de abajo.</li>';
  h += '<li class="grp">Para empezar (ya vienen en la app)</li>' + BUILT.map(s => `<li class="card mini"><button class="cmain" data-use="${s.id}"><span class="ico" aria-hidden="true">${/ejerc/i.test(s.g) ? '🎯' : '🎵'}</span><span class="ct">${esc(s.name)}<small>${esc(s.g)}</small></span><span class="go" aria-hidden="true">▶</span></button></li>`).join('');
  $('#clist').innerHTML = h;
}
function updateAB() {
  const a = A, b = B;
  $('#abInfo').textContent = a == null && b == null ? '' : `Practicando de la nota ${(a ?? 0) + 1} a la ${(b ?? evs.length - 1) + 1}.`;
}

$('#keys').addEventListener('pointerdown', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const m = +b.dataset.m;
  ac(); playNote('accordion', m, 0.45, 0.85, 0);
  b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 180);
  if (mode === 'paso' && evs[idx] && evs[idx].kind === 'n' && evs[idx].midi % 12 === m % 12) { markChip(idx, true); setTimeout(advancePaso, 200); }
});
$('#lh').addEventListener('click', ev => {
  const b = ev.target.closest('.bt'); if (!b) return;
  const c = cols()[+b.dataset.i]; if (!c || c.pc == null) return;
  b.dataset.r === 'lb' ? bassTone(c.pc, 0.4) : chordTone(c.pc, 0.4);
});
$('#strip').addEventListener('click', ev => {
  const b = ev.target.closest('.chip'); if (!b) return;
  idx = +b.dataset.i; show(idx);
  if (!playing) sound(evs[idx], 500);
});
$('#setA').addEventListener('click', () => { A = idx; if (B != null && B < A) B = null; updateAB(); drawStrip(); show(idx); });
$('#setB').addEventListener('click', () => { B = idx; if (A == null) A = 0; if (B < A) [A, B] = [B, A]; updateAB(); drawStrip(); show(idx); });
$('#clrAB').addEventListener('click', () => { A = null; B = null; updateAB(); drawStrip(); show(idx); });

const HELP = {
  esc: 'La app toca la canción y se ilumina la tecla que va. Solo escucha y fíjate.',
  paso: 'Toca en tu acordeón la tecla dorada. Con 🎤 prendido, la app te oye y pasa sola a la siguiente; sin micrófono, usa "Siguiente".',
  yo: 'Ahora tú tocas el acordeón y la app pone la banda. Prende 🎤 y al final te dice cuántas notas le atinaste.'
};
function setMode(m) {
  stop(); mode = m;
  $$('#mode button').forEach(x => x.classList.toggle('sel', x.dataset.m === m));
  $('#player').classList.toggle('stepmode', m === 'paso');
  $('#player').dataset.mode = m;
  $('#play').style.display = m === 'paso' ? 'none' : '';
  $('#modeHelp').textContent = HELP[m];
  $('#score').hidden = true; clearChips();
  if (m === 'paso' && evs[idx] && evs[idx].kind !== 'n') skipToNote();
  show(idx);
}
$('#mode').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) setMode(b.dataset.m); });
$('#play').addEventListener('click', play);
$('#nxt').addEventListener('click', () => { if (idx < evs.length - 1) idx++; show(idx); sound(evs[idx], 500); });
$('#prev').addEventListener('click', () => { if (idx > 0) idx--; show(idx); sound(evs[idx], 500); });
function syncSpeed() {
  const v = +$('#tempo').value;
  $('#tval').textContent = v + '%';
  $$('#speed button').forEach(b => b.classList.toggle('sel', +b.dataset.t === v));
}
$('#tempo').addEventListener('input', syncSpeed);
$('#speed').addEventListener('click', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  $('#tempo').value = b.dataset.t; syncSpeed();
});
$('#toSongs').addEventListener('click', () => showView('canciones'));

/* ---------- Moverse por la canción: inicio, atrás, adelante y barra ---------- */
const mmss = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
let totalBeats = 0, seekSong = null;
function updSeek(i) {
  const sk = $('#seek');
  if (seekSong !== song) { seekSong = song; sk.max = Math.max(0, evs.length - 1); totalBeats = beatAt(evs.length); }
  sk.value = i;
  const spb = 60 / (song.bpm || 90);
  $('#tNow').textContent = mmss(beatAt(i) * spb);
  $('#tEnd').textContent = mmss(totalBeats * spb);
}
function jumpTo(i) {
  const was = playing;
  if (was) stop();
  idx = Math.max(0, Math.min(evs.length - 1, i));
  if (mode === 'paso' && evs[idx] && evs[idx].kind !== 'n') skipToNote();
  show(idx);
  if (was) play();
  else $('#play').textContent = idx > startIdx() ? '▶ Seguir' : '▶ Tocar';
}
// brinco de unos 4 segundos (mínimo 8 tiempos)
function jumpBeats(d) {
  const step = Math.max(8, (song.beats || 4) * 2) * d;
  const target = beatAt(idx) + step;
  let b = 0, i = 0;
  while (i < evs.length - 1 && b + evs[i].dur <= target + 1e-6) { b += evs[i].dur; i++; }
  jumpTo(target <= 0 ? 0 : i);
}
$('#toStart').addEventListener('click', () => jumpTo(startIdx()));
$('#back').addEventListener('click', () => jumpBeats(-1));
$('#fwd').addEventListener('click', () => jumpBeats(1));
let resumeAfterSeek = false;
$('#seek').addEventListener('input', e => {
  // mientras arrastra solo se mueve la vista; al soltar sigue desde ahí si estaba tocando
  if (playing) { resumeAfterSeek = true; stop(); }
  idx = +e.target.value; show(idx);
});
$('#seek').addEventListener('change', e => {
  jumpTo(+e.target.value);
  if (resumeAfterSeek) { resumeAfterSeek = false; play(); }
});
$('#song').addEventListener('change', e => setSong(e.target.value));

/* ---------- Paso a paso con micrófono ---------- */
let pasoOk = 0, pasoN = 0;
function skipToNote() {
  while (idx <= endIdx() && evs[idx] && evs[idx].kind !== 'n') idx++;
}
function advancePaso() {
  idx++;
  skipToNote();
  if (idx > endIdx() || idx >= evs.length) {
    toast('¡Terminaste! 🎉');
    $('#score').hidden = false;
    $('#score').textContent = '¡Llegaste al final! Ahora intenta en "Toco yo" para tocarla a tiempo.';
    idx = startIdx(); skipToNote();
    setTimeout(clearChips, 1200);
  }
  needRelease = true;
  show(idx);
}

/* ---------- Micrófono ---------- */
const lis = new Listener();
const mic = { on: false };
let needRelease = false, lastWrong = 0;
const gate = () => 0.05 * Math.pow(0.6, S.sens - 1);
function onHeard(m, onset) {
  $$('.keys .heard').forEach(k => k.classList.remove('heard'));
  if (m == null) { $('#heard').innerHTML = 'Escuchando…'; needRelease = false; return; }
  const k = $(`#keys [data-m="${m}"]`) || $(`#keys [data-m="${S.low + (((m - S.low) % 12) + 12) % 12}"]`);
  if (k) k.classList.add('heard');
  $('#heard').innerHTML = `Estás tocando: <b>${nm(((m % 12) + 12) % 12)}</b>`;
  const e = evs[idx];
  if (!e || e.kind !== 'n') return;
  const match = ((m - e.midi) % 12 + 12) % 12 === 0;
  if (mode === 'paso') {
    if (match && (!needRelease || onset)) { markChip(idx, true); needRelease = true; setTimeout(advancePaso, 180); }
    else if (!match && Date.now() - lastWrong > 900) { lastWrong = Date.now(); $('#sub').textContent = `Esa fue ${nm(((m % 12) + 12) % 12)}; busca ${nm(e.midi % 12)} (tecla ${keyNo(e.midi)})`; }
    if (!match) needRelease = false;
  } else if (mode === 'yo' && playing && match) {
    hits[idx] = true;
  }
}
async function toggleMic() {
  if (mic.on) {
    lis.stop(); mic.on = false;
    $('#mic').classList.remove('sel'); $('#mic').textContent = '🎤 Escucharme';
    $('#heard').textContent = 'Micrófono apagado'; $('#lvl').style.width = '0';
    $$('.keys .heard').forEach(k => k.classList.remove('heard'));
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { toast('Este navegador no deja usar el micrófono'); return; }
  try {
    await lis.start(onHeard, gate(), v => { $('#lvl').style.width = (v * 100).toFixed(0) + '%'; });
    mic.on = true;
    $('#mic').classList.add('sel'); $('#mic').textContent = '🎤 Escuchando';
    $('#heard').textContent = 'Escuchando…';
    if (mode === 'esc') setMode('paso');
  } catch (err) {
    toast('No me diste permiso del micrófono. Actívalo en los permisos del navegador.');
  }
}
$('#mic').addEventListener('click', toggleMic);

/* ---------- Editor ---------- */
let rec = false, editingId = null;
function openEditor(s) {
  editingId = s && custom.some(c => c.id === s.id) ? s.id : null;
  $('#cname').value = s ? (editingId ? s.name : s.name + ' (mi versión)') : '';
  $('#ctext').value = s ? s.notes : '';
  $('#cbpm').value = s ? (s.bpm || 90) : 90;
  $('#cbeats').value = s ? (s.beats || 4) : 4;
  $('#edTitle').textContent = s ? 'Corregir: ' + s.name : 'Escribir una canción a mano';
  showView('canciones');
  $('#edWrap').open = true;
  $('#editor').scrollIntoView({ behavior: 'smooth' });
}
$('#editCur').addEventListener('click', () => openEditor(song));
$('#edkeys').addEventListener('pointerdown', ev => {
  const b = ev.target.closest('button'); if (!b) return;
  const m = +b.dataset.m;
  ac(); playNote('accordion', m, 0.4, 0.85, 0);
  b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 180);
  if (rec) {
    const ch = $('#chd').value;
    const ta = $('#ctext');
    ta.value = (ta.value.trim() + ' ' + midiName(m) + ':' + $('#dur').value + (ch ? '@' + ch : '')).trim();
    $('#chd').value = '';
  }
});
$('#rec').addEventListener('click', e => { rec = !rec; e.currentTarget.classList.toggle('sel', rec); e.currentTarget.textContent = rec ? '● Grabando…' : '● Grabar'; });
$('#rest').addEventListener('click', () => { const ta = $('#ctext'); ta.value = (ta.value.trim() + ' -:' + $('#dur').value).trim(); });
$('#undo').addEventListener('click', () => { const ta = $('#ctext'); ta.value = ta.value.trim().split(/\s+/).slice(0, -1).join(' '); });
$('#cnew').addEventListener('click', () => openEditor(null));
$('#csave').addEventListener('click', e => {
  const n = $('#cname').value.trim(), t = $('#ctext').value.trim();
  if (!n || !t) { toast('Falta el nombre o las notas'); return; }
  const bpm = Math.max(30, Math.min(260, +$('#cbpm').value || 90)), beats = Math.max(2, Math.min(12, +$('#cbeats').value || 4));
  let id = editingId;
  if (id) Object.assign(custom.find(c => c.id === id), { name: n, notes: t, bpm, beats });
  else { id = 'c' + Date.now(); custom.push({ id, name: n, bpm, beats, notes: t }); }
  store(); drawSongs(); setSong(id); openEditor(null);
  toast('¡Guardada!');
  showView('practicar');
});
function download(name, obj) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
const fileSafe = s => s.replace(/[^\wáéíóúñÁÉÍÓÚÑ -]/g, '').trim().replace(/\s+/g, '_') || 'cancion';
async function share(c) {
  const obj = { app: 'acordeon17', v: 1, songs: [{ name: c.name, bpm: c.bpm, beats: c.beats, notes: c.notes, ...(c.band ? { band: c.band } : {}) }] };
  const file = new File([JSON.stringify(obj)], fileSafe(c.name) + '.json', { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: c.name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  download(file.name, obj);
}
$('#clist').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  const { use, edit, del, share: sh } = t.dataset;
  if (use) { setSong(use); showView('practicar'); }
  if (edit) openEditor(custom.find(c => c.id === edit));
  if (sh) share(custom.find(c => c.id === sh));
  if (del) {
    if (t.dataset.sure) {
      custom = custom.filter(c => c.id !== del); store();
      if (song && song.id === del) song = null;
      drawSongs(); if (!song) setSong('e1');
    } else { t.dataset.sure = 1; t.textContent = '¿Seguro?'; }
  }
});

/* ---------- Importar ---------- */
let imp = null, audioBuf = null;
$('#goImport').addEventListener('click', () => { resetImport(); showView('import'); });
$('#impBack').addEventListener('click', () => showView('canciones'));
function resetImport() {
  imp = null; audioBuf = null;
  $('#audioBox').hidden = true; $('#trackBox').hidden = true; $('#impMsg').textContent = ''; $('#file').value = '';
}
const impMsg = t => { $('#impMsg').textContent = t; };
$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  $('#audioBox').hidden = true; $('#trackBox').hidden = true;
  impMsg('Leyendo ' + f.name + '…');
  const base = f.name.replace(/\.[^.]+$/, '').replace(/\s*\([^)]*\.(com|net|org|mx)[^)]*\)/gi, '').replace(/_+/g, ' ').replace(/\s+-\s+/g, ' - ').replace(/\s+/g, ' ').trim();
  try {
    const buf = await f.arrayBuffer();
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    const head = new Uint8Array(buf.slice(0, 4));
    const sig = String.fromCharCode(...head);
    if (sig === 'MThd' || ['mid', 'midi', 'kar', 'rmi'].includes(ext)) {
      const r = parseMidi(buf);
      startTracks(r, r.title || base);
    } else if (ext === 'mxl' || (sig.startsWith('PK') && ext !== 'json')) {
      const r = await readMXL(buf);
      startTracks(r, r.title || base);
    } else if (['xml', 'musicxml'].includes(ext)) {
      const r = parseMusicXML(new TextDecoder().decode(buf));
      startTracks(r, r.title || base);
    } else if (ext === 'json') {
      importJSON(new TextDecoder().decode(buf));
    } else {
      await startAudio(buf, base);
    }
  } catch (err) {
    console.error(err);
    impMsg('No pude abrir ese archivo: ' + (err.message || err));
  }
});
function importJSON(text) {
  const o = JSON.parse(text);
  const list = o.songs || (o.notes ? [o] : []);
  if (!list.length) throw new Error('No trae canciones');
  let lastId;
  list.forEach((s, i) => {
    if (!s.notes || !s.name) return;
    lastId = 'c' + Date.now() + i;
    custom.push({ id: lastId, name: String(s.name).slice(0, 80), bpm: +s.bpm || 90, beats: +s.beats || 4, notes: String(s.notes), ...(s.band && Array.isArray(s.band.tr) ? { band: s.band } : {}) });
  });
  store(); drawSongs();
  if (lastId) { setSong(lastId); toast(list.length > 1 ? `Se agregaron ${list.length} canciones` : '¡Canción agregada!'); showView('practicar'); }
}

async function startAudio(buf, name) {
  impMsg('Abriendo el audio…');
  audioBuf = await ac().decodeAudioData(buf.slice(0));
  const d = audioBuf.duration;
  $('#audioInfo').textContent = `Dura ${Math.floor(d / 60)}:${String(Math.floor(d % 60)).padStart(2, '0')}. Escoge el pedazo donde suena el acordeón.`;
  $('#aFrom').value = 0;
  $('#aTo').value = Math.min(30, Math.floor(d * 2) / 2);
  $('#audioBox').hidden = false;
  $('#audioBox').dataset.name = name;
  impMsg('');
  $('#audioBox').scrollIntoView({ behavior: 'smooth' });
}
let aSrc = null;
$('#aPlay').addEventListener('click', e => {
  if (aSrc) { try { aSrc.stop(); } catch (x) { /* ya */ } aSrc = null; e.currentTarget.textContent = '▶ Escuchar ese pedazo'; return; }
  if (!audioBuf) return;
  const c = ac(), from = +$('#aFrom').value || 0, to = Math.min(+$('#aTo').value || audioBuf.duration, audioBuf.duration);
  aSrc = c.createBufferSource(); aSrc.buffer = audioBuf; aSrc.connect(c.destination);
  const btn = e.currentTarget;
  aSrc.onended = () => { aSrc = null; btn.textContent = '▶ Escuchar ese pedazo'; };
  aSrc.start(0, from, Math.max(0.5, to - from));
  btn.textContent = '■ Parar';
});
let taps = [];
$('#aTap').addEventListener('click', () => {
  const now = performance.now();
  if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
  taps.push(now); if (taps.length > 8) taps.shift();
  click(false);
  if (taps.length >= 3) {
    const avg = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
    $('#aBpm').value = Math.round(60000 / avg);
  }
});
$('#aGo').addEventListener('click', async e => {
  if (!audioBuf) return;
  const btn = e.currentTarget; btn.disabled = true;
  const bar = $('#aBar'); bar.hidden = false;
  const bpm = Math.max(40, Math.min(240, +$('#aBpm').value || 100));
  try {
    const notes = await transcribe(audioBuf, { from: +$('#aFrom').value || 0, to: +$('#aTo').value || null, bpm, onProgress: p => { bar.firstElementChild.style.width = (p * 100).toFixed(0) + '%'; } });
    if (notes.length < 3) { impMsg(''); toast('No encontré una melodía clara. Prueba otro pedazo o súbele el volumen.'); return; }
    startTracks({ tracks: [{ name: 'Melodía detectada del audio', notes, accordion: true }], bpm, ts: [4, 4] }, $('#audioBox').dataset.name || 'Canción del audio');
  } catch (err) {
    console.error(err); toast('No pude sacar las notas: ' + (err.message || err));
  } finally { btn.disabled = false; setTimeout(() => { bar.hidden = true; }, 600); }
});
let recSess = null;
$('#recAudio').addEventListener('click', async e => {
  const btn = e.currentTarget;
  if (recSess) { recSess.stop(); return; }
  if (!window.MediaRecorder) { toast('Este navegador no puede grabar audio'); return; }
  try {
    recSess = await recordAudio(90, s => { btn.textContent = `■ Detener grabación (${Math.floor(s)} s)`; });
    btn.classList.add('sel');
    const buf = await recSess.done;
    recSess = null; btn.classList.remove('sel'); btn.textContent = '🎙️ Grabar audio con el micrófono (hasta 90 s)';
    await startAudio(buf, 'Grabación ' + new Date().toLocaleDateString('es-MX'));
  } catch (err) {
    recSess = null; btn.textContent = '🎙️ Grabar audio con el micrófono (hasta 90 s)';
    toast('No pude usar el micrófono: ' + (err.message || err));
  }
});

// Guarda el resto de la canción (bajo, bajo sexto, sax, batería...) para tocarlo de fondo, en el mismo tono que la melodía.
function makeBand(im, res) {
  const q = x => Math.round(x * 96) / 96, o = res.offset || 0, sh = res.shift || 0;
  const enc = notes => notes.filter(n => n.start + n.dur > o && n.dur >= 0.03)
    .map(n => [q(Math.max(0, n.start - o)), n.midi + sh, q(Math.max(0.05, n.dur))].join(',')).join(';');
  const tr = im.tracks.map((t, i) => i === im.sel ? null : { p: t.program ?? 0, n: enc(t.notes) }).filter(t => t && t.n);
  const dr = (im.drums || []).filter(n => n.start >= o).map(n => [q(n.start - o), n.midi].join(',')).join(';');
  if (!tr.length && !dr) return null;
  return { tr, dr, lead: im.tracks[im.sel].program ?? 21 };
}
function startTracks(r, name) {
  if (!r.tracks.length) throw new Error('El archivo no trae notas');
  const scored = r.tracks.map((t, i) => {
    const inf = trackInfo(t);
    const avg = t.notes.reduce((s, n) => s + n.midi, 0) / t.notes.length;
    return { i, t, inf, score: (t.accordion ? 1000 : 0) + (/melod|voz|voice|vocal|lead|requinto|canto|solo/i.test(t.name) ? 500 : 0) + Math.min(400, inf.count) * 0.3 + avg };
  });
  const best = scored.slice().sort((a, b) => b.score - a.score)[0].i;
  imp = { ...r, all: r.tracks.flatMap(t => t.notes), sel: best, name };
  $('#iName').value = name;
  $('#iBpm').value = r.bpm;
  $('#tracks').innerHTML = scored.map(({ i, t, inf }) => `<label class="${i === best ? 'sel' : ''}"><input type="radio" name="trk" value="${i}" ${i === best ? 'checked' : ''}><span>${i === best ? '★ ' : ''}${esc(t.name)}<small>${inf.count} notas · de ${nm(inf.lo % 12)}${Math.floor(inf.lo / 12) - 1} a ${nm(inf.hi % 12)}${Math.floor(inf.hi / 12) - 1}</small></span></label>`).join('');
  $('#iShift').innerHTML = '<option value="auto">Automático (recomendado)</option>' + Array.from({ length: 13 }, (_, k) => k - 6).map(s => `<option value="${s}">${s === 0 ? 'Original' : (s > 0 ? '+' : '') + s + ' semitonos'}</option>`).join('');
  $('#iPick').value = 'high';
  $('#trackBox').hidden = false;
  impMsg(r.tracks.length > 1 ? `Encontré ${r.tracks.length} pistas. Ya marqué la que creo que es la melodía.` : '');
  recompute();
  $('#trackBox').scrollIntoView({ behavior: 'smooth' });
}
function recompute() {
  if (!imp) return;
  const sv = $('#iShift').value;
  const hasBand = imp.tracks.length > 1 || (imp.drums && imp.drums.length > 0);
  const r = arrange({ track: imp.tracks[imp.sel], all: imp.all, low: S.low, cols: cols(), ts: imp.ts, pick: $('#iPick').value, shift: sv === 'auto' ? null : +sv, capRests: !hasBand });
  imp.res = r;
  if (!r) { $('#iStats').textContent = 'Esa pista no trae melodía.'; $('#iStrip').innerHTML = ''; return; }
  const n = r.events.filter(e => e.kind === 'n').length, folded = r.events.filter(e => e.fold).length;
  const tono = r.shift === 0 ? 'en su tono original' : `${r.shift > 0 ? 'subida' : 'bajada'} ${Math.abs(r.shift)} semitono${Math.abs(r.shift) > 1 ? 's' : ''}`;
  const ch = r.chords.length ? `Acordes de la izquierda: ${r.chords.map(t => nm(pcOf(t))).join(', ')}.` : 'No encontré acordes claros para la izquierda.';
  $('#iStats').innerHTML = `<b>${n} notas</b>, ${tono}. ${folded ? `${folded} nota${folded > 1 ? 's' : ''} no cabían y se movieron de octava.` : 'Todas caben en tu teclado. 👌'} ${ch}`;
  $('#iStrip').innerHTML = r.events.slice(0, 60).map(e => {
    const l = evLabel(e);
    return `<span class="chip${e.fold ? ' out' : ''}${e.kind === 'r' ? ' rest' : ''}" style="border:1px solid var(--line)">${l.a}<small>${l.b}</small></span>`;
  }).join('') + (r.events.length > 60 ? `<span class="chip">…<small>+${r.events.length - 60}</small></span>` : '');
}
$('#tracks').addEventListener('change', e => {
  imp.sel = +e.target.value;
  $$('#tracks label').forEach(l => l.classList.toggle('sel', l.querySelector('input').checked));
  recompute();
});
$('#iPick').addEventListener('change', recompute);
$('#iShift').addEventListener('change', recompute);
$('#iPrev').addEventListener('click', () => {
  if (!imp || !imp.res) return;
  const spb = 60 / (Math.max(30, +$('#iBpm').value || 100) * 0.8);
  let t = 0.05;
  for (const e of imp.res.events) {
    if (t > 12) break;
    if (e.kind === 'n') playNote('accordion', e.midi, Math.max(0.08, e.dur * spb * 0.92), 0.85, t);
    t += e.dur * spb;
  }
});
$('#iSave').addEventListener('click', () => {
  if (!imp || !imp.res) return;
  const name = $('#iName').value.trim() || 'Canción nueva';
  const id = 'c' + Date.now();
  const band = makeBand(imp, imp.res);
  custom.push({ id, name, bpm: Math.max(30, Math.min(260, +$('#iBpm').value || 100)), beats: imp.ts[0] || 4, notes: toText(imp.res.events), ...(band ? { band } : {}) });
  store(); drawSongs(); setSong(id);
  $('#tempo').value = 50; syncSpeed();
  resetImport();
  showView('practicar');
  toast('¡Lista! Empieza en "Escuchar" a velocidad lenta.');
});

/* ---------- Ajustes ---------- */
$('#low').value = String(S.low); $('#bass').value = S.bass; $('#lang').value = S.lang; $('#sens').value = S.sens;
$('#low').addEventListener('change', e => { S.low = +e.target.value; store(); drawKeys(); drawStrip(); show(idx); });
$('#bass').addEventListener('change', e => { S.bass = e.target.value.trim() || 'F C G D'; store(); drawBass(); show(idx); });
$('#lang').addEventListener('change', e => { S.lang = e.target.value; store(); drawKeys(); drawBass(); drawStrip(); drawSongs(); show(idx); });
$('#sens').addEventListener('change', e => { S.sens = +e.target.value; store(); lis.gate = gate(); });
$('#bkDown').addEventListener('click', () => download('acordeon17-respaldo.json', { app: 'acordeon17', v: 1, settings: S, songs: custom }));
$('#bkUp').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const o = JSON.parse(await f.text());
    const list = (o.songs || []).filter(s => s.notes && s.name);
    const have = new Set(custom.map(c => c.name + '|' + c.notes));
    let n = 0;
    list.forEach((s, i) => { if (!have.has(s.name + '|' + s.notes)) { custom.push({ id: 'c' + Date.now() + i, name: s.name, bpm: +s.bpm || 90, beats: +s.beats || 4, notes: s.notes, ...(s.band ? { band: s.band } : {}) }); n++; } });
    store(); drawSongs();
    $('#bkMsg').textContent = n ? `Se recuperaron ${n} canciones.` : 'Ya tenías todas esas canciones.';
  } catch (err) { $('#bkMsg').textContent = 'Ese archivo no es un respaldo válido.'; }
  e.target.value = '';
});
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; $('#install').hidden = false; });
$('#install').addEventListener('click', async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall = null; $('#install').hidden = true; });

/* ---------- Dedicatoria ---------- */
if (!LS.get('acd-splash', false)) {
  const d = DEDICATORIA;
  $('#spTitle').textContent = d.para ? `¡Feliz Navidad, ${d.para}!` : '¡Feliz Navidad!';
  $('#spMsg').textContent = d.mensaje;
  $('#spFrom').textContent = d.de ? 'Con cariño, ' + d.de : '';
  $('#splash').hidden = false;
  $('#spGo').addEventListener('click', () => { $('#splash').hidden = true; LS.set('acd-splash', true); ac(); });
}

/* ---------- Arranque ---------- */
drawKeys(); drawBass(); drawSongs(); setMode('esc'); syncSpeed();
setSong(LS.get('acd-last', 'e1'));
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
