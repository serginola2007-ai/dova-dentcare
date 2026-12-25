const express = require('express');
const multer = require('multer');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const s = require('./conciliacion.service');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
const ver = requirePermiso('conciliacion.manage');
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const subir = (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 } }).single('archivo')(req, res, (err) => (err ? next(new ApiError(400, err.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 5 MB' : 'No se pudo recibir el archivo')) : next()));

router.get('/', ver, h((q) => s.listar(q.clinicaId, q.query)));
router.get('/resumen', ver, h((q) => s.resumen(q.clinicaId)));
router.post('/extractos', ver, subir, h((q) => s.cargar(q.clinicaId, q.file, q.body, q.usuario)));
router.delete('/extractos/:id', ver, h((q) => s.quitar(q.clinicaId, q.params.id, q.usuario)));
router.post('/seguras', ver, h((q) => s.conciliarSeguras(q.clinicaId, q.body || {}, q.usuario)));
router.get('/movimientos/:id/buscar', ver, h((q) => s.buscar(q.clinicaId, q.params.id, q.query)));
router.post('/movimientos/:id/conciliar', ver, h((q) => s.conciliar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/movimientos/:id/cobrar', ver, requirePermiso('pagos.create'), h((q) => s.cobrar(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/movimientos/:id/aparte', ver, h((q) => s.aparte(q.clinicaId, q.params.id, q.body || {}, q.usuario)));
router.post('/movimientos/:id/deshacer', ver, h((q) => s.deshacer(q.clinicaId, q.params.id, q.usuario)));
module.exports = router;
