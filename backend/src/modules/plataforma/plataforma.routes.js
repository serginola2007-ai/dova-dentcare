const express = require('express');
const s = require('./plataforma.service');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');

const router = express.Router();
router.use(authMiddleware, requirePermiso('plataforma.manage'));
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };

router.get('/catalogo', h(() => s.catalogo()));
// Estado del sistema: base, memoria, versión, servicios configurados y últimos errores (sin datos de pacientes).
router.get('/sistema', h(() => require('../../utils/monitoreo').estado()));
router.get('/resumen', h(() => s.resumen()));
router.get('/cobros', h((r) => s.cobros(r.query.mes ? String(r.query.mes) : undefined)));
router.get('/clinicas', h(() => s.listar()));
router.get('/clinicas/:id', h((r) => s.detalle(r.params.id)));
router.post('/clinicas/:id/clave-admin', h((r) => s.nuevaClaveAdmin(r.params.id, r.usuario)));
router.post('/clinicas/:id/cerrar-sesiones', h((r) => s.cerrarSesiones(r.params.id, r.usuario)));
router.post('/clinicas', h((r) => s.crear(r.body || {}, r.usuario)));
router.put('/clinicas/:id', h((r) => s.editar(r.params.id, r.body || {}, r.usuario)));
router.post('/clinicas/:id/suspender', h((r) => s.suspender(r.params.id, (r.body || {}).motivo, r.usuario)));
router.post('/clinicas/:id/reactivar', h((r) => s.reactivar(r.params.id, r.usuario)));
router.post('/clinicas/:id/demo', h((r) => require('./demo').cargar(Number(r.params.id), r.usuario)));
// Configuración de cada clínica desde el panel: datos, logo e integraciones (WhatsApp, Pagopar).
const conf = require('./configuracion');
const multer = require('multer');
const { ApiError } = require('../../middlewares/error.middleware');
const subirLogo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024, files: 1 } }).single('logo');
router.get('/clinicas/:id/configuracion', h((r) => conf.obtener(r.params.id)));
router.put('/clinicas/:id/configuracion/datos', h((r) => conf.guardarDatos(r.params.id, r.body || {}, r.usuario)));
router.put('/clinicas/:id/configuracion/integraciones', h((r) => conf.guardarIntegraciones(r.params.id, r.body || {}, r.usuario)));
router.post('/clinicas/:id/configuracion/probar-whatsapp', h((r) => conf.probarWhatsapp(r.params.id)));
router.post('/clinicas/:id/configuracion/logo', (req, res, next) => subirLogo(req, res, (err) => {
  if (err) return next(new ApiError(400, err.code === 'LIMIT_FILE_SIZE' ? 'El logo no puede pesar más de 500 KB' : 'No se pudo leer la imagen'));
  conf.guardarLogo(req.params.id, req.file, req.usuario).then((r) => res.json(r)).catch(next);
}));
router.delete('/clinicas/:id/configuracion/logo', h((r) => conf.quitarLogo(r.params.id, r.usuario)));
router.get('/clinicas/:id/configuracion/logo', async (req, res, next) => {
  try { const l = await conf.logo(req.params.id); if (!l) return res.status(404).end(); res.type(l.logo_mime).set('Cache-Control', 'private, no-store').send(l.logo); } catch (e) { next(e); }
});
// Clínicas ficticias (completas, con datos inventados) para mostrar DOVA. Una por pedido.
router.get('/ficticias', h(() => require('./ficticias').estado()));
router.post('/ficticias/:indice', h((r) => require('./ficticias').crear(r.params.indice, r.usuario)));
router.get('/clinicas/:id/pagos', h((r) => s.pagos(r.params.id)));
router.post('/clinicas/:id/pagos', h((r) => s.registrarPago(r.params.id, r.body || {}, r.usuario)));
router.delete('/clinicas/:id/pagos/:pagoId', h((r) => s.borrarPago(r.params.id, r.params.pagoId, r.usuario)));

module.exports = router;
