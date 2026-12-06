// Lector de archivos MIDI (.mid, .midi, .kar) sin librerías.
const FAM = ['Piano','Percusión','Órgano','Guitarra','Bajo','Cuerdas','Ensamble','Metales','Saxofón / clarinete','Flauta','Sintetizador','Sintetizador','Efectos','Étnico','Percusión','Efectos'];
export function instrumentName(p) {
  if (p == null) return '';
  if (p === 21 || p === 23) return 'Acordeón';
  if (p === 22) return 'Armónica';
  if (p >= 24 && p <= 31) return 'Guitarra';
  return FAM[p >> 3] || '';
}

export function parseMidi(buf) {
  const d = new DataView(buf);
  let p = 0;
  const len = buf.byteLength;
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(p++); v = (v * 128) + (b & 0x7f); } while (b & 0x80); return v; };
  const text = (at, l) => { try { return new TextDecoder('latin1').decode(new Uint8Array(buf, at, l)).trim(); } catch (e) { return ''; } };

  // Algunos archivos traen cabecera RIFF (RMID)
  if (str(4) === 'RIFF') { const i = new Uint8Array(buf).findIndex((b, k) => b === 0x4d && d.getUint32(k) === 0x4d546864); if (i < 0) throw new Error('No es un archivo MIDI'); p = i; str(4); }
  else { p = 0; if (str(4) !== 'MThd') throw new Error('No es un archivo MIDI'); }
  const hl = u32(); u16(); const ntr = u16(); const div = u16(); p += hl - 6;
  if (div & 0x8000) throw new Error('Este MIDI usa tiempo SMPTE, no soportado');

  let tempo = null, ts = null, title = '';
  const raw = [], drums = [];
  for (let t = 0; t < ntr && p + 8 <= len; t++) {
    const id = str(4), l = u32(), end = Math.min(len, p + l);
    if (id !== 'MTrk') { p = end; continue; }
    let tick = 0, run = 0, name = '';
    const open = {}, byCh = {}, prog = {};
    while (p < end) {
      tick += vlq();
      let st = d.getUint8(p);
      if (st & 0x80) { p++; if (st < 0xF0) run = st; } else st = run;
      if (st === 0xFF) {
        const type = d.getUint8(p++), ml = vlq();
        if (type === 0x51 && tempo == null) tempo = 60000000 / ((d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2));
        else if (type === 0x58 && !ts) ts = [d.getUint8(p), 2 ** d.getUint8(p + 1)];
        else if (type === 0x03 && !name) name = text(p, ml);
        p += ml;
      } else if (st === 0xF0 || st === 0xF7) {
        p += vlq();
      } else {
        const hi = st & 0xF0, ch = st & 15;
        const a = d.getUint8(p++);
        const b = (hi === 0xC0 || hi === 0xD0) ? 0 : d.getUint8(p++);
        if (hi === 0x90 && b > 0) {
          (open[ch * 128 + a] = open[ch * 128 + a] || []).push(tick);
        } else if (hi === 0x80 || (hi === 0x90 && b === 0)) {
          const s = open[ch * 128 + a] && open[ch * 128 + a].shift();
          if (s != null && tick > s) (byCh[ch] = byCh[ch] || []).push({ midi: a, start: s / div, dur: (tick - s) / div });
        } else if (hi === 0xC0 && prog[ch] == null) prog[ch] = a;
      }
    }
    p = end;
    if (!title && name && !Object.keys(byCh).length) title = name;
    for (const ch of Object.keys(byCh)) {
      if (+ch === 9) { drums.push(...byCh[ch]); continue; } // batería: no es melodía, pero sirve de fondo
      raw.push({ name, ch: +ch, program: prog[ch], notes: byCh[ch].sort((x, y) => x.start - y.start) });
    }
  }
  const tracks = raw.map((r, i) => {
    const inst = instrumentName(r.program);
    const nm0 = /^(untitled|sin t[ií]tulo|track ?\d*|pista ?\d*)$/i.test(r.name || '') ? '' : r.name;
    const label = [nm0, inst].filter(Boolean).join(' · ') || ('Pista ' + (i + 1));
    return { name: label, notes: r.notes, program: r.program ?? 0, accordion: r.program === 21 || r.program === 23 || /acord|accord/i.test(r.name) };
  });
  return { tracks, drums: drums.sort((x, y) => x.start - y.start), bpm: tempo ? Math.round(tempo) : 100, ts: ts || [4, 4], title };
}
