const express = require('express');
const controller = require('./inventario.controller');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');

const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);

const kits = require('./kits.service');
const hk = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
router.get('/kits', requirePermiso('inventario.view'), hk((req) => kits.resumen(req.clinicaId)));
router.get('/kits/:tratamientoId', requirePermiso('inventario.view'), hk((req) => kits.obtener(req.clinicaId, req.params.tratamientoId)));
router.put('/kits/:tratamientoId', requirePermiso('inventario.manage'), hk((req) => kits.guardar(req.clinicaId, req.params.tratamientoId, req.body && req.body.items, req.usuario)));

router.get('/proveedores', requirePermiso('inventario.view'), controller.listarProveedores);
router.post('/proveedores', requirePermiso('proveedores.manage'), controller.crearProveedor);

router.get('/insumos', requirePermiso('inventario.view'), controller.listarInsumos);
router.post('/insumos', requirePermiso('inventario.manage'), controller.crearInsumo);
router.put('/insumos/:id', requirePermiso('inventario.manage'), controller.actualizarInsumo);
router.get('/insumos/:id/lotes', requirePermiso('inventario.view'), controller.listarLotes);
router.get('/vencimientos', requirePermiso('inventario.view'), controller.porVencer);
router.post('/insumos/:id/movimiento', requirePermiso('inventario.manage'), controller.registrarMovimiento);
router.get('/insumos/:id/movimientos', requirePermiso('inventario.view'), controller.listarMovimientos);

router.post('/compras', requirePermiso('proveedores.manage'), controller.crearCompra);

// Órdenes de compra y qué comprar (ordenes.js).
const ord = require('./ordenes');
router.get('/pronostico', requirePermiso('inventario.view'), hk((req) => ord.pronostico(req.clinicaId, req.query)));
router.get('/ordenes', requirePermiso('inventario.view'), hk((req) => ord.listar(req.clinicaId, req.query)));
router.get('/ordenes/:id', requirePermiso('inventario.view'), hk((req) => ord.obtener(req.clinicaId, req.params.id)));
router.post('/ordenes', requirePermiso('inventario.view'), hk((req) => ord.crear(req.clinicaId, req.body || {}, req.usuario)));
router.put('/ordenes/:id', requirePermiso('inventario.manage', 'proveedores.manage', 'compras.aprobar'), hk((req) => ord.editar(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
router.post('/ordenes/:id/resolver', requirePermiso('compras.aprobar'), hk((req) => ord.resolver(req.clinicaId, req.params.id, req.body || {}, req.usuario)));
router.post('/ordenes/:id/recibir', requirePermiso('inventario.manage', 'proveedores.manage'), hk((req) => ord.recibir(req.clinicaId, req.params.id, req.body || {}, req.usuario)));

// Consumo al atender: kit base, insumos de un turno, consumo por mes y kits sugeridos.
router.get('/kit-base', requirePermiso('inventario.view'), hk((req) => kits.obtenerBase(req.clinicaId)));
router.put('/kit-base', requirePermiso('inventario.manage'), hk((req) => kits.guardarBase(req.clinicaId, (req.body || {}).items, req.usuario)));
router.get('/consumo', requirePermiso('inventario.view'), hk((req) => kits.consumo(req.clinicaId, req.query.meses)));
router.post('/kits-sugeridos', requirePermiso('inventario.manage'), hk((req) => kits.cargarSugeridos(req.clinicaId, req.usuario)));
router.get('/consumos/turno/:id', requirePermiso('inventario.view', 'agenda.view'), hk((req) => kits.consumosTurno(req.clinicaId, req.params.id)));
router.put('/consumos/turno/:id', requirePermiso('inventario.manage', 'historia_clinica.edit', 'agenda.edit'), hk((req) => kits.corregirTurno(req.clinicaId, req.params.id, (req.body || {}).items, req.usuario)));

module.exports = router;
