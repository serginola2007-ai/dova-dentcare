/* Pagopar (Paraguay): tarjetas, QR y billeteras.
   Claves: las propias de cada clínica (Plataforma → ficha → Integraciones, la privada cifrada
   en la base, utils/integraciones.js) o, si no tiene, las del servidor:
     PAGOPAR_PUBLIC_KEY, PAGOPAR_PRIVATE_KEY
     PAGOPAR_API_URL (opcional; por defecto https://api.pagopar.com)
   Según la documentación de Pagopar:
   - crear pedido:  POST /api/comercios/2.0/iniciar-transaccion  (token = sha1(privada + id_pedido + monto))
   - consultar:     POST /api/pedidos/1.1/traer                   (token = sha1(privada + "CONSULTA"))
   - aviso de pago: POST a la URL de respuesta configurada en Pagopar; trae resultado[0].token = sha1(privada + hash_pedido)
   Importante: el aviso NO se toma como prueba de pago. Siempre se vuelve a consultar el pedido a Pagopar. */
const crypto = require('crypto');

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const integraciones = require('../../../utils/integraciones');
const cfg = (clinicaId) => {
  const propia = integraciones.de(clinicaId).pp;
  return propia ? { ...cfgServidor(), publica: propia.publica, privada: propia.privada } : cfgServidor();
};
const cfgServidor = () => ({
  publica: process.env.PAGOPAR_PUBLIC_KEY || '',
  privada: process.env.PAGOPAR_PRIVATE_KEY || '',
  url: (process.env.PAGOPAR_API_URL || 'https://api.pagopar.com').replace(/\/+$/, ''),
  pagina: (process.env.PAGOPAR_PAGOS_URL || 'https://www.pagopar.com/pagos').replace(/\/+$/, ''),
});
const configurado = (clinicaId) => { const c = cfg(clinicaId); return !!(c.publica && c.privada); };
const algunoConfigurado = () => configurado() || integraciones.hayAlgunaPagopar();

async function post(ruta, cuerpo) {
  let r;
  try {
    r = await fetch(`${cfgServidor().url}${ruta}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(15000) });
  } catch (_e) { throw new Error('No se pudo comunicar con la pasarela de pago. Probá de nuevo en unos minutos.'); }
  const j = await r.json().catch(() => null);
  if (!j) throw new Error('La pasarela de pago respondió algo inesperado.');
  return j;
}

// Pagopar toma la fecha en hora de Paraguay (el servidor está en UTC).
const fechaPagopar = (d) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
}).format(d);

async function crearCobro({ pedidoComercio, monto, descripcion, vence, comprador, clinicaId }) {
  const c = cfg(clinicaId);
  const total = Math.round(Number(monto));
  const j = await post('/api/comercios/2.0/iniciar-transaccion', {
    token: sha1(`${c.privada}${pedidoComercio}${String(parseFloat(total))}`),
    public_key: c.publica,
    monto_total: total,
    tipo_pedido: 'VENTA-COMERCIO',
    id_pedido_comercio: pedidoComercio,
    fecha_maxima_pago: fechaPagopar(vence),
    descripcion_resumen: String(descripcion || '').slice(0, 100),
    comprador: {
      nombre: comprador.nombre, email: comprador.email, documento: comprador.documento, tipo_documento: 'CI', telefono: comprador.telefono || '',
      ruc: '', ciudad: 1, direccion: '', coordenadas: '', razon_social: '', direccion_referencia: '',
    },
    compras_items: [{ nombre: String(descripcion || 'Pago').slice(0, 100), cantidad: 1, categoria: '909', public_key: c.publica, url_imagen: '', descripcion: '', id_producto: 1, precio_total: total, ciudad: 1, vendedor_telefono: '', vendedor_direccion: '', vendedor_direccion_referencia: '', vendedor_direccion_coordenadas: '' }],
  });
  const dato = j.respuesta === true && Array.isArray(j.resultado) && j.resultado[0] && j.resultado[0].data;
  if (!dato) throw new Error(`La pasarela no aceptó el cobro${typeof j.resultado === 'string' ? `: ${j.resultado}` : ''}`.slice(0, 300));
  return { hash: String(dato), url: `${c.pagina}/${encodeURIComponent(String(dato))}` };
}

// Aviso de Pagopar: hash del pedido que dice el aviso (sin validar todavía), o null.
function hashDelAviso(cuerpo) {
  const r = cuerpo && Array.isArray(cuerpo.resultado) ? cuerpo.resultado[0] : null;
  if (!r || typeof r.hash_pedido !== 'string' || typeof r.token !== 'string' || !r.hash_pedido || r.hash_pedido.length > 200) return null;
  return r.hash_pedido;
}
// Firma del aviso con las claves de la clínica del pedido: devuelve el hash si es válida, o null.
function leerAviso(cuerpo, clinicaId) {
  const hash = hashDelAviso(cuerpo);
  if (!hash) return null;
  const r = cuerpo.resultado[0];
  const c = cfg(clinicaId);
  if (!c.privada) return null;
  const esperado = Buffer.from(sha1(`${c.privada}${r.hash_pedido}`));
  const recibido = Buffer.from(r.token);
  if (esperado.length !== recibido.length || !crypto.timingSafeEqual(esperado, recibido)) return null;
  return r.hash_pedido;
}

// Estado real del pedido, consultado a Pagopar.
async function consultar(hash, clinicaId) {
  const c = cfg(clinicaId);
  const j = await post('/api/pedidos/1.1/traer', { hash_pedido: hash, token: sha1(`${c.privada}CONSULTA`), token_publico: c.publica });
  const r = j.respuesta === true && Array.isArray(j.resultado) ? j.resultado[0] : null;
  if (!r) throw new Error('La pasarela no devolvió el estado del pedido.');
  return { pagado: r.pagado === true, cancelado: r.cancelado === true, monto: Math.round(Number(r.monto)), formaPago: r.forma_pago ? String(r.forma_pago).slice(0, 80) : null, hash: String(r.hash_pedido || hash) };
}

module.exports = { nombre: 'pagopar', configurado, algunoConfigurado, crearCobro, hashDelAviso, leerAviso, consultar };
