// Lector de partituras MusicXML (.xml, .musicxml) y comprimidas (.mxl).
const PC = { C:0, D:2, E:4, F:5, G:7, A:9, B:11 };

async function unzip(buf) {
  const d = new DataView(buf);
  let e = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (d.getUint32(i, true) === 0x06054b50) { e = i; break; }
  }
  if (e < 0) throw new Error('El archivo .mxl está dañado');
  const n = d.getUint16(e + 10, true), cd = d.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const files = {};
  let p = cd;
  for (let k = 0; k < n; k++) {
    const method = d.getUint16(p + 10, true), csize = d.getUint32(p + 20, true);
    const nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), lo = d.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nl));
    files[name] = { method, csize, lo };
    p += 46 + nl + xl + cl;
  }
  const read = async name => {
    const f = files[name];
    const start = f.lo + 30 + d.getUint16(f.lo + 26, true) + d.getUint16(f.lo + 28, true);
    const raw = new Uint8Array(buf, start, f.csize);
    if (f.method === 0) return dec.decode(raw);
    if (f.method === 8) {
      if (typeof DecompressionStream === 'undefined') throw new Error('Tu navegador no puede abrir .mxl; exporta la partitura como .musicxml sin comprimir');
      const out = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      return dec.decode(out);
    }
    throw new Error('Compresión no soportada en el .mxl');
  };
  return { names: Object.keys(files), read };
}

export async function readMXL(buf) {
  const z = await unzip(buf);
  let root = null;
  if (z.names.includes('META-INF/container.xml')) {
    const m = /full-path="([^"]+)"/.exec(await z.read('META-INF/container.xml'));
    if (m) root = m[1];
  }
  if (!root) root = z.names.find(n => !n.startsWith('META-INF') && /\.(xml|musicxml)$/i.test(n));
  if (!root) throw new Error('No encontré la partitura dentro del .mxl');
  return parseMusicXML(await z.read(root));
}

const num = (el, sel) => { const x = el.querySelector(sel); return x ? parseFloat(x.textContent) : NaN; };

export function parseMusicXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('La partitura no se pudo leer');
  if (doc.documentElement.nodeName === 'score-timewise') throw new Error('Formato "timewise" no soportado; expórtala de nuevo como MusicXML normal');
  const names = {};
  doc.querySelectorAll('score-part').forEach(sp => {
    const pn = sp.querySelector('part-name');
    names[sp.getAttribute('id')] = (pn && pn.textContent.trim()) || sp.getAttribute('id');
  });
  const tEl = doc.querySelector('work-title') || doc.querySelector('movement-title');
  let bpm = null, ts = null;
  const tracks = [];
  for (const part of doc.querySelectorAll('part')) {
    let div = 1, t = 0, lastStart = 0;
    const notes = [], ties = {};
    for (const meas of part.children) {
      if (meas.nodeName !== 'measure') continue;
      for (const el of meas.children) {
        switch (el.nodeName) {
          case 'attributes': {
            const dv = num(el, 'divisions'); if (dv > 0) div = dv;
            const tm = el.querySelector('time');
            if (tm && !ts) { const b = num(tm, 'beats'), bt = num(tm, 'beat-type'); if (b && bt) ts = [b, bt]; }
            break;
          }
          case 'sound': if (!bpm && el.getAttribute('tempo')) bpm = +el.getAttribute('tempo'); break;
          case 'direction': { const s = el.querySelector('sound[tempo]'); if (s && !bpm) bpm = +s.getAttribute('tempo'); break; }
          case 'backup': t -= (num(el, 'duration') || 0) / div; break;
          case 'forward': t += (num(el, 'duration') || 0) / div; break;
          case 'note': {
            if (el.querySelector('grace')) break;
            const isChord = !!el.querySelector('chord');
            const dur = (num(el, 'duration') || 0) / div;
            const start = isChord ? lastStart : t;
            if (!isChord) { lastStart = t; t += dur; }
            const p = el.querySelector('pitch');
            if (!p || el.querySelector('rest')) break;
            const step = p.querySelector('step').textContent.trim();
            const alt = Math.round(num(p, 'alter') || 0), oct = num(p, 'octave');
            const midi = 12 * (oct + 1) + PC[step] + alt;
            const tieT = [...el.querySelectorAll('tie')].map(x => x.getAttribute('type'));
            if (tieT.includes('stop') && ties[midi]) {
              ties[midi].dur += dur;
              if (!tieT.includes('start')) delete ties[midi];
            } else {
              const n = { midi, start, dur };
              notes.push(n);
              if (tieT.includes('start')) ties[midi] = n;
            }
            break;
          }
        }
      }
    }
    if (notes.length) {
      const name = names[part.getAttribute('id')] || 'Parte';
      tracks.push({ name, notes: notes.sort((a, b) => a.start - b.start), accordion: /acord|accord/i.test(name) });
    }
  }
  return { tracks, bpm: bpm ? Math.round(bpm) : 100, ts: ts || [4, 4], title: tEl ? tEl.textContent.trim() : '' };
}
