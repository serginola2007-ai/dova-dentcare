/* Avisos entre instancias del servidor (cuando hay más de una atendiendo la misma base).
   Cada instancia guarda en memoria, por unos segundos, permisos, sesiones y credenciales. Cuando una
   cambia algo de eso, avisa por NOTIFY y las demás lo olvidan. Escucha utils/tiempoReal.js.
   No es «instantáneo»: tarda lo que tarda el aviso (milisegundos); si una instancia pierde la conexión
   de escucha, manda el vencimiento de cada memoria (10 a 15 segundos).
   Nunca viajan datos personales ni secretos: solo identificadores. */
const crypto = require('crypto');

const CANAL = 'dova_instancias';
const YO = crypto.randomBytes(6).toString('hex');
const manejadores = new Map(); const olvidar = [];

const alRecibir = (tipo, fn) => { manejadores.set(tipo, fn); };
const alOlvidar = (fn) => { olvidar.push(fn); };

async function avisar(tipo, id, extra) {
  try {
    await require('../config/db').query('SELECT pg_notify($1, $2)', [CANAL, JSON.stringify({ o: YO, k: tipo, id, x: extra })]);
  } catch (e) { console.error('[instancias] no se pudo avisar:', e.message); }
}
function recibir(payload) {
  let d; try { d = JSON.parse(payload); } catch (_e) { return; }
  if (d.o === YO) return;
  const fn = manejadores.get(d.k);
  if (fn) { try { fn(d.id, d.x); } catch (e) { console.error('[instancias]', e.message); } }
}
function olvidarTodo() { for (const fn of olvidar) { try { fn(); } catch (e) { console.error('[instancias]', e.message); } } }

module.exports = { CANAL, YO, avisar, recibir, alRecibir, alOlvidar, olvidarTodo };
