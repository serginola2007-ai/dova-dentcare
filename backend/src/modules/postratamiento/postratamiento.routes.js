const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const s = require('./postratamiento.service');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const ver = requirePermiso(...s.VER);
router.get('/', ver, h((q) => s.panel(q.clinicaId, q.query)));
router.post('/sugeridos', requirePermiso('tratamientos.manage'), h((q) => s.usarSugeridos(q.clinicaId, q.usuario)));
router.post('/controles/:id/enviar', ver, h((q) => s.enviarManual(q.clinicaId, q.params.id, q.usuario)));
router.post('/controles/:id/atender', ver, h((q) => s.atender(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/:id/cerrar', ver, h((q) => s.cerrar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
module.exports = router;
