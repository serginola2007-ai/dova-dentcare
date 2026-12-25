/* Claves de la API de cada clínica: crear (se muestra una sola vez), dar de baja y ver el registro de uso. */
const express = require('express'); const crypto = require('crypto');
const { query } = require('../../config/db');
const { authMiddleware } = require('../../middlewares/auth.middleware'); const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware'); const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware'); const auditoria = require('../../utils/auditoria'); const { hoyIso } = require('../../utils/recurso');
const { PERMISOS } = require('./recursos'); const { huella } = require('./api.publica');

const router = express.Router(); router.use(authMiddleware, resolverClinicaMiddleware, requirePermiso('api.manage'));
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const auditar = (q, accion, id, detalle) => auditoria.registrar({ clinicaId: q.clinicaId, usuarioId: q.usuario.id, usuarioNombre: q.usuario.nombre, accion, modulo: 'api', entidadId: id, detalle });
const entero = (v, que, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max || typeof v === 'object') throw new ApiError(400, `${que}: tiene que ser un número entre ${min} y ${max}`); return n; };

router.get('/', h(async (q) => ({ permisos: PERMISOS, claves: (await query(`SELECT k.id, k.nombre, k.prefijo, k.permisos, k.por_minuto AS "porMinuto", k.vence_en::text AS vence, k.vence_en < $2::date AS vencida, k.ultimo_uso AS "ultimoUso", k.creado_en AS "creadoEn", u.nombre AS "creadaPor",
    (SELECT count(*)::int FROM api_registros r WHERE r.clave_id=k.id AND r.creado_en > now() - interval '30 days') AS usos FROM api_claves k LEFT JOIN usuarios u ON u.id=k.creado_por WHERE k.clinica_id=$1 AND k.revocada_en IS NULL ORDER BY k.id DESC`, [q.clinicaId, hoyIso()])).rows })));
router.post('/', h(async (q) => {
  // El soporte de DOVA no puede llevarse una llave de la clínica.
  if (q.usuario.soporte) throw new ApiError(403, 'Las claves las crea la clínica, no el soporte de DOVA');
  const b = q.body || {}; const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : ''; if (!nombre || nombre.length > 80) throw new ApiError(400, 'Poné un nombre de hasta 80 letras, por ejemplo el del sistema que la va a usar');
  if (!Array.isArray(b.permisos) || !b.permisos.length || b.permisos.some((p) => typeof p !== 'string' || !Object.hasOwn(PERMISOS, p))) throw new ApiError(400, 'Elegí al menos un permiso'); const porMinuto = entero(b.porMinuto ?? 60, 'Los pedidos por minuto', 1, 600);
  let vence = null; if (b.vence) { const d = new Date(`${b.vence}T12:00:00Z`); if (typeof b.vence !== 'string' || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== b.vence) throw new ApiError(400, 'La fecha de vencimiento no es válida'); if (b.vence < hoyIso()) throw new ApiError(400, 'La fecha de vencimiento ya pasó'); vence = b.vence; }
  if ((await query('SELECT count(*)::int n FROM api_claves WHERE clinica_id=$1 AND revocada_en IS NULL', [q.clinicaId])).rows[0].n >= 20) throw new ApiError(409, 'Hasta 20 claves por clínica: dá de baja las que no se usen');
  const prefijo = Array.from(crypto.randomBytes(10), (x) => 'abcdefghijklmnopqrstuvwxyz012345'[x % 32]).join(''); const clave = `dova_${prefijo}_${crypto.randomBytes(32).toString('base64url')}`;
  const id = (await query('INSERT INTO api_claves (clinica_id, nombre, prefijo, hash, permisos, por_minuto, vence_en, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id', [q.clinicaId, nombre, prefijo, huella(clave), [...new Set(b.permisos)], porMinuto, vence, q.usuario.id])).rows[0].id;
  await auditar(q, 'crear_clave_api', id, { nombre, permisos: b.permisos, porMinuto, vence }); require('../../utils/alertas').alertarAdmins(q.clinicaId, { clave: `api-clave-${id}`, titulo: 'Se creó una clave para otro sistema', mensaje: `${q.usuario.nombre} creó «${nombre}». Si no lo esperabas, dala de baja.`, ruta: 'integraciones', alUsuario: null }).catch(() => {}); return { id, clave };
}));
router.post('/:id/baja', h(async (q) => { const id = entero(q.params.id, 'La clave', 1, 2147483647); const r = await query('UPDATE api_claves SET revocada_en=now() WHERE id=$1 AND clinica_id=$2 AND revocada_en IS NULL RETURNING nombre', [id, q.clinicaId]); if (!r.rowCount) throw new ApiError(404, 'Clave no encontrada'); await auditar(q, 'baja_clave_api', id, { nombre: r.rows[0].nombre }); return { ok: true }; }));
router.get('/registro', h(async (q) => {
  const pag = entero(q.query.pagina ?? 1, 'La página', 1, 100000); const clave = q.query.claveId ? entero(q.query.claveId, 'La clave', 1, 2147483647) : null; const err = q.query.errores === '1';
  const r = (await query(`SELECT r.metodo, r.ruta, r.estado, r.ms, r.ip, r.creado_en AS "creadoEn", k.nombre AS clave, count(*) OVER()::int AS total FROM api_registros r JOIN api_claves k ON k.id=r.clave_id WHERE r.clinica_id=$1 AND ($2::int IS NULL OR r.clave_id=$2) AND (NOT $3::boolean OR r.estado >= 400) ORDER BY r.id DESC LIMIT 50 OFFSET $4`, [q.clinicaId, clave, err, (pag - 1) * 50])).rows;
  return { total: r[0] ? r[0].total : 0, pagina: pag, porPagina: 50, items: r.map(({ total: _t, ...x }) => x) };
}));
async function limpiar() { return { borrados: (await query("DELETE FROM api_registros WHERE creado_en < now() - interval '90 days'")).rowCount }; }
module.exports = { router, limpiar };
