/* Buscar personas por nombre, igual en todas las pantallas:
   - cada palabra por separado y en cualquier orden: «maria gomez» encuentra a «María José Gómez Ruiz»;
   - sin mayúsculas ni tildes;
   - igual si se escribe de las dos formas que se usan acá: Benítez / Benites, Vera / Bera, Hernán / Ernán.
   Uso: cond.push(`${nombreDe('p')} LIKE ALL($n::text[])`) con el parámetro `palabras(q)`. */
const DE = 'áéíóúàèìòùäëïöüâêîôûñzvh'; const A = 'aeiouaeiouaeiouaeiounsb'; // la h, que no tiene par, desaparece
const claveSql = (expr) => `translate(LOWER(${expr}), '${DE}', '${A}')`;
const nombreDe = (alias) => { const a = alias ? `${alias}.` : ''; return claveSql(`${a}nombre || ' ' || COALESCE(${a}apellido,'')`); };
const clave = (t) => [...String(t).toLowerCase()].map((c) => { const i = DE.indexOf(c); return i < 0 ? c : (A[i] || ''); }).join('').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Hasta 8 palabras, sin los comodines que pueda escribir la persona. Sin nada para buscar: ['%'].
function palabras(q) {
  const l = clave(String(q || '').slice(0, 120)).replace(/[%_\\,;]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 8).map((x) => `%${x}%`);
  return l.length ? l : ['%'];
}
module.exports = { nombreDe, claveSql, clave, palabras };
