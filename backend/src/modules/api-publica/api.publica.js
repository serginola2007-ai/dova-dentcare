/* API pública, versión 1: /api/publica/v1. Autenticación por clave (Authorization: Bearer dova_…), permisos, límite por clave,
   registro de cada pedido y documentación en /api/publica/v1/openapi.json. Las operaciones están en recursos.js. */
const express = require('express'); const crypto = require('crypto');
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { almacenMemoria } = require('../../middlewares/limite.middleware');
const { modulosHabilitados } = require('../../config/planes');
const { operacionUnica } = require('../../utils/operacionUnica');
const { hoyIso } = require('../../utils/recurso');
const { PERMISOS, OPERACIONES } = require('./recursos');

const huella = (s) => crypto.createHash('sha256').update(s).digest('hex'); const contador = almacenMemoria(); const FALLOS_IP = 30;
const router = express.Router({ mergeParams: true });

// ---------- Validación con el mismo esquema que se documenta
function valor(k, e, v) {
  const mal = (m) => { throw new ApiError(400, `«${k}»: ${m}`); };
  if (e.type === 'integer') { const n = typeof v === 'string' && /^\d{1,10}$/.test(v) ? Number(v) : v; if (!Number.isInteger(n)) mal('tiene que ser un número entero'); if (n < (e.minimum ?? 0) || n > (e.maximum ?? 2147483647)) mal(`tiene que estar entre ${e.minimum ?? 0} y ${e.maximum ?? 2147483647}`); return n; }
  if (typeof v !== 'string') mal('tiene que ser un texto'); const t = v.trim(); if (!t) mal('está vacío'); if (t.includes('\u0000')) mal('tiene caracteres no válidos'); if (e.maxLength && t.length > e.maxLength) mal(`hasta ${e.maxLength} caracteres`); if (e.enum && !e.enum.includes(t)) mal(`tiene que ser uno de: ${e.enum.join(', ')}`);
  if (e.pattern && !new RegExp(e.pattern).test(t)) mal(`formato no válido (ejemplo: ${e.example})`);
  if (e.format === 'date') { const d = new Date(`${t}T12:00:00Z`); if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) mal('tiene que ser una fecha AAAA-MM-DD'); }
  if (e.format === 'date-time' && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(t) || Number.isNaN(Date.parse(t)))) mal('tiene que ser fecha y hora ISO 8601 (ejemplo: 2027-03-15T09:30:00-03:00)');
  if (e.format === 'email' && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(t)) mal('no es un correo válido'); return t;
}
function validar(esquema = {}, requeridos = [], entrada) {
  if (entrada === null || typeof entrada !== 'object' || Array.isArray(entrada)) throw new ApiError(400, 'El cuerpo tiene que ser un objeto JSON');
  for (const k of Object.keys(entrada)) if (!Object.hasOwn(esquema, k)) throw new ApiError(400, `«${k.slice(0, 40)}» no existe en esta operación`); const out = {};
  for (const [k, e] of Object.entries(esquema)) { const v = entrada[k]; if (v === undefined || v === null) { if (requeridos.includes(k)) throw new ApiError(400, `Falta «${k}»`); if (e.default !== undefined) out[k] = e.default; continue; } out[k] = valor(k, e, v); }
  return out;
}

// ---------- Clave, plan y límite
async function autenticar(req, res, next) {
  try {
    const m = /^Bearer (dova_([a-z0-9]{10})_[A-Za-z0-9_-]{43})$/.exec(String(req.headers.authorization || '')); const ip = `api-mal|${req.ip}`;
    const k = m && (await query('SELECT k.*, k.vence_en::text AS vence, c.activa, c.plan, c.modulos_extra, c.modulos_quitar FROM api_claves k JOIN clinicas c ON c.id=k.clinica_id WHERE k.prefijo=$1', [m[2]])).rows[0];
    if (!k || !crypto.timingSafeEqual(Buffer.from(k.hash), Buffer.from(huella(m[1]))) || k.revocada_en || (k.vence && k.vence < hoyIso())) {
      const r = await contador.contar(ip, 600); if (r.cuenta > FALLOS_IP) { res.set('Retry-After', String(r.esperaSeg)); throw new ApiError(429, 'Demasiados intentos con claves no válidas'); }
      res.set('WWW-Authenticate', 'Bearer'); throw new ApiError(401, 'La clave no es válida, venció o fue dada de baja', { codigo: 'CLAVE_NO_VALIDA' });
    }
    if (!k.activa) throw new ApiError(403, 'El servicio de la clínica está suspendido', { codigo: 'CLINICA_SUSPENDIDA' }); if (!modulosHabilitados(k).has('api')) throw new ApiError(403, 'El plan de la clínica no incluye integraciones', { codigo: 'PLAN_NO_INCLUYE' });
    req.clave = k; req.clinicaId = k.clinica_id; const t0 = Date.now();
    res.on('finish', () => { const op = req.operacion; query('INSERT INTO api_registros (clinica_id, clave_id, metodo, ruta, estado, ms, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)', [k.clinica_id, k.id, req.method.slice(0, 8), op ? op.ruta : '(no existe)', res.statusCode, Date.now() - t0, String(req.ip).slice(0, 60)]).catch((e) => console.error('[api] registro:', e.message)); });
    if (!k.ultimo_uso || Date.now() - new Date(k.ultimo_uso).getTime() > 60000) query('UPDATE api_claves SET ultimo_uso=now() WHERE id=$1', [k.id]).catch(() => {});
    const r = await contador.contar(`api|${k.id}`, 60); res.set({ 'RateLimit-Limit': String(k.por_minuto), 'RateLimit-Remaining': String(Math.max(0, k.por_minuto - r.cuenta)), 'RateLimit-Reset': String(r.esperaSeg), 'Cache-Control': 'no-store' });
    if (r.cuenta > k.por_minuto) { res.set('Retry-After', String(r.esperaSeg)); throw new ApiError(429, `Pasaste el límite de ${k.por_minuto} pedidos por minuto`, { codigo: 'LIMITE' }); }
    // Para los servicios: no es una persona, así que no tiene id; en el historial queda el nombre de la clave.
    req.usuario = { id: null, nombre: `API: ${k.nombre}`, clinicaId: k.clinica_id, permisos: [] }; req.sesionId = `api-${k.id}`; next();
  } catch (e) { next(e); }
}

// ---------- Documentación (pública: no tiene datos de nadie)
const objeto = (p, requeridos) => ({ type: 'object', properties: p, ...(requeridos && requeridos.length ? { required: requeridos } : {}) });
function openapi() {
  const error = { description: 'Error', content: { 'application/json': { schema: objeto({ error: objeto({ message: { type: 'string' }, details: objeto({ codigo: { type: 'string' } }) }) }) } } }; const paths = {};
  for (const o of OPERACIONES) {
    const ruta = o.ruta.replace(/:(\w+)/g, '{$1}'); const params = [...(o.ruta.includes(':id') ? [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }] : []), ...Object.entries(o.query || {}).map(([name, { description, ...schema }]) => ({ name, in: 'query', required: (o.requeridos || []).includes(name), ...(description ? { description } : {}), schema }))];
    if (o.metodo === 'post') params.push({ name: 'Idempotency-Key', in: 'header', required: false, description: 'De 16 a 64 letras, números o guiones. Si repetís el mismo pedido con la misma clave dentro de 15 minutos, se devuelve la primera respuesta sin volver a guardar.', schema: { type: 'string' } });
    (paths[ruta] ||= {})[o.metodo] = { summary: o.resumen, ...(o.detalle ? { description: o.detalle } : {}), 'x-permiso': o.permiso || null, parameters: params, ...(o.cuerpo ? { requestBody: { required: true, content: { 'application/json': { schema: objeto(o.cuerpo, o.requeridos) } } } } : {}),
      responses: { [o.estado || 200]: { description: 'Correcto', content: { 'application/json': { schema: o.lista ? objeto({ datos: { type: 'array', items: objeto(o.lista) }, siguiente: { type: 'integer', nullable: true } }) : objeto(o.respuesta) } } }, 400: error, 401: error, 403: error, ...(o.ruta.includes(':id') || o.cuerpo ? { 404: error } : {}), ...(o.metodo === 'post' ? { 409: error } : {}), 429: error } };
  }
  return { openapi: '3.0.3', info: { title: 'API de DOVA', version: '1.0.0', description: 'Para conectar otros sistemas con la clínica. No incluye datos clínicos.' }, servers: [{ url: '/api/publica/v1' }], security: [{ clave: [] }], components: { securitySchemes: { clave: { type: 'http', scheme: 'bearer', bearerFormat: 'dova_…' } } }, 'x-permisos': PERMISOS, paths };
}
router.get('/v1/openapi.json', (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(openapi()));

// ---------- Operaciones
for (const o of OPERACIONES) {
  router[o.metodo](`/v1${o.ruta}`, (req, _res, next) => { req.operacion = o; next(); }, autenticar, async (req, res, next) => {
    try {
      if (o.permiso && !req.clave.permisos.includes(o.permiso)) throw new ApiError(403, `Esta clave no tiene el permiso «${o.permiso}»`, { codigo: 'SIN_PERMISO' });
      const id = o.ruta.includes(':id') ? { id: valor('id', { type: 'integer', minimum: 1 }, req.params.id) } : {}; const c = { clinicaId: req.clinicaId, usuario: req.usuario, permisos: req.clave.permisos, ruta: id, query: validar(o.query, o.cuerpo ? [] : o.requeridos, { ...req.query }), cuerpo: o.metodo === 'post' ? validar(o.cuerpo, o.requeridos, req.body || {}) : undefined };
      const responder = async () => { res.status(o.estado || 200).json(await o.hacer(c)); }; const idem = req.get('Idempotency-Key'); if (o.metodo !== 'post' || !idem) return await responder();
      if (!/^[\w-]{16,64}$/.test(idem)) throw new ApiError(400, 'Idempotency-Key: de 16 a 64 letras, números o guiones'); req.headers['x-dova-operacion'] = idem; return await operacionUnica(req, res, (e) => (e ? next(e) : responder().catch(next)));
    } catch (e) { return next(e); }
  });
}
router.use((req, res, next) => autenticar(req, res, (e) => next(e || new ApiError(404, 'Esa operación no existe en la API. La documentación está en /dova/api.html'))));

module.exports = { router, openapi, huella };
