// Ejercicios y canciones que ya vienen en la app.
const rep = (s, n) => Array(n).fill(s).join(' ');
export const BUILT = [
  { id: 'e1', g: 'Ejercicios', name: 'Cinco dedos en Do', bpm: 80, beats: 4, notes: 'C4:1@C D4 E4 F4 G4:2 F4 E4 D4 C4:2 E4 G4 E4 C4:2' },
  { id: 'e2', g: 'Ejercicios', name: 'Escala de Sol (sube y baja)', bpm: 72, beats: 4, notes: 'G3:1@G A3 B3 C4 D4 E4 F#4 G4:2 F#4 E4 D4 C4 B3 A3 G3:2' },
  { id: 'e3', g: 'Ejercicios', name: 'Polka norteña, mano izquierda', bpm: 100, beats: 2, notes: [rep('LB-C:.5 LA-C:.5 LB-G:.5 LA-C:.5', 2), rep('LB-G:.5 LA-G:.5 LB-D:.5 LA-G:.5', 2), rep('LB-C:.5 LA-C:.5 LB-G:.5 LA-C:.5', 2)].join(' ') },
  { id: 'e4', g: 'Ejercicios', name: 'Ritmo de vals / corrido, mano izquierda', bpm: 90, beats: 3, notes: [rep('LB-C:1 LA-C:1 LA-C:1 LB-G:1 LA-C:1 LA-C:1', 2), rep('LB-G:1 LA-G:1 LA-G:1 LB-D:1 LA-G:1 LA-G:1', 1), rep('LB-C:1 LA-C:1 LA-C:1', 2)].join(' ') },
  { id: 's1', g: 'Canciones de práctica', name: 'Himno a la alegría', bpm: 100, beats: 4, notes: 'E4:1@C E4 F4 G4 G4:1@G F4 E4 D4 C4:1@C C4 D4 E4 E4:1.5 D4:.5@G D4:2 E4:1@C E4 F4 G4 G4:1@G F4 E4 D4 C4:1@C C4 D4 E4 D4:1.5@G C4:.5 C4:2@C' },
  { id: 's2', g: 'Canciones de práctica', name: 'Cumpleaños feliz', bpm: 90, beats: 3, notes: 'G3:.75@C G3:.25 A3 G3 C4 B3:2@G G3:.75 G3:.25 A3 G3 D4 C4:2@C G3:.75 G3:.25 G4 E4 C4 B3:1@F A3:2 F4:.75 F4:.25 E4:1@C C4 D4:1@G C4:2@C' },
  { id: 's3', g: 'Canciones de práctica', name: 'La cucaracha', bpm: 120, beats: 3, notes: 'G3:.5@C G3:.5 G3:.5 C4 E4:1.5 G3:.5 G3:.5 G3:.5 C4 E4:1.5 C4:.5@G C4:.5 B3:.5 B3:.5 A3:.5 A3:.5 G3:2 G3:.5 G3:.5 G3:.5 B3 D4:1.5 G3:.5 G3:.5 G3:.5 B3 D4:1.5 G4:.5@C A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 C4:2' }
];
