const service = require('./agenda.service');

async function listar(req, res, next) {
  try {
    const { desde, hasta, odontologoId, estado } = req.query;
    const lista = await service.listar(req.clinicaId, { desde, hasta, odontologoId, estado, pacienteId: req.query.pacienteId });
    // Inicio: cuánto debe cada uno de los que ya se atendieron, para cobrarle antes de que se vaya.
    if (req.query.conSaldo === '1' && req.usuario.permisos.includes('pagos.view')) await service.sumarSaldos(req.clinicaId, lista);
    res.json(lista);
  } catch (err) { next(err); }
}

async function obtener(req, res, next) {
  try { res.json(await service.obtener(req.clinicaId, req.params.id)); }
  catch (err) { next(err); }
}

async function crear(req, res, next) {
  try { res.status(201).json(await service.crear(req.clinicaId, req.body, req.usuario)); }
  catch (err) { next(err); }
}

async function actualizar(req, res, next) {
  try { res.json(await service.actualizar(req.clinicaId, req.params.id, req.body, req.usuario)); }
  catch (err) { next(err); }
}

async function cambiarEstado(req, res, next) {
  try { res.json(await service.cambiarEstado(req.clinicaId, req.params.id, req.body.estado, req.usuario)); }
  catch (err) { next(err); }
}

async function contextoClinico(req, res, next) {
  try { res.json(await service.contextoClinico(req.clinicaId, req.params.id, req.usuario.permisos)); }
  catch (err) { next(err); }
}

async function disponibles(req, res, next) {
  try { res.json(await require('./agenda.disponibles').disponibles(req.clinicaId, req.query)); }
  catch (err) { next(err); }
}

module.exports = { disponibles, listar, obtener, crear, actualizar, cambiarEstado, contextoClinico };
