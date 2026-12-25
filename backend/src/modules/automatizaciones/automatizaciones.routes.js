const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const s = require('./automatizaciones.service');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware, requirePermiso('automatizaciones.manage'));
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
router.get('/', h((q) => s.listar(q.clinicaId)));
router.post('/', h((q) => s.crear(q.clinicaId, q.body || {}, q.usuario)));
router.post('/vista-previa', h((q) => s.vistaPrevia(q.clinicaId, q.body || {})));
router.get('/historial', h((q) => s.historial(q.clinicaId, q.query)));
router.post('/historial/:id/reintentar', h((q) => s.reintentar(q.clinicaId, q.params.id, q.usuario)));
router.put('/:id', h((q) => s.actualizar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/:id/activar', h((q) => s.activar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.delete('/:id', h((q) => s.eliminar(q.clinicaId, q.params.id, q.usuario)));
module.exports = router;
