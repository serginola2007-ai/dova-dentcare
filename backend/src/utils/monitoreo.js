/* Monitoreo del servidor: errores inesperados (500) y estado general.
   - Guarda en memoria los últimos 50 errores (se pierden al reiniciar: el
     detalle completo queda en el registro de Render con su referencia).
   - Avisa a los usuarios proveedor (campanita + push) como mucho una vez cada
     15 minutos, con la cantidad de errores del período.
   - Nunca guarda datos de pacientes: solo método, ruta sin parámetros, tipo de
     error y un mensaje corto con los números largos tapados.
   Nunca interrumpe el flujo que lo llama. */
const INICIO = Date.now();
const MAX = 50;
const AVISO_MS = 15 * 60 * 1000;
const ultimos = [];
let total = 0;
let pendientesDeAviso = 0;
let ultimoAviso = 0;

// Ruta sin números (ids) ni consulta: /api/pacientes/123/ficha → /api/pacientes/:id/ficha
const rutaLimpia = (r) => String(r || '').split('?')[0].replace(/\/\d+(?=\/|$)/g, '/:id').replace(/\/[0-9a-f-]{20,}(?=\/|$)/gi, '/:token').slice(0, 120);
// Mensaje corto sin números largos (cédulas, teléfonos, montos) ni textos entre comillas.
const mensajeLimpio = (m) => String(m || '').replace(/\d{4,}/g, '…').replace(/"[^"]*"|'[^']*'|\([^)]*\)=\([^)]*\)/g, '«…»').slice(0, 160);

function registrarError({ ref, metodo, ruta, error }) {
  try {
    total += 1; pendientesDeAviso += 1;
    ultimos.unshift({
      fecha: new Date().toISOString(), ref: String(ref || '').slice(0, 16), metodo: String(metodo || '').slice(0, 8), ruta: rutaLimpia(ruta),
      tipo: String((error && (error.code || error.name)) || 'Error').slice(0, 40), mensaje: mensajeLimpio(error && error.message),
    });
    if (ultimos.length > MAX) ultimos.length = MAX;
    if (Date.now() - ultimoAviso >= AVISO_MS) avisar().catch(() => {});
  } catch (_e) { /* el monitoreo nunca rompe nada */ }
}

async function avisar() {
  ultimoAviso = Date.now();
  const n = pendientesDeAviso; pendientesDeAviso = 0;
  const u = ultimos[0];
  const { query } = require('../config/db');
  const prov = await query('SELECT id, clinica_id FROM usuarios WHERE proveedor AND activo AND eliminado_en IS NULL');
  const notif = require('../modules/notificaciones/notificaciones.service');
  for (const p of prov.rows) {
    await notif.notificar(p.clinica_id, p.id, {
      tipo: 'sistema', entidad: 'sistema', ruta: 'plataforma',
      titulo: n === 1 ? 'Hubo un error en DOVA' : `Hubo ${n} errores en DOVA`,
      mensaje: u ? `Último: ${u.metodo} ${u.ruta} (referencia ${u.ref}). Detalle en Plataforma → Sistema y en el registro de Render.` : 'Detalle en Plataforma → Sistema.',
    });
  }
}

async function estadoBase() {
  const { query } = require('../config/db');
  const t0 = Date.now();
  try {
    await Promise.race([query('SELECT 1'), new Promise((_, rej) => setTimeout(() => rej(new Error('tiempo')), 3000))]);
    return { ok: true, ms: Date.now() - t0 };
  } catch (_e) { return { ok: false, ms: Date.now() - t0 }; }
}

const version = () => (process.env.RENDER_GIT_COMMIT || process.env.DOVA_VERSION || 'local').slice(0, 7);

// Clínicas con claves guardadas que no se pueden leer (cambió DOVA_CLAVE_SECRETOS o JWT_SECRET).
async function clavesIlegibles() {
  const { query } = require('../config/db'); const { ilegible } = require('./secretos');
  try {
    const r = await query(`SELECT c.nombre, i.wa_token_cifrado w, i.pp_privada_cifrada p, f.sifen_certificado s1, f.sifen_certificado_clave s2, f.sifen_csc s3
      FROM clinicas c LEFT JOIN clinica_integraciones i ON i.clinica_id=c.id LEFT JOIN facturacion_config f ON f.clinica_id=c.id
      WHERE NOT c.es_plataforma AND (i.wa_token_cifrado IS NOT NULL OR i.pp_privada_cifrada IS NOT NULL OR f.sifen_certificado IS NOT NULL OR f.sifen_csc IS NOT NULL) ORDER BY c.nombre`);
    return r.rows.map((x) => ({ clinica: x.nombre, que: [ilegible(x.w) && 'WhatsApp', ilegible(x.p) && 'Pagopar', (ilegible(x.s1) || ilegible(x.s2) || ilegible(x.s3)) && 'Factura electrónica'].filter(Boolean) })).filter((x) => x.que.length);
  } catch (_e) { return []; }
}

async function estado() {
  const base = await estadoBase();
  const mem = process.memoryUsage();
  return {
    version: version(),
    encendidoDesde: new Date(INICIO).toISOString(),
    minutosEncendido: Math.round((Date.now() - INICIO) / 60000),
    memoriaMB: Math.round(mem.rss / 1048576),
    base,
    clavesIlegibles: base.ok ? await clavesIlegibles() : [],
    erroresDesdeInicio: total,
    ultimosErrores: ultimos.slice(0, MAX),
    tareas: base.ok ? await require('./tareas').estado().catch(() => []) : [],
    copias: base.ok ? await require('./copias').estado().catch(() => null) : null,
    variasInstancias: require('../config/seguridad').variasInstancias,
    whatsapp: require('./whatsapp').configurado(),
    correo: (() => { try { return require('./correo').configurado(); } catch (_e) { return false; } })(),
    cobroOnline: !!(process.env.PAGOPAR_PUBLIC_KEY && process.env.PAGOPAR_PRIVATE_KEY),
    avisosPush: !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
  };
}

module.exports = { mensajeLimpio, registrarError, estado, estadoBase, version, _internos: { rutaLimpia, mensajeLimpio } };
