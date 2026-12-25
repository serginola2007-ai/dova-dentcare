/* Credenciales de WhatsApp y Pagopar de cada clínica (tabla clinica_integraciones).
   Se tienen en memoria para que los servicios pregunten sin esperar a la base:
   - cargar(): al arrancar el servidor (y en las pruebas).
   - refrescar(clinicaId): después de guardar desde el panel.
   de(clinicaId) devuelve { wa: { token, numeroId, idioma } | null, pp: { publica, privada } | null }:
   null = la clínica usa las del servidor (variables de entorno).
   ILEGIBLE (claves vacías) = la clínica tiene las suyas pero no se pueden leer (cambió la clave de
   cifrado) o todavía no se cargaron: NUNCA se reemplazan por las del servidor, porque los pagos y
   mensajes de esa clínica saldrían por la cuenta de otro. */
const { query } = require('../config/db');
const { descifrar, ilegible } = require('./secretos');

const WA_VACIA = { token: '', numeroId: '', idioma: null };
const PP_VACIA = { publica: '', privada: '' };
const cache = new Map();
let cargado = false;

function armar(f) {
  const token = descifrar(f.wa_token_cifrado);
  const privada = descifrar(f.pp_privada_cifrada);
  return {
    wa: token && f.wa_numero_id ? { token, numeroId: f.wa_numero_id, idioma: f.wa_idioma || null } : ilegible(f.wa_token_cifrado) ? WA_VACIA : null,
    pp: f.pp_publica && privada ? { publica: f.pp_publica, privada } : ilegible(f.pp_privada_cifrada) ? PP_VACIA : null,
  };
}

async function cargar() {
  try {
    const r = await query('SELECT * FROM clinica_integraciones');
    cache.clear();
    for (const f of r.rows) cache.set(Number(f.clinica_id), armar(f));
    cargado = true;
    return true;
  } catch (e) {
    console.error('[integraciones] no se pudieron cargar:', e.message);
    if (!cargado) setTimeout(cargar, 10000).unref(); // la base puede tardar en despertar
    return false;
  }
}

async function refrescar(clinicaId, deOtraInstancia = false) {
  const r = await query('SELECT * FROM clinica_integraciones WHERE clinica_id=$1', [Number(clinicaId)]);
  if (r.rowCount) cache.set(Number(clinicaId), armar(r.rows[0])); else cache.delete(Number(clinicaId));
  if (!deOtraInstancia) await instancias.avisar('integraciones', Number(clinicaId));
}
const instancias = require('./instancias');
instancias.alRecibir('integraciones', (id) => { refrescar(id, true).catch((e) => console.error('[integraciones]', e.message)); });
instancias.alOlvidar(() => { if (cargado) cargar(); });

const de = (clinicaId) => {
  if (!clinicaId) return { wa: null, pp: null };
  if (!cargado) return cache.get(Number(clinicaId)) || { wa: WA_VACIA, pp: PP_VACIA };
  return cache.get(Number(clinicaId)) || { wa: null, pp: null };
};
const hayAlgunaWhatsapp = () => [...cache.values()].some((x) => x.wa && x.wa.token);
const hayAlgunaPagopar = () => [...cache.values()].some((x) => x.pp && x.pp.privada);

module.exports = { cargar, refrescar, de, hayAlgunaWhatsapp, hayAlgunaPagopar, estaCargado: () => cargado };
