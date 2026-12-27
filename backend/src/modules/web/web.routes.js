/* Rutas de la página web.
   /api/web/publico/... : sin sesión (lo usa la página pública). Solo expone
   horarios libres y lo que la propia persona cargó.
   /api/web/...          : panel interno de DOVA (con sesión y permisos). */
const express = require('express');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const multer = require('multer');
const s = require('./web.service');
const portal = require('./portal.service');
const privacidad = require('../privacidad/privacidad.service');
const { ApiError } = require('../../middlewares/error.middleware');
const { str } = require('../../utils/texto');

// Archivos (comprobantes y QR): en memoria, máximo 5 MB, un solo archivo.
const subir = (campo) => (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single(campo)(req, res, (err) => {
  if (err) return next(new ApiError(400, err.code === 'LIMIT_FILE_SIZE' ? 'El archivo no puede pesar más de 5 MB' : 'No se pudo leer el archivo'));
  next();
});

const h = (fn) => async (req, res, next) => { try { res.json(await fn(req, res)); } catch (e) { next(e); } };
const ip = (req) => req.ip || 'x';
// Clínica de la página: la manda web.js según la dirección /c/<código>/ (cabecera; en imágenes, ?clinica=).
const ref = (req) => { const v = req.get('X-DOVA-Clinica') || req.query.clinica; return v ? { slug: String(v).toLowerCase() } : {}; };

// ---------------- Público ----------------
const publico = express.Router();
publico.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
publico.get('/info', h((req) => s.infoPublica(ref(req))));
publico.get('/disponibilidad', h((req) => s.disponibilidad({ tratamientoId: req.query.tratamientoId, odontologoId: req.query.odontologoId, fecha: req.query.fecha }, ref(req))));
publico.post('/reservar', async (req, res, next) => { try { res.status(201).json(await s.reservar(req.body || {}, ip(req), ref(req))); } catch (e) { next(e); } });
publico.get('/turno/:token', h((req) => s.turnoPublico(req.params.token)));
publico.post('/turno/:token/:accion', h((req) => s.accionTurno(req.params.token, req.params.accion, ip(req))));
publico.post('/registro', async (req, res, next) => { try { res.status(201).json(await s.registrar(req.body || {}, ip(req), ref(req))); } catch (e) { next(e); } });
publico.post('/consulta', async (req, res, next) => { try { res.status(201).json(await s.consultar(req.body || {}, ip(req), ref(req))); } catch (e) { next(e); } });
// Logo de la clínica para la página (el mismo de los comprobantes).
publico.get('/logo', async (req, res, next) => {
  try {
    const c = await s.clinicaPublica(ref(req));
    const fac = require('../facturacion/facturacion.service');
    const l = await fac.obtenerLogo(c.id);
    if (!l) return res.status(404).end();
    res.type(l.logo_mime).set('Cache-Control', 'public, max-age=600').send(l.logo);
  } catch (e) { next(e); }
});

publico.get('/qr', async (req, res, next) => {
  try {
    const c = await s.clinicaPublica(ref(req));
    const q = await s.obtenerQr(c.id);
    if (!q) return res.status(404).end();
    res.type(q.qr_mime).set('Cache-Control', 'no-cache').send(q.qr);
  } catch (e) { next(e); }
});

// ---------------- Portal del paciente (cuenta en la web) ----------------
const cuenta = express.Router();
cuenta.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
// La sesión se entrega en una cookie HttpOnly: el token nunca llega al JavaScript de la página.
const cookiesU = require('../../utils/cookies');
const COOKIE_PORTAL = require('../../config/seguridad').cookies.portal;
const conSesion = (fn) => async (req, res, next) => {
  try {
    const r = await fn(req);
    if (r && r.token) {
      cookiesU.poner(req, res, COOKIE_PORTAL, r.token, 7 * 24 * 3600);
      const { token, ...resto } = r; void token;
      return res.json({ ok: true, ...resto });
    }
    return res.json(r);
  } catch (e) { return next(e); }
};
cuenta.post('/registro', conSesion((req) => portal.registrarse(req.body || {}, ip(req), ref(req))));
cuenta.post('/pedir-codigo', h((req) => portal.pedirCodigoClinica(req.body || {}, ip(req), ref(req))));
cuenta.post('/activar', conSesion((req) => portal.activar(req.body || {}, ip(req), ref(req))));
cuenta.post('/ingresar', conSesion((req) => portal.ingresar(req.body || {}, ip(req), ref(req))));
cuenta.use(portal.autenticar);
// La cuenta es de una clínica: en la página de otra no hay sesión (hay que ingresar ahí).
cuenta.use(async (req, res, next) => {
  try {
    const r = ref(req);
    if (r.slug && (await s.clinicaPublica(r)).id !== req.portal.clinicaId) throw new ApiError(401, 'Iniciá sesión para continuar');
    next();
  } catch (e) { next(e); }
});
// Pasa una sesión guardada por la versión anterior (token en el navegador) a la cookie.
cuenta.post('/migrar-sesion', conSesion((req) => portal.sesionNueva(req.portal)));
// Cerrar sesión: esta sesión deja de valer al instante (aunque alguien hubiera copiado el token).
cuenta.post('/salir', async (req, res, next) => {
  try {
    await require('../../utils/sesiones').revocarJti(req.portalToken.jti, req.portalToken.exp);
    cookiesU.borrar(req, res, COOKIE_PORTAL);
    res.json({ ok: true });
  } catch (e) { next(e); }
});
cuenta.get('/yo', h((req) => portal.yo(req.portal)));
cuenta.post('/clave', conSesion((req) => portal.cambiarClave(req.portal, req.body || {})));
cuenta.get('/turnos', h((req) => portal.turnos(req.portal)));
cuenta.post('/turnos/:id/:accion', h((req) => portal.accionTurno(req.portal, req.params.id, req.params.accion)));
cuenta.post('/reservar', async (req, res, next) => { try { res.status(201).json(await portal.reservar(req.portal, req.body || {})); } catch (e) { next(e); } });
cuenta.get('/estado', h((req) => portal.cuenta(req.portal)));
const pc = require('./portal.clinico');
const pdf = (fn) => async (req, res, next) => { try { await fn(req.portal, req.params.id, res); } catch (e) { next(e); } };
cuenta.put('/yo', h((req) => pc.actualizarDatos(req.portal, req.body || {})));
cuenta.get('/privacidad', h((req) => privacidad.preferencias(req.portal)));
cuenta.put('/privacidad', h((req) => privacidad.guardarPreferencias(req.portal, req.body || {})));
cuenta.post('/privacidad/pedidos', h((req) => privacidad.desdePortal(req.portal, req.body || {})));
cuenta.get('/antecedentes', h((req) => pc.antecedentes(req.portal)));
cuenta.put('/antecedentes', h((req) => pc.guardarAntecedentes(req.portal, req.body || {})));
cuenta.get('/clinico', h((req) => pc.clinico(req.portal)));
cuenta.get('/recetas/:id', pdf(pc.recetaPdf));
cuenta.get('/presupuestos/:id', pdf(pc.presupuestoPdf));
cuenta.get('/estudios/:id', pdf(pc.estudioArchivo));
cuenta.get('/recibos/:id', async (req, res, next) => { try { await portal.reciboPdf(req.portal, req.params.id, res); } catch (e) { next(e); } });
cuenta.get('/facturas/:id', async (req, res, next) => { try { await portal.facturaPdf(req.portal, req.params.id, res); } catch (e) { next(e); } });
cuenta.post('/pagos', subir('comprobante'), async (req, res, next) => { try { res.status(201).json(await portal.informarPago(req.portal, req.body || {}, req.file)); } catch (e) { next(e); } });

// ---------------- Panel interno ----------------
const interno = express.Router();
interno.use(authMiddleware, resolverClinicaMiddleware);
interno.get('/solicitudes', requirePermiso('web.ver', 'web.configurar'), h((req) => s.listarSolicitudes(req.clinicaId, req.query)));
interno.patch('/solicitudes/:id', requirePermiso('web.ver'), h((req) => s.resolverSolicitud(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
interno.post('/solicitudes/:id/aplicar', requirePermiso('web.ver'), requirePermiso('pacientes.edit'), h((req) => s.aplicarAFicha(req.clinicaId, req.params.id, (req.body || {}).campos, req.usuario)));
interno.get('/config', requirePermiso('web.configurar', 'web.ver'), h(async (req) => { const cfg = await s.obtenerConfig(req.clinicaId); return { ...cfg, fuera_de_horario: await s.fueraDeHorario(req.clinicaId, cfg) }; }));
interno.post('/config/qr', requirePermiso('web.configurar'), subir('qr'), h((req) => s.guardarQr(req.clinicaId, req.file, req.usuario)));
interno.post('/correo/prueba', requirePermiso('web.configurar'), h(async (req) => {
  const correo = require('../../utils/correo');
  const para = str((req.body || {}).email).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) throw new ApiError(400, 'Escribí un email válido');
  if (!correo.configurado()) throw new ApiError(409, 'El envío de emails no está configurado en el servidor (faltan los datos SMTP).');
  try { await correo.enviar({ para, asunto: 'Prueba de email de la página web', texto: 'Si recibiste esto, el envío de emails funciona.', htmlCuerpo: correo.html('Funciona', ['<p>Si recibiste esto, el envío de emails de la página web funciona.</p>']) }); }
  catch (e) { throw new ApiError(502, `No se pudo enviar: ${e.message}`); }
  return { ok: true };
}));
// Pagos informados desde la web (comprobantes)
interno.get('/pagos', requirePermiso('web.ver'), h((req) => portal.listarPagos(req.clinicaId, req.query)));
interno.get('/pagos/:id/comprobante', requirePermiso('web.ver'), async (req, res, next) => {
  try { const c = await portal.comprobante(req.clinicaId, req.params.id); res.type(c.comprobante_mime).set('Cache-Control', 'private, no-store').set('Content-Disposition', 'inline').send(c.comprobante); } catch (e) { next(e); }
});
interno.post('/pagos/:id/aprobar', requirePermiso('web.ver'), requirePermiso('pagos.create'), h((req) => portal.aprobarPago(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
interno.post('/pagos/:id/rechazar', requirePermiso('web.ver'), h((req) => portal.rechazarPago(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
interno.get('/accesos', requirePermiso('web.ver'), h((req) => portal.listarAccesos(req.clinicaId, req.query)));
interno.post('/pacientes/:id/codigo', requirePermiso('web.ver'), h((req) => portal.generarCodigo(req.clinicaId, req.params.id, req.usuario)));
interno.post('/pacientes/:id/desactivar-cuenta', requirePermiso('web.ver'), h((req) => portal.desactivarCuenta(req.clinicaId, req.params.id, req.usuario)));
interno.post('/pacientes/:id/verificar', requirePermiso('pacientes.edit'), h((req) => portal.verificarPaciente(req.clinicaId, req.params.id, req.usuario)));
interno.put('/config', requirePermiso('web.configurar'), h(async (req) => { const cfg = await s.guardarConfig(req.clinicaId, req.body || {}, req.usuario); return { ...cfg, fuera_de_horario: await s.fueraDeHorario(req.clinicaId, cfg) }; }));

module.exports = { publico, interno, cuenta };
