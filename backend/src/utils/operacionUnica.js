/* Una operación se guarda una sola vez, aunque el pedido llegue repetido.
   Caso típico: se corta internet (o el servidor se reinicia) justo al guardar un cobro; quedó guardado, pero la
   respuesta no llegó y la persona vuelve a tocar «Guardar». La pantalla manda la misma cabecera X-DOVA-Operacion en
   el reintento y acá se devuelve la respuesta del primero, sin volver a ejecutar nada.
   - Solo POST, después de validar la sesión (auth.middleware): la clave incluye usuario, clínica, dirección y cuerpo.
   - Si el primero sigue en curso, el repetido espera su resultado. Si el primero falló, no se guardó nada y el
     repetido se ejecuta como si fuera el primero.
   - Vive en la base 15 minutos (operaciones_unicas): vale entre reinicios y entre varios servidores.
   - Si esa tabla no responde, el guardado sigue igual (solo se pierde esta protección). */
const crypto = require('crypto');
const { pool } = require('../config/db');
const { YO } = require('./instancias');

const MAX_CUERPO = 200 * 1024;
const ESPERA_MS = 25000; const LATIDO_MS = 30000;
const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
let ultimaLimpieza = 0;

function limpiar() {
  if (Date.now() - ultimaLimpieza < 60000) return;
  ultimaLimpieza = Date.now();
  pool.query("DELETE FROM operaciones_unicas WHERE creado_en < now() - interval '15 minutes'").catch(() => {});
}

// Devuelve null si este pedido es el primero, o la fila del anterior (con estado null si sigue en curso).
async function reservar(clave) {
  const r = await pool.query('INSERT INTO operaciones_unicas (clave, instancia) VALUES ($1,$2) ON CONFLICT (clave) DO NOTHING', [clave, YO]);
  if (r.rowCount) return null;
  return (await pool.query("SELECT estado, cuerpo, creado_en < now() - interval '2 minutes' AS vieja FROM operaciones_unicas WHERE clave=$1", [clave])).rows[0] || 'reintentar';
}

function repetir(res, f) {
  res.setHeader('X-DOVA-Repetida', '1');
  if (f.cuerpo === null) return res.status(409).json({ error: { message: 'Esto ya se había guardado. Actualizá la pantalla para verlo.' } });
  return res.status(f.estado).type('application/json').send(f.cuerpo);
}

// Resuelve con la fila guardada, con null (le toca ejecutar a este pedido) o 'en_curso' si el primero no terminó a tiempo.
async function esperarOTomar(clave) {
  const hasta = Date.now() + ESPERA_MS; let ms = 80;
  for (;;) {
    const f = await reservar(clave);
    if (f === null) return null;
    if (f !== 'reintentar' && f.estado !== null) return f;
    // El servidor que la estaba guardando se apagó a la mitad: su transacción se deshizo.
    if (f.vieja) { await pool.query('DELETE FROM operaciones_unicas WHERE clave=$1 AND estado IS NULL', [clave]); continue; }
    if (Date.now() > hasta) return 'en_curso';
    await pausa(ms); ms = Math.min(600, ms * 1.6);
  }
}

async function operacionUnica(req, res, next) {
  const id = req.get('X-DOVA-Operacion');
  if (req.method !== 'POST' || !id || !/^[\w-]{16,64}$/.test(id) || req.operacionVista) return next();
  req.operacionVista = true; // un pedido puede pasar por la autenticación más de una vez
  const u = req.usuario;
  const clave = crypto.createHash('sha256').update(JSON.stringify([u.id, u.clinicaId, req.sesionId || null, req.originalUrl, id, req.body || null])).digest('base64');
  limpiar();
  let previa;
  try { previa = await esperarOTomar(clave); } catch (e) { console.error('[operación única] sin registro:', e.message); return next(); }
  if (previa === 'en_curso') return res.status(409).json({ error: { message: 'Esto se está guardando todavía. Esperá unos segundos y actualizá la pantalla.' } });
  if (previa) return repetir(res, previa);

  // Late mientras corre: así «vieja» quiere decir que el servidor se apagó, no que el guardado tarda. Tope: 15 minutos.
  let latidos = 0;
  const latido = setInterval(() => {
    latidos += 1; if (latidos > 30) { clearInterval(latido); return; }
    pool.query('UPDATE operaciones_unicas SET creado_en=now() WHERE clave=$1 AND estado IS NULL', [clave]).catch(() => {});
  }, LATIDO_MS);
  latido.unref();

  let anotada = null;
  const anotar = (estado, cuerpo) => {
    if (anotada) return anotada;
    clearInterval(latido);
    anotada = (estado >= 400
      ? pool.query('DELETE FROM operaciones_unicas WHERE clave=$1', [clave]) // no se guardó nada: se puede volver a intentar
      : pool.query('UPDATE operaciones_unicas SET estado=$2, cuerpo=$3 WHERE clave=$1', [clave, estado, cuerpo])
    ).catch((e) => console.error('[operación única] no se pudo anotar:', e.message));
    return anotada;
  };
  const jsonOriginal = res.json.bind(res);
  // Se anota ANTES de responder: si después se corta la conexión, el reintento encuentra la respuesta.
  res.json = (cuerpo) => {
    let texto = null;
    try { texto = JSON.stringify(cuerpo === undefined ? null : cuerpo); } catch (_e) { /* */ }
    const estado = res.statusCode;
    anotar(estado, texto && texto.length <= MAX_CUERPO ? texto : null).then(() => { res.status(estado); jsonOriginal(cuerpo); });
    return res;
  };
  // Respuestas que no son JSON (un PDF, un 204): no se repiten desde acá. Con 'close' NO: si el navegador cortó, el
  // guardado sigue en marcha y soltarlo haría que el reintento lo repita.
  res.on('finish', () => { anotar(res.statusCode, null); });
  return next();
}

module.exports = { operacionUnica };
