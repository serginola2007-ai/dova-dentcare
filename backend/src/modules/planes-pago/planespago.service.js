const { ApiError } = require('../../middlewares/error.middleware');
const { monto: validarMonto, entero } = require('../../utils/montos');
const repo = require('./planespago.repository');
const pacientesRepo = require('../pacientes/pacientes.repository');
const auditoria = require('../../utils/auditoria');
const { query, conCandado } = require('../../config/db');
const { str } = require('../../utils/texto');

async function listarPorPaciente(clinicaId, pacienteId) { return repo.listarPorPaciente(clinicaId, pacienteId); }
async function listarTodos(clinicaId) { return repo.listarTodos(clinicaId); }

async function obtener(clinicaId, id) {
  const plan = await repo.obtenerPorId(clinicaId, id);
  if (!plan) throw new ApiError(404, 'Plan de pago no encontrado');
  return plan;
}

async function crear(clinicaId, datos, usuario) {
  if (!datos.pacienteId || !datos.total || !datos.cantidadCuotas) {
    throw new ApiError(400, 'Paciente, total y cantidad de cuotas son obligatorios');
  }
  datos.total = validarMonto(datos.total, { campo: 'El total' });
  datos.entrega = validarMonto(datos.entrega === undefined || datos.entrega === '' || datos.entrega === null ? 0 : datos.entrega, { campo: 'La entrega', cero: true });
  if (datos.entrega > datos.total) throw new ApiError(400, 'La entrega no puede superar el total');
  datos.cantidadCuotas = entero(datos.cantidadCuotas, { campo: 'La cantidad de cuotas', min: 1, max: 60 });
  const paciente = await pacientesRepo.obtenerPorId(clinicaId, datos.pacienteId);
  if (!paciente) throw new ApiError(404, 'Paciente no encontrado en esta clínica');
  if (datos.fechaInicio && (!/^\d{4}-\d{2}-\d{2}/.test(str(datos.fechaInicio)) || Number.isNaN(Date.parse(`${str(datos.fechaInicio).slice(0, 10)}T12:00:00Z`)))) throw new ApiError(400, 'La fecha de inicio no es válida');
  // Un presupuesto tiene un solo plan vigente: dos planes serían las cuotas repetidas.
  const presupuestoId = datos.presupuestoId ? Number(datos.presupuestoId) : null;
  datos.presupuestoId = presupuestoId;
  return conCandado(presupuestoId ? `presupuesto:cuenta:${presupuestoId}` : null, async () => {
    if (presupuestoId) {
      const pr = (await query('SELECT total, estado FROM presupuestos WHERE clinica_id=$1 AND id=$2 AND paciente_id=$3', [clinicaId, presupuestoId, Number(datos.pacienteId)])).rows[0];
      if (!pr) throw new ApiError(400, 'El presupuesto indicado no es de este paciente');
      if (['cancelado', 'rechazado'].includes(pr.estado)) throw new ApiError(409, `El presupuesto está ${pr.estado}: no se puede financiar`);
      if (datos.total > Number(pr.total) + 0.5) throw new ApiError(400, 'El plan no puede superar el total del presupuesto');
      if ((await query("SELECT 1 FROM planes_pago WHERE clinica_id=$1 AND presupuesto_id=$2 AND estado <> 'cancelado'", [clinicaId, presupuestoId])).rowCount) {
        throw new ApiError(409, 'Este presupuesto ya tiene un plan de cuotas. Para cambiarlo, anulá el plan y armalo de nuevo.');
      }
    }
    const plan = await repo.crear(clinicaId, datos);
    await auditoria.registrar({
      clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre,
      accion: 'crear', modulo: 'planes_pago', entidadId: plan.id, detalle: { total: datos.total, cuotas: datos.cantidadCuotas },
    });
    return plan;
  });
}

/* Anular un plan de pago (cargado con otra cantidad de cuotas, o el paciente cambia el acuerdo).
   Lo ya cobrado queda igual, a cuenta del presupuesto; las cuotas sin pagar se anulan y dejan de reclamarse.
   Después se puede armar otro plan por lo que falta. */
async function cancelar(clinicaId, id, { motivo } = {}, usuario) {
  const m = str(motivo).trim().slice(0, 500);
  if (m.length < 5) throw new ApiError(400, 'Escribí el motivo (queda registrado)');
  if (!/^\d{1,9}$/.test(String(id))) throw new ApiError(404, 'Plan de pago no encontrado');
  const cuotas = (await query('SELECT c.id FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE pp.id=$1 AND pp.clinica_id=$2', [Number(id), clinicaId])).rows;
  // Mismos candados que un cobro: no se anula mientras alguien está cobrando una de sus cuotas.
  return conCandado([`planpago:${Number(id)}`, ...cuotas.map((c) => `cuota:${c.id}`)], async () => {
    const plan = await obtener(clinicaId, Number(id));
    if (plan.estado === 'cancelado') throw new ApiError(409, 'Este plan ya estaba anulado');
    if (plan.estado === 'finalizado') throw new ApiError(409, 'Este plan ya está pagado por completo');
    const ids = plan.cuotas.map((c) => c.id); const pagadas = plan.cuotas.filter((c) => c.estado === 'pagada');
    if ((await query("SELECT 1 FROM web_pagos WHERE cuota_id = ANY($1::int[]) AND estado='pendiente'", [ids])).rowCount) {
      throw new ApiError(409, 'El paciente mandó un comprobante de una de estas cuotas y está en revisión. Revisalo primero en Página web → Pagos para revisar.');
    }
    if ((await query("SELECT 1 FROM cobros_online WHERE cuota_id = ANY($1::int[]) AND estado='creado' AND vence_en > now() AND (url_pago IS NOT NULL OR creado_en > now() - interval '1 minute')", [ids])).rowCount) {
      throw new ApiError(409, 'El paciente está pagando una de estas cuotas por internet. Esperá a que termine o a que venza ese pago.');
    }
    const orto = (await query('SELECT id FROM orto_casos WHERE plan_pago_id=$1', [plan.id])).rows[0];
    if (orto && pagadas.length) throw new ApiError(409, 'Es el plan de una ortodoncia con cuotas ya pagadas: anulá primero esos cobros o seguí con este plan.');
    await query("UPDATE cuotas SET estado='anulada' WHERE plan_pago_id=$1 AND estado <> 'pagada'", [plan.id]);
    await query("UPDATE planes_pago SET estado='cancelado', cancelado_en=now(), cancelado_por=$2, cancelado_motivo=$3 WHERE id=$1", [plan.id, usuario.id, m]);
    if (orto) await query('UPDATE orto_casos SET plan_pago_id=NULL, actualizado_en=now() WHERE id=$1', [orto.id]); // se pueden generar de nuevo
    await auditoria.registrar({
      clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'anular', modulo: 'planes_pago', entidadId: plan.id,
      detalle: { motivo: m, pacienteId: plan.paciente_id, total: Number(plan.total), cuotasAnuladas: plan.cuotas.length - pagadas.length, cuotasPagadas: pagadas.length },
    });
    return obtener(clinicaId, plan.id);
  });
}

module.exports = { listarPorPaciente, listarTodos, obtener, crear, cancelar };
