/* Acceso de soporte del dueño de DOVA a una clínica, SOLO con permiso de esa clínica.
   - La clínica (su administrador, clinica.config.manage) lo habilita por unas horas desde Configuración
     o lo quita cuando quiera: al quitarlo, el soporte que esté adentro vuelve a su panel al instante.
   - El proveedor entra desde su panel («Ingresar a la clínica») y sale con «Volver al panel».
   - Todo queda en el historial de la clínica y su administrador recibe un aviso al entrar el soporte. */
const express = require('express');
const { query } = require('../../config/db');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const { alertarAdmins } = require('../../utils/alertas');
const sesiones = require('../../utils/sesiones');
const authRepo = require('../auth/auth.repository');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const HORAS = [1, 4, 8, 24, 72];
const fmtHasta = (d) => new Date(d).toLocaleString('es-PY', { timeZone: 'America/Asuncion', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });

function clinicaPublica(c) {
  return { id: c.id, nombre: c.nombre, slug: c.slug, logoUrl: c.logo_url, faviconUrl: c.favicon_url, colorPrimario: c.color_primario, colorSecundario: c.color_secundario };
}

// ---- Lado de la clínica: ver, habilitar y quitar el acceso ----
router.get('/clinica', requirePermiso('clinica.config.manage'), h(async (req) => {
  const c = (await query('SELECT soporte_hasta, (soporte_hasta > now()) AS vigente FROM clinicas WHERE id=$1', [req.clinicaId])).rows[0] || {};
  const adentro = (await query('SELECT count(*)::int AS n FROM sesiones WHERE soporte_clinica_id=$1 AND cerrada_en IS NULL', [req.clinicaId])).rows[0].n;
  return { habilitado: !!c.vigente, hasta: c.vigente ? c.soporte_hasta : null, adentro: !!c.vigente && adentro > 0, opciones: HORAS };
}));

router.put('/clinica', requirePermiso('clinica.config.manage'), h(async (req) => {
  // El soporte, estando adentro, no puede darse más tiempo a sí mismo.
  if (req.usuario.soporte) throw new ApiError(403, 'El permiso de soporte lo maneja solo la clínica.');
  const horas = Number((req.body || {}).horas);
  if (!(horas === 0 || HORAS.includes(horas))) throw new ApiError(400, 'Elegí por cuántas horas habilitar el acceso.');
  const base = { clinicaId: req.clinicaId, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre, modulo: 'seguridad', ip: req.ip };
  if (horas === 0) {
    await query('UPDATE clinicas SET soporte_hasta=NULL WHERE id=$1', [req.clinicaId]);
    const sacadas = await sesiones.sacarSoporteDeClinica(req.clinicaId);
    await auditoria.registrar({ ...base, accion: 'soporte_quitado', detalle: { sesionesCerradas: sacadas } });
    return { habilitado: false, hasta: null };
  }
  const r = await query(`UPDATE clinicas SET soporte_hasta = now() + ($2 || ' hours')::interval WHERE id=$1 RETURNING soporte_hasta`, [req.clinicaId, String(horas)]);
  await auditoria.registrar({ ...base, accion: 'soporte_habilitado', detalle: { horas, hasta: r.rows[0].soporte_hasta } });
  return { habilitado: true, hasta: r.rows[0].soporte_hasta };
}));

// ---- Lado del proveedor: entrar, salir y saber dónde está ----
async function perfilPropio(req) {
  const u = await authRepo.findUsuarioById(Number(req.usuario.id));
  const c = (await query('SELECT * FROM clinicas WHERE id=$1', [u.clinica_id])).rows[0];
  return { permisos: await authRepo.getPermisosEfectivos(u.id, u.rol_id), clinica: clinicaPublica(c), soporte: null };
}

router.get('/estado', h(async (req) => {
  if (!req.usuario.soporte) return { soporte: null };
  const c = (await query('SELECT id, nombre, soporte_hasta FROM clinicas WHERE id=$1', [req.clinicaId])).rows[0];
  return { soporte: c ? { clinicaId: c.id, nombre: c.nombre, hasta: c.soporte_hasta } : null };
}));

router.post('/ingresar/:clinicaId', h(async (req) => {
  if (req.usuario.soporte) throw new ApiError(400, 'Ya estás adentro de una clínica. Volvé al panel primero.');
  if (!req.usuario.permisos.includes('plataforma.manage')) throw new ApiError(403, 'No tenés permiso para esto.');
  if (!req.sesionId) throw new ApiError(400, 'Volvé a iniciar sesión para usar el acceso de soporte.');
  if (!/^\d{1,9}$/.test(String(req.params.clinicaId))) throw new ApiError(404, 'No existe esa clínica.');
  const id = Number(req.params.clinicaId);
  const c = (await query('SELECT *, (soporte_hasta > now()) AS vigente FROM clinicas WHERE id=$1', [id])).rows[0];
  if (!c) throw new ApiError(404, 'No existe esa clínica.');
  if (id === Number(req.usuario.clinicaId)) throw new ApiError(400, 'Esa es tu propia clínica.');
  if (!c.vigente) {
    await auditoria.registrar({ clinicaId: id, usuarioId: req.usuario.id, usuarioNombre: `${req.usuario.nombre} (soporte de DOVA)`, accion: 'soporte_ingreso_rechazado', modulo: 'seguridad', resultado: 'denegado', ip: req.ip });
    throw new ApiError(403, 'Esta clínica no habilitó el acceso de soporte. Pedile a su administrador que lo habilite en Configuración → Acceso de soporte.', { codigo: 'SOPORTE_NO_HABILITADO' });
  }
  await sesiones.ponerSoporte(req.sesionId, id);
  await auditoria.registrar({ clinicaId: id, usuarioId: req.usuario.id, usuarioNombre: `${req.usuario.nombre} (soporte de DOVA)`, accion: 'soporte_ingreso', modulo: 'seguridad', ip: req.ip, detalle: { hasta: c.soporte_hasta } });
  await auditoria.registrar({ clinicaId: req.usuario.clinicaId, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre, accion: 'soporte_ingreso', modulo: 'plataforma', entidadId: id, ip: req.ip });
  await alertarAdmins(id, { clave: `soporte|${id}|${req.sesionId}`, tipo: 'seguridad', titulo: 'El soporte de DOVA entró a tu clínica', mensaje: `Entró con el permiso que habilitaste (vale hasta el ${fmtHasta(c.soporte_hasta)}). Todo lo que haga queda en el historial. Podés quitar el acceso cuando quieras en Configuración → Acceso de soporte.` });
  const permisos = await require('../../middlewares/auth.middleware').permisosSoporte(id);
  return { permisos, clinica: clinicaPublica(c), soporte: { clinicaId: id, nombre: c.nombre, hasta: c.soporte_hasta } };
}));

router.post('/salir', h(async (req) => {
  if (req.sesionId) {
    if (req.usuario.soporte) await auditoria.registrar({ clinicaId: req.clinicaId, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre, accion: 'soporte_salida', modulo: 'seguridad', ip: req.ip });
    await sesiones.ponerSoporte(req.sesionId, null);
  }
  return perfilPropio(req);
}));

module.exports = router;
