/* Preferencia de día y horario escrita a mano («lunes y miércoles a la tarde»).
   Solo descarta cuando nombra otros días o el otro momento; si no se entiende, no descarta a nadie. */
const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'];
const plano = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const min = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };

// → { va, nombra }: si el rato le sirve, y si la preferencia decía algo que se pudo comparar.
function preferencia(texto, { fecha, desde, hasta }) {
  const t = plano(texto); if (!t) return { va: true, nombra: false };
  const d = DIAS.filter((x) => new RegExp(`\\b${x}`).test(t)); const dia = DIAS[new Date(`${fecha}T12:00:00Z`).getUTCDay()];
  const man = /\bmanana/.test(t); const tar = /\btarde/.test(t); const momento = man !== tar;
  const va = !(d.length && !d.includes(dia)) && !(momento && ((man && min(desde) >= 720) || (tar && min(hasta) <= 720)));
  return { va, nombra: d.length > 0 || momento };
}
module.exports = { preferencia };
