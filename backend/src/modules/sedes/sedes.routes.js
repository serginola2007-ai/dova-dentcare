const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware'); const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware'); const { requirePermiso } = require('../../middlewares/rbac.middleware');
const s = require('./sedes.service');

const router = express.Router(); router.use(authMiddleware, resolverClinicaMiddleware);
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } }; const puede = requirePermiso('sedes.manage');
router.get('/mias', h((q) => s.mias(q.clinicaId, q.usuario))); // las que puede usar quien entró (para el selector)
router.get('/', puede, h((q) => s.listar(q.clinicaId)));
router.post('/', puede, h((q) => s.crear(q.clinicaId, q.body || {}, q.usuario)));
router.get('/comparar', puede, h((q) => s.comparar(q.clinicaId, q.query)));
router.post('/trasladar', puede, h((q) => s.trasladar(q.clinicaId, q.body || {}, q.usuario)));
router.put('/usuarios/:id', puede, h((q) => s.deUsuario(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.put('/odontologos/:id', puede, h((q) => s.deOdontologo(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.put('/:id', puede, h((q) => s.actualizar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
module.exports = router;
