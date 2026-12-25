const { sumarMeses, hoyIso } = require('../../utils/recurso');
const { query } = require('../../config/db');

async function listarPorPaciente(clinicaId, pacienteId) {
  const res = await query(
    `SELECT * FROM planes_pago WHERE clinica_id = $1 AND paciente_id = $2 ORDER BY creado_en DESC`,
    [clinicaId, pacienteId]
  );
  return res.rows;
}

async function listarTodos(clinicaId) {
  const res = await query(
    `SELECT pp.*, p.nombre AS paciente_nombre, p.apellido AS paciente_apellido
     FROM planes_pago pp JOIN pacientes p ON p.id = pp.paciente_id
     WHERE pp.clinica_id = $1 ORDER BY pp.creado_en DESC`,
    [clinicaId]
  );
  return res.rows;
}

async function obtenerPorId(clinicaId, id) {
  const res = await query('SELECT * FROM planes_pago WHERE clinica_id = $1 AND id = $2', [clinicaId, id]);
  if (!res.rows[0]) return null;
  const cuotasRes = await query('SELECT * FROM cuotas WHERE plan_pago_id = $1 ORDER BY numero', [id]);
  return { ...res.rows[0], cuotas: cuotasRes.rows };
}

async function crear(clinicaId, d) {
  const res = await query(
    `INSERT INTO planes_pago (clinica_id, paciente_id, presupuesto_id, total, entrega, cantidad_cuotas, fecha_inicio)
     VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7, CURRENT_DATE)) RETURNING id`,
    [clinicaId, d.pacienteId, d.presupuestoId || null, d.total, d.entrega || 0, d.cantidadCuotas, d.fechaInicio || null]
  );
  const planId = res.rows[0].id;

  // El guaraní no usa centavos: cada cuota es un número entero y la última se lleva
  // la diferencia, así la suma cierra exacto (ej. 1.760.000 en 6 = 5 × 293.333 + 293.335).
  const saldo = Math.round(Number(d.total) - Number(d.entrega || 0));
  const montoPorCuota = Math.floor(saldo / d.cantidadCuotas);

  let acumulado = 0;
  for (let i = 1; i <= d.cantidadCuotas; i++) {
    const esUltima = i === d.cantidadCuotas;
    const monto = esUltima ? saldo - acumulado : montoPorCuota;
    acumulado += monto;
    // Suma de meses en calendario puro (sin husos horarios): 31/01 + 1 mes = 28/02.
    const vencimiento = sumarMeses(d.fechaInicio ? String(d.fechaInicio).slice(0, 10) : hoyIso(), i);
    await query(
      'INSERT INTO cuotas (plan_pago_id, numero, monto, vencimiento) VALUES ($1,$2,$3,$4)',
      [planId, i, monto, vencimiento]
    );
  }
  return obtenerPorId(clinicaId, planId);
}

async function obtenerCuota(clinicaId, id) {
  const res = await query(
    `SELECT c.* FROM cuotas c
     JOIN planes_pago pp ON pp.id = c.plan_pago_id
     WHERE c.id = $2 AND pp.clinica_id = $1`,
    [clinicaId, id]
  );
  return res.rows[0] || null;
}

async function marcarCuotaPagada(cuotaId) {
  const res = await query(
    `UPDATE cuotas SET estado = 'pagada', pagado_en = now() WHERE id = $1 AND estado <> 'pagada' RETURNING *`,
    [cuotaId]
  );
  return res.rows[0] || null;
}

async function actualizarEstadoPlanSiCorresponde(planId) {
  const pendientes = await query("SELECT COUNT(*) FROM cuotas WHERE plan_pago_id = $1 AND estado = 'pendiente'", [planId]);
  if (parseInt(pendientes.rows[0].count, 10) === 0) {
    await query("UPDATE planes_pago SET estado = 'finalizado' WHERE id = $1", [planId]);
  }
}

// Se anuló el cobro de una cuota: vuelve a estar pendiente (o anulada, si su plan ya se anuló).
async function reabrirCuota(cuotaId) {
  const r = await query(`UPDATE cuotas c SET estado = CASE WHEN pp.estado='cancelado' THEN 'anulada' ELSE 'pendiente' END, pagado_en = NULL
      FROM planes_pago pp WHERE pp.id=c.plan_pago_id AND c.id=$1 AND c.estado='pagada'
        AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.cuota_id=c.id AND p.estado='pagado') RETURNING c.plan_pago_id`, [cuotaId]);
  if (r.rowCount) await query("UPDATE planes_pago SET estado='activo' WHERE id=$1 AND estado='finalizado'", [r.rows[0].plan_pago_id]);
  return r.rowCount > 0;
}

module.exports = {
  listarPorPaciente, listarTodos, obtenerPorId, crear, obtenerCuota,
  marcarCuotaPagada, reabrirCuota, actualizarEstadoPlanSiCorresponde,
};
