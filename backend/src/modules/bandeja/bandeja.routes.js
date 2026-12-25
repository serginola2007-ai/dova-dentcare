/* /api/bandeja: conversaciones de WhatsApp de la clínica (permiso whatsapp.send). */
const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware'); const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware'); const { requirePermiso } = require('../../middlewares/rbac.middleware');
const s = require('./bandeja.service');
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
router.get('/config', requirePermiso('whatsapp.send'), h((req) => s.configuracion(req.clinicaId)));
router.put('/config', requirePermiso('clinica.config.manage'), h((req) => s.guardarConfiguracion(req.clinicaId, req.body || {}, req.usuario)));
router.get('/equipo', requirePermiso('whatsapp.send'), h((req) => s.equipo(req.clinicaId)));
router.get('/', requirePermiso('whatsapp.send'), h((req) => s.listar(req.clinicaId, req.query, req.usuario)));
router.get('/:id', requirePermiso('whatsapp.send'), h((req) => s.abrir(req.clinicaId, req.params.id)));
router.patch('/:id', requirePermiso('whatsapp.send'), h((req) => s.cambiar(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
router.post('/:id/responder', requirePermiso('whatsapp.send'), h((req) => s.responder(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
router.get('/:id/archivo/:mensajeId', requirePermiso('whatsapp.send'), async (req, res, next) => {
  try {
    const a = await s.media(req.clinicaId, req.params.id, req.params.mensajeId); const ver = /^(image\/(jpeg|png|webp)|audio\/(ogg|mpeg|mp4|aac|amr)|application\/pdf|video\/mp4)/.test(a.mime);
    res.set({ 'Content-Type': ver ? a.mime : 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store', 'Content-Disposition': `${ver ? 'inline' : 'attachment'}; filename="${String(a.nombre || 'archivo').replace(/[^\w.\- ]/g, '_')}"` }).end(a.datos);
  } catch (e) { next(e); }
});
module.exports = router;
