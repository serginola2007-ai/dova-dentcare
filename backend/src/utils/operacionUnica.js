/* Una operación se guarda una sola vez, aunque el pedido llegue repetido.
   Caso típico: se corta internet justo al guardar un cobro; el servidor lo guardó, pero la respuesta no llegó
   y la persona vuelve a tocar «Guardar». La pantalla manda la misma cabecera X-DOVA-Operacion en el reintento
   y acá se devuelve la respuesta del primero, sin volver a ejecutar nada.
   - Solo POST, después de validar la sesión (auth.middleware): la clave incluye usuario, clínica, dirección y cuerpo.
   - Si el primero sigue en curso, el repetido espera su resultado. Si el primero falló, el repetido recibe ese
     mismo error y se puede volver a intentar.
   - En memoria, 15 minutos: alcanza para un reintento y no guarda datos en la base (DOVA corre en un solo proceso). */
const crypto = require('crypto');

const DURA_MS = 15 * 60 * 1000;
const MAX = 3000;
const MAX_CUERPO = 200 * 1024;
const guardadas = new Map(); // clave → { t, lista: { estado, cuerpo } | null, espera: Promise, resolver }

function limpiar() {
  const limite = Date.now() - DURA_MS;
  for (const [k, v] of guardadas) { if (v.t < limite || guardadas.size > MAX) guardadas.delete(k); else break; }
}

function responder(res, r) {
  res.setHeader('X-DOVA-Repetida', '1');
  if (r.grande) return res.status(409).json({ error: { message: 'Esto ya se había guardado. Actualizá la pantalla para verlo.' } });
  return res.status(r.estado).type('application/json').send(r.cuerpo);
}

function operacionUnica(req, res, next) {
  const id = req.get('X-DOVA-Operacion');
  if (req.method !== 'POST' || !id || !/^[\w-]{16,64}$/.test(id) || req.operacionVista) return next();
  req.operacionVista = true; // un pedido puede pasar por la autenticación más de una vez
  const u = req.usuario;
  const clave = crypto.createHash('sha256').update(JSON.stringify([u.id, u.clinicaId, req.sesionId || null, req.originalUrl, id, req.body || null])).digest('base64');
  limpiar();
  const previa = guardadas.get(clave);
  if (previa) return previa.espera.then((r) => responder(res, r)).catch(next);

  const e = { t: Date.now() };
  e.espera = new Promise((ok) => { e.resolver = ok; });
  guardadas.set(clave, e);
  let hecho = false;
  const cerrar = (r) => {
    if (hecho) return; hecho = true;
    if (r.estado >= 400) guardadas.delete(clave); // no se guardó nada: se puede volver a intentar
    e.resolver(r);
  };
  const jsonOriginal = res.json.bind(res);
  // Se anota al responder, no al terminar de enviar: si se cortó la conexión, la respuesta igual queda para el reintento.
  res.json = (cuerpo) => {
    let texto = 'null';
    try { texto = JSON.stringify(cuerpo === undefined ? null : cuerpo); } catch (_e) { /* */ }
    cerrar(texto.length > MAX_CUERPO ? { estado: res.statusCode, grande: res.statusCode < 400, cuerpo: texto } : { estado: res.statusCode, cuerpo: texto });
    return jsonOriginal(cuerpo);
  };
  // Respuestas que no son JSON (un PDF, un 204): no se repiten desde acá.
  res.on('finish', () => cerrar({ estado: res.statusCode, grande: res.statusCode < 400, cuerpo: 'null' }));
  return next();
}

module.exports = { operacionUnica, _internos: { guardadas } };
