/* Credenciales de WhatsApp y Pagopar de cada clínica (tabla clinica_integraciones).
   Se tienen en memoria para que los servicios pregunten sin esperar a la base:
   - cargar(): al arrancar el servidor (y en las pruebas).
   - refrescar(clinicaId): después de guardar desde el panel.
   de(clinicaId) devuelve { wa: { token, numeroId, idioma } | null, pp: { publica, privada } | null }:
   null = la clínica usa las del servidor (variables de entorno). */
const { query } = require('../config/db');
const { descifrar } = require('./secretos');

const cache = new Map();
let cargado = false;

function armar(f) {
  const token = descifrar(f.wa_token_cifrado);
  const privada = descifrar(f.pp_privada_cifrada);
  return {
    wa: token && f.wa_numero_id ? { token, numeroId: f.wa_numero_id, idioma: f.wa_idioma || null } : null,
    pp: f.pp_publica && privada ? { publica: f.pp_publica, privada } : null,
  };
}

async function cargar() {
  try {
    const r = await query('SELECT * FROM clinica_integraciones');
    cache.clear();
    for (const f of r.rows) cache.set(Number(f.clinica_id), armar(f));
    cargado = true;
  } catch (e) { console.error('[integraciones] no se pudieron cargar:', e.message); }
}

async function refrescar(clinicaId) {
  const r = await query('SELECT * FROM clinica_integraciones WHERE clinica_id=$1', [Number(clinicaId)]);
  if (r.rowCount) cache.set(Number(clinicaId), armar(r.rows[0])); else cache.delete(Number(clinicaId));
}

const de = (clinicaId) => (clinicaId ? cache.get(Number(clinicaId)) : null) || { wa: null, pp: null };
const hayAlgunaWhatsapp = () => [...cache.values()].some((x) => x.wa);
const hayAlgunaPagopar = () => [...cache.values()].some((x) => x.pp);

module.exports = { cargar, refrescar, de, hayAlgunaWhatsapp, hayAlgunaPagopar, estaCargado: () => cargado };
