/* WhatsApp Business (API oficial de Meta, "Cloud API").
   Se activa con variables de entorno; si faltan, DOVA sigue funcionando y los
   recordatorios se mandan a mano desde la pantalla (enlace wa.me).
     WHATSAPP_TOKEN            token permanente del usuario del sistema
     WHATSAPP_PHONE_NUMBER_ID  id del número que envía
     WHATSAPP_PLANTILLA        nombre de la plantilla aprobada (recordatorio_turno)
     WHATSAPP_IDIOMA           idioma de la plantilla (es)
     WHATSAPP_APP_SECRET       secreto de la app: firma de los avisos que manda Meta
     WHATSAPP_VERIFY_TOKEN     texto para verificar el webhook al configurarlo
     WHATSAPP_PLANTILLA_PAGO, WHATSAPP_PLANTILLA_PRESUPUESTO  plantillas de los avisos de cobro
   Cada clínica puede tener su propio token y número (Plataforma → ficha → Integraciones,
   utils/integraciones.js); si no, usa los del servidor. Firma y verificación del webhook
   son siempre las de la app de DOVA (variables de entorno).
   Los mensajes que inicia la clínica tienen que usar una plantilla aprobada
   por Meta (ver docs/WHATSAPP.md). */
const crypto = require('crypto');

const integraciones = require('./integraciones');

const cfg = (clinicaId) => {
  const propia = integraciones.de(clinicaId).wa;
  const base = cfgServidor();
  return propia ? { ...base, token: propia.token, numeroId: propia.numeroId, idioma: propia.idioma || base.idioma, propia: true } : base;
};
const cfgServidor = () => ({
  token: process.env.WHATSAPP_TOKEN || '',
  numeroId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  plantilla: process.env.WHATSAPP_PLANTILLA || 'recordatorio_turno',
  idioma: process.env.WHATSAPP_IDIOMA || 'es',
  base: (process.env.WHATSAPP_API_URL || 'https://graph.facebook.com/v21.0').replace(/\/$/, ''),
  appSecret: process.env.WHATSAPP_APP_SECRET || '',
  verifyToken: process.env.WHATSAPP_VERIFY_TOKEN || '',
  // Plantillas de los avisos de cobro ({{1}} nombre, {{2}} clínica, {{3}} detalle, {{4}} enlace).
  plantillaPago: process.env.WHATSAPP_PLANTILLA_PAGO || 'aviso_pago',
  plantillaPresupuesto: process.env.WHATSAPP_PLANTILLA_PRESUPUESTO || 'seguimiento_presupuesto',
});

// Con clinicaId: si ESA clínica puede mandar (propia o del servidor). Sin clinicaId: el servidor.
function configurado(clinicaId) { const c = cfg(clinicaId); return !!(c.token && c.numeroId); }
// Para los envíos automáticos: hay al menos una forma de mandar (servidor o alguna clínica).
const algunoConfigurado = () => configurado() || integraciones.hayAlgunaWhatsapp();

/* Envía la plantilla con sus valores ({{1}}, {{2}}…). Devuelve el id del
   mensaje que da Meta (sirve para seguir si se entregó y se leyó). */
async function enviarPlantilla(telefono, valores, opciones = {}) {
  return conReintentos(() => mandarPlantilla(telefono, valores, opciones));
}
/* Reintenta (1 s y 4 s) solo cuando es SEGURO que Meta no aceptó el mensaje: saturación (429), error suyo (5xx) o
   sin conexión. Un tiempo agotado no se reintenta: pudo haber salido y el paciente lo recibiría dos veces. */
const ESPERAS = (process.env.WHATSAPP_REINTENTOS_MS || '1000,4000').split(',').map(Number).filter((n) => n >= 0);
async function conReintentos(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      if (!e.transitorio || i >= ESPERAS.length) throw e;
      await new Promise((ok) => { setTimeout(ok, ESPERAS[i]); });
    }
  }
}
async function mandarPlantilla(telefono, valores, { numeroId, plantilla, clinicaId } = {}) {
  const c = cfg(clinicaId);
  if (!c.token || !c.numeroId) throw new Error('WhatsApp no está configurado');
  // Números de la clínica de demostración (0900…): nunca se les manda nada.
  if (require('../modules/plataforma/demo').esTelefonoDemo(telefono)) throw new Error('Número de demostración: no se envían mensajes');
  // Número que envía: el del odontólogo (si está conectado) o el de la clínica.
  const desde = numeroId && /^\d{5,30}$/.test(String(numeroId)) ? String(numeroId) : c.numeroId;
  const ctrl = new AbortController();
  const corte = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(`${c.base}/${encodeURIComponent(desde)}/messages`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: telefono,
        type: 'template',
        template: { name: plantilla || c.plantilla, language: { code: c.idioma }, components: [{ type: 'body', parameters: valores.map((v) => ({ type: 'text', text: String(v).slice(0, 1000) })) }] },
      }),
    });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = (datos.error && (datos.error.error_user_msg || datos.error.message)) || `HTTP ${r.status}`;
      const err = new Error(`WhatsApp rechazó el mensaje: ${String(msg).slice(0, 300)}`);
      err.transitorio = r.status === 429 || r.status >= 500;
      throw err;
    }
    return (datos.messages && datos.messages[0] && datos.messages[0].id) || null;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('WhatsApp no respondió a tiempo');
    if (e.cause && ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(e.cause.code)) { const err = new Error('No se pudo conectar con WhatsApp'); err.transitorio = true; throw err; }
    throw e;
  } finally { clearTimeout(corte); }
}

/* Texto libre: Meta solo lo acepta dentro de las 24 h del último mensaje del paciente (lo controla bandeja.service). */
async function enviarTexto(telefono, texto, { numeroId, clinicaId } = {}) {
  const c = cfg(clinicaId);
  if (!c.token || !c.numeroId) throw new Error('WhatsApp no está configurado');
  if (require('../modules/plataforma/demo').esTelefonoDemo(telefono)) throw new Error('Número de demostración: no se envían mensajes');
  const desde = numeroId && /^\d{5,30}$/.test(String(numeroId)) ? String(numeroId) : c.numeroId;
  let r;
  try { r = await fetch(`${c.base}/${encodeURIComponent(desde)}/messages`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${c.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ messaging_product: 'whatsapp', to: telefono, type: 'text', text: { body: texto, preview_url: false } }) }); }
  catch (e) { throw new Error(e.name === 'TimeoutError' ? 'WhatsApp no respondió a tiempo. Fijate en la conversación antes de mandarlo de nuevo.' : 'No se pudo conectar con WhatsApp'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`WhatsApp rechazó el mensaje: ${String((j.error && (j.error.error_user_msg || j.error.message)) || `HTTP ${r.status}`).slice(0, 200)}`);
  return (j.messages && j.messages[0] && j.messages[0].id) || null;
}
/* Foto, audio o documento que mandó el paciente. No se guarda en DOVA: se pide a Meta cuando alguien lo abre. */
const MAX_MEDIA = 16 * 1024 * 1024;
async function descargar(mediaId, { clinicaId } = {}) {
  const c = cfg(clinicaId); const cab = { authorization: `Bearer ${c.token}` }; const mal = () => new (require('../middlewares/error.middleware').ApiError)(502, 'WhatsApp ya no tiene este archivo o no respondió');
  if (!c.token) throw mal();
  try {
    const r = await fetch(`${c.base}/${encodeURIComponent(mediaId)}`, { headers: cab, signal: AbortSignal.timeout(15000) }); const j = await r.json().catch(() => ({}));
    // El token solo viaja a Meta (o al servidor de prueba configurado).
    const u = r.ok && j.url ? new URL(j.url) : null; const propio = new URL(c.base);
    if (!u || Number(j.file_size) > MAX_MEDIA || !(u.origin === propio.origin || (u.protocol === 'https:' && /(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net|whatsapp\.net)$/.test(u.hostname)))) throw mal();
    const a = await fetch(u, { headers: cab, signal: AbortSignal.timeout(30000) }); if (!a.ok) throw mal();
    const datos = Buffer.from(await a.arrayBuffer()); if (datos.length > MAX_MEDIA) throw mal();
    return { datos, mime: String(j.mime_type || 'application/octet-stream') };
  } catch (e) { throw e.status ? e : mal(); }
}

// Firma de Meta: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(cuerpo crudo, app secret).
function firmaValida(cuerpoCrudo, firma) {
  const c = cfgServidor();
  if (!c.appSecret || !cuerpoCrudo || typeof firma !== 'string' || !firma.startsWith('sha256=')) return false;
  const esperado = Buffer.from(`sha256=${crypto.createHmac('sha256', c.appSecret).update(cuerpoCrudo).digest('hex')}`);
  const recibido = Buffer.from(firma);
  return esperado.length === recibido.length && crypto.timingSafeEqual(esperado, recibido);
}

function tokenVerificacionValido(t) {
  const c = cfgServidor();
  if (!c.verifyToken || typeof t !== 'string') return false;
  const a = Buffer.from(c.verifyToken); const b = Buffer.from(t);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* Prueba la conexión: pide a Meta los datos del número (no manda mensajes).
   `datos` permite probar un token/número antes de guardarlos. */
async function probar(clinicaId, datos = null) {
  const c = datos ? { ...cfgServidor(), ...datos } : cfg(clinicaId);
  if (!c.token || !c.numeroId) return { ok: false, error: 'Falta el token o el número' };
  try {
    const r = await fetch(`${c.base}/${encodeURIComponent(c.numeroId)}?fields=display_phone_number,verified_name`, { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(12000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, error: String((j.error && j.error.message) || `HTTP ${r.status}`).slice(0, 200) };
    return { ok: true, numero: j.display_phone_number || null, nombre: j.verified_name || null };
  } catch (_e) { return { ok: false, error: 'Meta no respondió' }; }
}

module.exports = { configurado, algunoConfigurado, enviarPlantilla, enviarTexto, descargar, firmaValida, tokenVerificacionValido, cfg, probar };
