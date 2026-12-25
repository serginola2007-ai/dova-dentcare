const express = require('express');
const controller = require('./historia.controller');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');

const { ApiError } = require('../../middlewares/error.middleware');
const { query } = require('../../config/db');
const auditoria = require('../../utils/auditoria');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
// Dictado: qué autorizó la clínica. Lo dictado nunca pasa por el servidor de DOVA hasta que el profesional lo suma a la consulta.
const modoDictado = async (cid) => { const x = (await query('SELECT dictado_modo AS modo, dictado_autorizado_por AS por, dictado_autorizado_en AS en FROM clinicas WHERE id=$1', [cid])).rows[0]; return x; };
router.get('/dictado', requirePermiso('historia_clinica.edit', 'pacientes.clinical.edit', 'clinica.config.manage'), async (req, res, next) => { try { res.json(await modoDictado(req.clinicaId)); } catch (e) { next(e); } });
router.put('/dictado', requirePermiso('clinica.config.manage'), async (req, res, next) => {
  try {
    const { modo, acepto } = req.body || {}; if (!['no', 'equipo', 'servicio'].includes(modo)) throw new ApiError(400, 'Elegí una de las tres opciones');
    if (req.usuario.soporte) throw new ApiError(403, 'El dictado lo autoriza la clínica, no el soporte de DOVA');
    if (modo === 'servicio' && acepto !== true) throw new ApiError(400, 'Para usar el servicio de voz del navegador hay que marcar la autorización');
    await query('UPDATE clinicas SET dictado_modo=$2, dictado_autorizado_por=$3, dictado_autorizado_en=now() WHERE id=$1', [req.clinicaId, modo, req.usuario.nombre]);
    await auditoria.registrar({ clinicaId: req.clinicaId, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre, accion: 'cambiar_dictado', modulo: 'configuracion', entidadId: req.clinicaId, detalle: { modo } }); res.json(await modoDictado(req.clinicaId));
  } catch (e) { next(e); }
});
router.get('/paciente/:pacienteId', requirePermiso('historia_clinica.view', 'pacientes.clinical.view'), controller.listarPorPaciente);
router.get('/paciente/:pacienteId/timeline', requirePermiso('historia_clinica.view', 'pacientes.clinical.view'), controller.timelinePaciente);
router.get('/paciente/:pacienteId/pieza/:pieza', requirePermiso('historia_clinica.view', 'pacientes.clinical.view'), controller.listarPorPieza);
router.get('/paciente/:pacienteId/contexto', requirePermiso('historia_clinica.view', 'pacientes.clinical.view'), controller.contextoConsulta);
router.post('/', requirePermiso('historia_clinica.edit', 'pacientes.clinical.edit'), controller.crear);
router.put('/:id', requirePermiso('historia_clinica.edit', 'pacientes.clinical.edit'), controller.actualizarBorrador);
router.post('/:id/firmar', requirePermiso('historia_clinica.edit', 'pacientes.clinical.edit'), controller.firmar);
router.post('/:id/enmienda', requirePermiso('historia_clinica.edit', 'pacientes.clinical.edit'), controller.crearEnmienda);
module.exports = router;
