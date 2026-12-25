const service = require('./presupuestos.service');
async function listarPorPaciente(req, res, next) { try { res.json(await service.listarPorPaciente(req.clinicaId, req.params.pacienteId)); } catch (e) { next(e); } }
async function obtener(req, res, next) { try { res.json(await service.obtener(req.clinicaId, req.params.id)); } catch (e) { next(e); } }
async function crear(req, res, next) { try { res.status(201).json(await service.crear(req.clinicaId, req.body, req.usuario)); } catch (e) { next(e); } }
async function cambiarEstado(req, res, next) { try { res.json(await service.cambiarEstado(req.clinicaId, req.params.id, req.body.estado, req.usuario)); } catch (e) { next(e); } }
async function crearPlanes(req, res, next) {
  try { res.status(201).json(await service.crearPlanes(req.clinicaId, Number(req.params.id), req.usuario)); } catch (e) { next(e); }
}
async function listar(req, res, next) { try { res.json(await service.listar(req.clinicaId, req.query || {})); } catch (e) { next(e); } }
const propuesta = require('./propuesta');
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const editar = h((req) => service.editar(req.clinicaId, Number(req.params.id), req.body, req.usuario));
const versiones = h((req) => propuesta.versiones(req.clinicaId, Number(req.params.id)));
const aceptarItems = h((req) => propuesta.aceptarDesdeClinica(req.clinicaId, Number(req.params.id), (req.body || {}).items, req.usuario));
const financiacion = h((req) => propuesta.financiacion(req.clinicaId));
const guardarFinanciacion = h((req) => propuesta.guardarFinanciacion(req.clinicaId, req.body || {}, req.usuario));
const enlace = h((req) => require('../cobranza/cobranza.service').enlacePresupuesto(req.clinicaId, Number(req.params.id), req.usuario));
module.exports = { editar, versiones, aceptarItems, financiacion, guardarFinanciacion, enlace, listar, crearPlanes, listarPorPaciente, obtener, crear, cambiarEstado };
