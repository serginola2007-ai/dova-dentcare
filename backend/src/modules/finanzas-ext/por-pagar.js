/* Lo que un paciente tiene para pagar, renglón por renglón: lo usan el portal y Mi pago. La suma tiene que dar su saldo de la ficha.
   - cuotas pendientes de planes vigentes;
   - lo que falta de cada presupuesto aceptado; si está en cuotas, solo lo que el plan no cubre (la entrega);
   - lo que va «a cuenta»: atenciones, recargos, saldo anterior y la entrega de una ortodoncia (cargo-atencion.js).
   Si pagó de más en algún lado, la diferencia sale como «a favor» en vez de cobrarle dos veces. */
const { query } = require('../../config/db');
const r0 = (n) => Math.round(Number(n) || 0);
async function porPagar(clinicaId, pacienteId) {
  const [cuotas, press, aCuenta, saldo] = await Promise.all([
    query(`SELECT c.id, c.numero, c.monto::float AS monto, c.vencimiento::text AS vencimiento, c.estado, pp.id AS plan_id, pp.presupuesto_id, pp.cantidad_cuotas,
             EXISTS (SELECT 1 FROM web_pagos w WHERE w.cuota_id=c.id AND w.estado='pendiente') AS en_revision
             FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE pp.clinica_id=$1 AND pp.paciente_id=$2 AND pp.estado<>'cancelado' AND c.estado='pendiente' ORDER BY c.vencimiento, c.id`, [clinicaId, pacienteId]).then((r) => r.rows),
    query(`SELECT pr.id, pr.fecha::text AS fecha, pr.total::float AS total, COALESCE((SELECT sum(p.monto) FROM pagos p WHERE p.presupuesto_id=pr.id AND p.estado='pagado'),0)::float AS pagado,
             EXISTS (SELECT 1 FROM planes_pago pp WHERE pp.presupuesto_id=pr.id AND pp.estado<>'cancelado') AS en_cuotas,
             EXISTS (SELECT 1 FROM web_pagos w WHERE w.presupuesto_id=pr.id AND w.cuota_id IS NULL AND w.estado='pendiente') AS en_revision
             FROM presupuestos pr WHERE pr.clinica_id=$1 AND pr.paciente_id=$2 AND pr.estado='aceptado' ORDER BY pr.fecha, pr.id`, [clinicaId, pacienteId]).then((r) => r.rows),
    require('./cargo-atencion').atencionesPendientes(clinicaId, pacienteId),
    query('SELECT COALESCE(sum(debe-haber),0)::float AS s FROM dova_cuenta WHERE clinica_id=$1 AND paciente_id=$2', [clinicaId, pacienteId]).then((r) => r.rows[0].s)]);
  const presupuestos = press.map((p) => ({ ...p, pendiente: r0(Math.max(0, p.total - p.pagado - cuotas.filter((c) => c.presupuesto_id === p.id).reduce((a, c) => a + c.monto, 0))) })).filter((p) => p.pendiente > 0);
  const listado = r0(cuotas.reduce((a, c) => a + c.monto, 0) + presupuestos.reduce((a, p) => a + p.pendiente, 0) + aCuenta.pendiente); const debe = r0(Math.max(0, saldo));
  return { cuotas, presupuestos, aCuenta, listado, debe, aFavor: Math.max(0, listado - r0(saldo)) };
}
module.exports = { porPagar };
