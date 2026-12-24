const { ApiError } = require('../../middlewares/error.middleware');
const repo = require('./odontologos.repository');
const auditoria = require('../../utils/auditoria');

async function listar(clinicaId, filtros) {
  return repo.listar(clinicaId, filtros);
}

async function obtener(clinicaId, id) {
  const odontologo = await repo.obtenerPorId(clinicaId, id);
  if (!odontologo) throw new ApiError(404, 'Odontólogo no encontrado');
  return odontologo;
}

// Color de la agenda: formato #RRGGBB (o vacío = color automático).
function validarColor(datos) {
  if (datos.colorAgenda === undefined) return;
  if (datos.colorAgenda === '' || datos.colorAgenda === null) { datos.colorAgenda = null; return; }
  if (!/^#[0-9a-fA-F]{6}$/.test(String(datos.colorAgenda))) throw new ApiError(400, 'Elegí un color de la lista');
}

/* % de comisión general del odontólogo (regla sin tratamiento). Solo con permiso de comisiones.
   Vacío o no enviado = no se toca; 0 o más = se crea o actualiza la regla general. */
async function guardarComisionGeneral(clinicaId, odontologoId, datos, usuario) {
  if (datos.comisionPorcentaje === undefined || datos.comisionPorcentaje === null || datos.comisionPorcentaje === '') return;
  if (!(usuario.permisos || []).includes('comisiones.manage')) throw new ApiError(403, 'No tenés permiso para cargar comisiones');
  const p = Number(datos.comisionPorcentaje);
  if (!Number.isFinite(p) || p < 0 || p > 100) throw new ApiError(400, 'El porcentaje de comisión va de 0 a 100');
  const { query } = require('../../config/db');
  const ex = await query('SELECT id FROM comision_reglas WHERE clinica_id=$1 AND odontologo_id=$2 AND tratamiento_id IS NULL ORDER BY id LIMIT 1', [clinicaId, odontologoId]);
  if (ex.rowCount) await query('UPDATE comision_reglas SET porcentaje=$2, activa=true WHERE id=$1', [ex.rows[0].id, p]);
  else await query('INSERT INTO comision_reglas (clinica_id, odontologo_id, porcentaje, activa) VALUES ($1,$2,$3,true)', [clinicaId, odontologoId, p]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'comision_general', modulo: 'comisiones', entidadId: odontologoId, detalle: { porcentaje: p } });
}

async function crear(clinicaId, datos, usuario) {
  if (typeof datos.nombre !== 'string' || !datos.nombre.trim()) throw new ApiError(400, 'El nombre es obligatorio');
  validarColor(datos);
  if (datos.comisionPorcentaje !== undefined && datos.comisionPorcentaje !== '' && datos.comisionPorcentaje !== null && !(usuario.permisos || []).includes('comisiones.manage')) throw new ApiError(403, 'No tenés permiso para cargar comisiones');
  const odontologo = await repo.crear(clinicaId, datos);
  await guardarComisionGeneral(clinicaId, odontologo.id, datos, usuario);
  await auditoria.registrar({
    clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre,
    accion: 'crear', modulo: 'odontologos', entidadId: odontologo.id, detalle: { nombre: odontologo.nombre },
  });
  return odontologo;
}

async function actualizar(clinicaId, id, datos, usuario) {
  if (datos.nombre !== undefined && (typeof datos.nombre !== 'string' || !datos.nombre.trim())) throw new ApiError(400, 'El nombre es obligatorio');
  validarColor(datos);
  // Desactivar con turnos por delante: primero pasarlos (o confirmarlo con conTurnos: true).
  if (datos.activo === false && datos.conTurnos !== true) {
    const n = await require('../agenda/agenda.pasar').pendientesDe(clinicaId, Number(id) || 0);
    if (n) throw new ApiError(409, `Tiene ${n} turno${n === 1 ? '' : 's'} por delante. Pasalos a otro odontólogo antes de desactivarlo.`, { codigo: 'ODONTOLOGO_CON_TURNOS', turnos: n });
  }
  delete datos.conTurnos;
  const odontologo = await repo.actualizar(clinicaId, id, datos);
  if (!odontologo) throw new ApiError(404, 'Odontólogo no encontrado');
  await guardarComisionGeneral(clinicaId, odontologo.id, datos, usuario);
  await auditoria.registrar({
    clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre,
    accion: 'editar', modulo: 'odontologos', entidadId: id, detalle: datos,
  });
  return odontologo;
}

// Días y horas en que atiende (los usa la reserva online). null = el horario de la clínica.
async function guardarHorarios(clinicaId, id, d, usuario) {
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(404, 'Odontólogo no encontrado');
  const actual = await obtener(clinicaId, id);
  let h = null;
  if (d && d.horarios !== null && d.horarios !== undefined) {
    h = require('../web/web.service').validarHorarios(d.horarios);
    if (!Object.values(h).some((r) => r.length)) throw new ApiError(400, 'Marcá al menos un día en que atiende (o usá el horario de la clínica)');
  } else if (!d || d.horarios !== null) throw new ApiError(400, 'Faltan los horarios');
  const { query } = require('../../config/db');
  await query('UPDATE odontologos SET horarios=$3::jsonb WHERE clinica_id=$1 AND id=$2', [clinicaId, id, h ? JSON.stringify(h) : null]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'horario_odontologo', modulo: 'odontologos', entidadId: id, detalle: { antes: actual.horarios, despues: h } });
  return obtener(clinicaId, id);
}

async function desactivar(clinicaId, id, usuario) {
  return actualizar(clinicaId, id, { activo: false }, usuario);
}

module.exports = {
  guardarHorarios, listar, obtener, crear, actualizar, desactivar };
