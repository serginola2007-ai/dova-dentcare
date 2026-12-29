/* Procesos automáticos (recordatorios, avisos de cobro, precios programados, SIFEN…).
   ejecutar(nombre, fn):
     - corre en UN solo servidor a la vez aunque haya varios: toma la tarea anotándose en la base (sin retener
       una conexión) y late cada minuto; si ese servidor se cayó, a los 10 minutos sin latido otro la puede tomar;
     - deja anotado inicio, duración, resultado y error en tareas_ejecuciones;
     - si falla, no afecta a las demás tareas ni a la agenda o la caja; al segundo fallo seguido
       aparece en el monitoreo y les avisa a los proveedores.
   Se ve en Plataforma → Estado del sistema. */
const { query } = require('../config/db');
const monitoreo = require('./monitoreo');
const crypto = require('crypto');

const LATIDO_MS = 60 * 1000; const CAIDA = "interval '10 minutes'";

const enCurso = new Set(); const programadas = [];
let apagando = false;

async function ejecutar(nombre, fn) {
  if (apagando) return { omitido: 'apagando' };
  if (enCurso.has(nombre)) return { omitido: 'en_curso' };
  let terminar; const marca = new Promise((ok) => { terminar = ok; }); marca.nombre = nombre;
  enCurso.add(nombre); vivas.add(marca); let latido = null; const dueno = crypto.randomBytes(9).toString('hex');
  try {
    const t0 = Date.now();
    const tomada = await query(`INSERT INTO tareas_ejecuciones (nombre, inicio, latido, dueno) VALUES ($1, now(), now(), $2) ON CONFLICT (nombre) DO UPDATE SET inicio=now(), latido=now(), dueno=$2, fin=NULL
      WHERE tareas_ejecuciones.fin IS NOT NULL OR COALESCE(tareas_ejecuciones.latido, tareas_ejecuciones.inicio) < now() - ${CAIDA} RETURNING nombre`, [nombre, dueno]);
    if (!tomada.rowCount) return { omitido: 'otro_servidor' };
    latido = setInterval(() => { query('UPDATE tareas_ejecuciones SET latido=now() WHERE nombre=$1 AND dueno=$2 AND fin IS NULL', [nombre, dueno]).catch(() => {}); }, LATIDO_MS); latido.unref();
    try {
      const r = (await fn()) || {};
      await query('UPDATE tareas_ejecuciones SET fin=now(), ok=true, duracion_ms=$2, fallos_seguidos=0, error=NULL, resultado=$3, ultimo_ok=now() WHERE nombre=$1 AND dueno=$4', [nombre, Date.now() - t0, JSON.stringify(r), dueno]);
      return r;
    } catch (e) {
      const f = await query('UPDATE tareas_ejecuciones SET fin=now(), ok=false, duracion_ms=$2, fallos_seguidos=fallos_seguidos+1, error=$3 WHERE nombre=$1 AND dueno=$4 RETURNING fallos_seguidos', [nombre, Date.now() - t0, monitoreo.mensajeLimpio(e.message), dueno]);
      console.error(`[tarea ${nombre}]`, e.message);
      if (f.rows[0] && f.rows[0].fallos_seguidos === 2) monitoreo.registrarError({ ref: 'tarea', metodo: 'TAREA', ruta: nombre, error: e });
      return { error: true };
    }
  } catch (e) {
    console.error(`[tarea ${nombre}] no se pudo ejecutar:`, e.message);
    return { error: true };
  } finally {
    if (latido) clearInterval(latido);
    enCurso.delete(nombre); vivas.delete(marca); terminar();
  }
}
const vivas = new Set();

function anotar(nombre, r) {
  const n = Object.entries(r || {}).filter(([k, v]) => typeof v === 'number' && v > 0 && k !== 'revisadas');
  if (n.length) console.log(`[tarea ${nombre}] ${n.map(([k, v]) => `${k}: ${v}`).join(', ')}`);
}
function programar(nombre, fn, { cada, primera }) {
  const correr = () => ejecutar(nombre, fn).then((r) => anotar(nombre, r));
  const a = setTimeout(correr, primera); a.unref();
  const b = setInterval(correr, cada); b.unref();
  programadas.push(a, b);
}

// Todo lo automático de DOVA, en orden. Lo usan el reloj del servidor y el disparo externo (/api/recordatorios/cron).
const ENVIOS = {
  recordatorios: () => require('../modules/recordatorios/recordatorios.service').ejecutarAutomaticos(),
  cobranza: () => require('../modules/cobranza/cobranza.service').ejecutarAutomaticos(),
  mensajes: () => require('../modules/mensajes/mensajes.service').ejecutarAutomaticos(),
  resumen: () => require('../modules/resumen/resumen.service').ejecutarAutomaticos(),
};
const SIEMPRE = {
  precios: () => require('../modules/tratamientos/precios').aplicarProgramados(),
  sifen: () => require('../modules/sifen/sifen.service').reintentarPendientes(),
  copias: () => require('./copias').vigilar(),
  bandeja: () => require('../modules/bandeja/bandeja.service').avisarSinContestar(),
  compromisos: () => require('../modules/cobranza/compromisos').avisarVencidos(),
  automatizaciones: () => require('../modules/automatizaciones/automatizaciones.service').procesar(),
  registroApi: () => require('../modules/api-publica/claves.routes').limpiar(),
  privacidad: () => require('../modules/privacidad/privacidad.service').vigilar(),
  interesados: () => require('../modules/interesados/interesados.service').avisarProximos(),
};
async function correrTodo() {
  const r = {};
  for (const [n, fn] of Object.entries({ ...ENVIOS, ...SIEMPRE })) r[n] = await ejecutar(n, fn);
  return r;
}
function iniciar() {
  const MIN = 60 * 1000;
  programar('precios', SIEMPRE.precios, { primera: 15 * 1000, cada: 60 * MIN });
  programar('sifen', SIEMPRE.sifen, { primera: 30 * 1000, cada: 5 * MIN });
  programar('bandeja', SIEMPRE.bandeja, { primera: 90 * 1000, cada: 5 * MIN });
  programar('automatizaciones', SIEMPRE.automatizaciones, { primera: 100 * 1000, cada: 5 * MIN });
  programar('compromisos', SIEMPRE.compromisos, { primera: 2 * MIN, cada: 60 * MIN });
  programar('interesados', SIEMPRE.interesados, { primera: 3 * MIN, cada: 60 * MIN });
  programar('privacidad', SIEMPRE.privacidad, { primera: 4 * MIN, cada: 12 * 60 * MIN });
  programar('registroApi', SIEMPRE.registroApi, { primera: 6 * MIN, cada: 24 * 60 * MIN });
  programar('copias', SIEMPRE.copias, { primera: 5 * MIN, cada: 6 * 60 * MIN });
  if (process.env.RECORDATORIOS_AUTOMATICOS !== 'false') {
    // Uno detrás del otro: así nunca ocupan más de un par de conexiones de la base.
    const envios = async () => { for (const [n, fn] of Object.entries(ENVIOS)) anotar(n, await ejecutar(n, fn)); };
    const a = setTimeout(envios, MIN); a.unref(); const b = setInterval(envios, 10 * MIN); b.unref(); programadas.push(a, b);
  }
}
// Apagado: no se empieza nada nuevo y se espera (con tope) a lo que está corriendo.
async function detener(maxMs = 15000) {
  apagando = true; programadas.forEach((t) => { clearTimeout(t); clearInterval(t); });
  await Promise.race([Promise.all([...vivas]), new Promise((ok) => { setTimeout(ok, maxMs).unref(); })]);
}
async function estado() {
  const r = await query(`SELECT nombre, inicio, fin, ok, duracion_ms, fallos_seguidos, error, ultimo_ok,
      (fin IS NULL AND COALESCE(latido, inicio) < now() - ${CAIDA}) AS interrumpida FROM tareas_ejecuciones ORDER BY nombre`);
  return r.rows;
}

module.exports = { ejecutar, correrTodo, iniciar, detener, estado };
