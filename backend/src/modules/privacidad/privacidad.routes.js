const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const s = require('./privacidad.service');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware, requirePermiso('privacidad.manage'));
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
router.get('/', h((q) => s.listar(q.clinicaId, q.query)));
router.post('/', h((q) => s.crear(q.clinicaId, q.body || {}, q.usuario)));
router.put('/ajustes', h((q) => s.guardarAjustes(q.clinicaId, q.body || {}, q.usuario)));
router.get('/accesos', h((q) => s.accesos(q.clinicaId, q.query)));
router.get('/paciente/:id/copia', async (req, res, next) => {
  try {
    const { wb, nombre } = await s.copia(req.clinicaId, req.params.id, req.usuario);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`); res.setHeader('Cache-Control', 'no-store');
    await wb.xlsx.write(res); res.end();
  } catch (e) { next(e); }
});
router.get('/paciente/:id', h((q) => s.sePuedeBorrar(q.clinicaId, q.params.id)));
router.post('/paciente/:id/no-contactar', h((q) => s.noContactar(q.clinicaId, q.params.id, q.usuario)));
router.post('/paciente/:id/eliminar', requirePermiso('pacientes.delete'), h((q) => s.borrar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/:id/resolver', h((q) => s.resolver(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
module.exports = router;
