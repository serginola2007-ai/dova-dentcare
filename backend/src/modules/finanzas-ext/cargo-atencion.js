/* Cargo automático al atender.
   Al marcar "atendido" un turno con tratamiento, si ese trabajo no está ya cobrado
   por otro camino, se carga a la cuenta del paciente (movimiento "atencion", al debe)
   al precio que le corresponde: lista de precios del paciente o de su convenio,
   menos lo que cubre el seguro.

   No se carga cuando:
   - la clínica lo apagó (clinicas.cargo_al_atender);
   - el turno no tiene tratamiento o el precio a cargo del paciente es 0;
   - el paciente tiene un plan de tratamiento en curso con ese tratamiento
     (eso se cobra por el plan / su presupuesto);
   - el paciente tiene un presupuesto aceptado con ese tratamiento en el último año;
   - es un turno de ortodoncia y el paciente tiene un caso de ortodoncia abierto
     (se cobra por las cuotas del caso);
   - la fecha del turno está dentro de un período contable cerrado;
   - ese turno ya generó su cargo (índice único: ni dos veces, ni de nuevo si se anuló a mano).
   Si el turno deja de estar atendido, su cargo se anula (anularAtencion). */
const { query, conCandado } = require('../../config/db');
const auditoria = require('../../utils/auditoria');
const cuentas = require('./cuentas.service');

const fechaDe = (f) => (f instanceof Date ? new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(f) : String(f).slice(0, 10));

async function motivoParaNoCargar(clinicaId, t, { ignorarApagado = false } = {}) {
  const c = await query('SELECT cargo_al_atender, fecha_bloqueo_contable FROM clinicas WHERE id=$1', [clinicaId]);
  if (!c.rowCount) return 'apagado';
  if (!c.rows[0].cargo_al_atender && !ignorarApagado) return 'apagado';
  if (!t.tratamiento_id) return 'sin_tratamiento';
  const fecha = fechaDe(t.fecha);
  const bloqueo = c.rows[0].fecha_bloqueo_contable;
  if (bloqueo && fecha <= fechaDe(bloqueo)) return 'periodo_cerrado';
  const ya = await query("SELECT 1 FROM ajustes_cuenta WHERE turno_id=$1 AND tipo='atencion'", [t.id]);
  if (ya.rowCount) return 'ya_cargado';
  const plan = await query(
    "SELECT 1 FROM planes_tratamiento WHERE clinica_id=$1 AND paciente_id=$2 AND tratamiento_id=$3 AND estado <> 'finalizado' AND estado <> 'cancelado' LIMIT 1",
    [clinicaId, t.paciente_id, t.tratamiento_id]);
  if (plan.rowCount) return 'en_plan';
  const pres = await query(
    `SELECT 1 FROM presupuestos p JOIN presupuesto_items i ON i.presupuesto_id=p.id
      WHERE p.clinica_id=$1 AND p.paciente_id=$2 AND p.estado='aceptado' AND i.tratamiento_id=$3 AND p.fecha >= $4::date - 365 LIMIT 1`,
    [clinicaId, t.paciente_id, t.tratamiento_id, fecha]);
  if (pres.rowCount) return 'en_presupuesto';
  const orto = await query(
    `SELECT 1 FROM tratamientos tr WHERE tr.id=$2 AND tr.clinica_id=$1 AND lower(COALESCE(tr.categoria,'')) = 'ortodoncia'
        AND EXISTS (SELECT 1 FROM orto_casos oc WHERE oc.clinica_id=$1 AND oc.paciente_id=$3 AND oc.fecha_retiro_real IS NULL)`,
    [clinicaId, t.tratamiento_id, t.paciente_id]);
  if (orto.rowCount) return 'en_ortodoncia';
  return null;
}

/** Genera el cargo del turno atendido. Devuelve { ajusteId, monto } o { omitido: motivo }. Nunca tira error. */
async function cargarAtencion(clinicaId, turnoId, usuario, opciones) {
  // Con candado por turno: atender y deshacer a la vez no deja un cargo suelto.
  try { return await conCandado(`turno:cargo:${Number(turnoId)}`, () => cargarSinCandado(clinicaId, turnoId, usuario, opciones)); } catch (e) {
    console.error('[cargo-atencion] no se pudo generar el cargo del turno', turnoId, e.message);
    return { omitido: 'error' };
  }
}
async function cargarSinCandado(clinicaId, turnoId, usuario, { ignorarApagado = false } = {}) {
  const r = await query(
    `SELECT t.id, t.paciente_id, t.odontologo_id, t.tratamiento_id, t.fecha, t.estado, tr.nombre AS tratamiento
       FROM turnos t LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id WHERE t.id=$1 AND t.clinica_id=$2`, [turnoId, clinicaId]);
  const t = r.rows[0];
  if (!t || t.estado !== 'atendido') return { omitido: 'no_atendido' };
  const motivo = await motivoParaNoCargar(clinicaId, t, { ignorarApagado });
  if (motivo) return { omitido: motivo };
  const precio = await cuentas.precioParaPaciente(clinicaId, t.paciente_id, t.tratamiento_id);
  const monto = Math.round(Number(precio.aCargoPaciente) || 0);
  if (monto <= 0) return { omitido: 'sin_precio' };
  const fecha = fechaDe(t.fecha);
  const texto = `Atención del ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}: ${t.tratamiento}${precio.montoCubierto > 0 ? ` (cubre ${precio.cobertura.aseguradora})` : ''}`.slice(0, 250);
  const ins = await query(
    `INSERT INTO ajustes_cuenta (clinica_id, paciente_id, tipo, monto, motivo, fecha, usuario_id, turno_id, tratamiento_id, odontologo_id)
     VALUES ($1,$2,'atencion',$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (turno_id) WHERE tipo = 'atencion' DO NOTHING RETURNING id`,
    [clinicaId, t.paciente_id, monto, texto, fecha, usuario && usuario.id ? usuario.id : null, t.id, t.tratamiento_id, t.odontologo_id]);
  if (!ins.rowCount) return { omitido: 'ya_cargado' };
  await auditoria.registrar({
    clinicaId, usuarioId: usuario && usuario.id, usuarioNombre: usuario && usuario.nombre,
    accion: 'cargo_atencion', modulo: 'cuenta_corriente', entidadId: ins.rows[0].id,
    detalle: { turnoId: t.id, pacienteId: t.paciente_id, tratamientoId: t.tratamiento_id, monto, origenPrecio: precio.origenPrecio },
  });
  return { ajusteId: ins.rows[0].id, monto };
}

/** El turno se había marcado «Atendido» por error (o cambió su tratamiento): se anula su cargo. Queda el rastro en la
 *  cuenta y se suelta del turno, así volver a atenderlo genera uno nuevo. Con el período cerrado no se puede. */
async function exigirPeriodoAbierto(clinicaId, turnoId) {
  const r = await query("SELECT fecha FROM ajustes_cuenta WHERE clinica_id=$1 AND turno_id=$2 AND tipo='atencion' AND NOT anulado", [clinicaId, turnoId]);
  if (r.rowCount) await cuentas.verificarBloqueoContable(clinicaId, fechaDe(r.rows[0].fecha));
}
async function anularAtencion(clinicaId, turnoId, usuario, { siempre = false } = {}) {
  return conCandado(`turno:cargo:${Number(turnoId)}`, async () => {
    const r = await query(`UPDATE ajustes_cuenta a SET anulado=true, turno_id=NULL, motivo=left(a.motivo || ' (se deshizo la atención)', 250) FROM turnos t
        WHERE t.id=a.turno_id AND a.clinica_id=$1 AND a.turno_id=$2 AND a.tipo='atencion' AND NOT a.anulado AND ($3 OR t.estado <> 'atendido') RETURNING a.id, a.monto, a.paciente_id`, [clinicaId, Number(turnoId), siempre]);
    if (!r.rowCount) return null;
    const x = r.rows[0];
    await auditoria.registrar({ clinicaId, usuarioId: usuario && usuario.id, usuarioNombre: usuario && usuario.nombre, accion: 'anular_cargo_atencion', modulo: 'cuenta_corriente', entidadId: x.id, detalle: { turnoId: Number(turnoId), pacienteId: x.paciente_id, monto: Number(x.monto) } });
    return { ajusteId: x.id, monto: Number(x.monto) };
  });
}
/** Se corrigió la fecha o el odontólogo de un turno ya atendido: el cargo (y su comisión) van con el dato correcto. */
async function acompanarTurno(clinicaId, turnoId) {
  await query("UPDATE ajustes_cuenta a SET fecha=t.fecha, odontologo_id=t.odontologo_id FROM turnos t WHERE t.id=a.turno_id AND a.clinica_id=$1 AND a.turno_id=$2 AND a.tipo='atencion' AND NOT a.anulado", [clinicaId, Number(turnoId)]);
}

/** Lo que el paciente debe fuera de presupuestos y cuotas: atenciones, recargos (también el saldo anterior) y la entrega de un
 *  plan sin presupuesto (ortodoncia). Se pagan con pagos "a cuenta" (sin cuota ni presupuesto)
 *  y las reducen los descuentos/bonificaciones de la cuenta. Fuente única para portal, Mi pago y avisos de cobro.
 *  Devuelve { pendiente, lista, ultimaId, ultimaFecha, enRevision }. */
async function atencionesPendientes(clinicaId, pacienteId) {
  return (await atencionesPendientesDe(clinicaId, [pacienteId])).get(Number(pacienteId))
    || { pendiente: 0, lista: [], ultimaId: null, ultimaFecha: null, enRevision: false };
}
/** Lo mismo para muchos pacientes en una sola ida a la base: Map(pacienteId → pendiente). Los que no deben no están. */
async function atencionesPendientesDe(clinicaId, pacienteIds) {
  const ids = pacienteIds.map(Number); const salida = new Map();
  if (!ids.length) return salida;
  const [at, cre, rev] = await Promise.all([
    query(`SELECT id, paciente_id, fecha::text AS fecha, motivo, monto, tipo FROM ajustes_cuenta WHERE clinica_id=$1 AND paciente_id = ANY($2::int[]) AND tipo IN ('atencion','recargo') AND NOT anulado
      UNION ALL SELECT NULL, pp.paciente_id, (pp.creado_en AT TIME ZONE 'America/Asuncion')::date::text, CASE WHEN EXISTS (SELECT 1 FROM orto_casos o WHERE o.plan_pago_id=pp.id) THEN 'Entrega de la ortodoncia' ELSE 'Entrega del plan de cuotas' END, pp.entrega, 'entrega'
        FROM planes_pago pp WHERE pp.clinica_id=$1 AND pp.paciente_id = ANY($2::int[]) AND pp.presupuesto_id IS NULL AND pp.estado<>'cancelado' AND pp.entrega > 0
      ORDER BY 3 DESC, 1 DESC NULLS LAST`, [clinicaId, ids]),
    query(`SELECT paciente_id, sum(m) AS a_cuenta FROM (
        SELECT paciente_id, monto AS m FROM pagos WHERE clinica_id=$1 AND paciente_id = ANY($2::int[]) AND estado='pagado' AND cuota_id IS NULL AND presupuesto_id IS NULL
        UNION ALL SELECT paciente_id, monto FROM ajustes_cuenta WHERE clinica_id=$1 AND paciente_id = ANY($2::int[]) AND NOT anulado AND tipo NOT IN ('recargo','atencion')) x GROUP BY paciente_id`, [clinicaId, ids]),
    query("SELECT DISTINCT paciente_id FROM web_pagos WHERE paciente_id = ANY($1::int[]) AND estado='pendiente' AND cuota_id IS NULL AND presupuesto_id IS NULL", [ids]),
  ]);
  const credito = new Map(cre.rows.map((x) => [x.paciente_id, Number(x.a_cuenta)])); const revision = new Set(rev.rows.map((x) => x.paciente_id));
  const por = new Map();
  for (const x of at.rows) { if (!por.has(x.paciente_id)) por.set(x.paciente_id, []); por.get(x.paciente_id).push(x); }
  for (const [pid, filas] of por) {
    const total = filas.reduce((acc, x) => acc + Number(x.monto), 0);
    const pendiente = Math.round(Math.max(0, total - (credito.get(pid) || 0)));
    if (!pendiente) continue;
    // Las que siguen impagas: se cubren primero las más viejas.
    let resto = pendiente; const lista = [];
    for (const x of filas) { if (resto <= 0) break; lista.push({ id: x.id, tipo: x.tipo, fecha: x.fecha, detalle: x.motivo, monto: Math.min(Number(x.monto), resto) }); resto -= Number(x.monto); }
    const ultima = filas.find((x) => x.tipo === 'atencion') || {}; // el aviso de cobro cuelga de la atención más nueva
    salida.set(pid, { pendiente, lista, ultimaId: ultima.id || null, ultimaFecha: ultima.fecha || null, enRevision: revision.has(pid) });
  }
  return salida;
}

/** Turnos atendidos ANTES de que existiera el cargo automático (o con el cargo apagado)
 *  que hoy se cargarían. Sirve para ponerse al día una sola vez, eligiendo cuáles.
 *  El precio es el de hoy (lista del paciente o convenio, menos lo que cubre el seguro). */
const MAX_ANTERIORES = 500;
async function anteriores(clinicaId, { desde, hasta }) {
  const r = await query(
    `SELECT t.id, t.paciente_id, t.odontologo_id, t.tratamiento_id, t.fecha, t.hora_inicio, t.estado, tr.nombre AS tratamiento,
            p.nombre || ' ' || p.apellido AS paciente, o.nombre AS odontologo
       FROM turnos t
       JOIN pacientes p ON p.id=t.paciente_id AND p.clinica_id=t.clinica_id
       LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id
       LEFT JOIN odontologos o ON o.id=t.odontologo_id
      WHERE t.clinica_id=$1 AND t.estado='atendido' AND t.tratamiento_id IS NOT NULL AND t.fecha BETWEEN $2::date AND $3::date
        AND NOT EXISTS (SELECT 1 FROM ajustes_cuenta a WHERE a.turno_id=t.id AND a.tipo='atencion')
      ORDER BY t.fecha, t.hora_inicio LIMIT ${MAX_ANTERIORES + 1}`, [clinicaId, desde, hasta]);
  const lista = []; const omitidos = {};
  for (const t of r.rows.slice(0, MAX_ANTERIORES)) {
    // El interruptor apagado no frena acá: ponerse al día es una decisión explícita del administrador.
    const motivo = await motivoParaNoCargar(clinicaId, t, { ignorarApagado: true });
    if (motivo) { omitidos[motivo] = (omitidos[motivo] || 0) + 1; continue; }
    const precio = await cuentas.precioParaPaciente(clinicaId, t.paciente_id, t.tratamiento_id);
    const monto = Math.round(Number(precio.aCargoPaciente) || 0);
    if (monto <= 0) { omitidos.sin_precio = (omitidos.sin_precio || 0) + 1; continue; }
    lista.push({ turnoId: t.id, fecha: fechaDe(t.fecha), paciente: t.paciente, tratamiento: t.tratamiento, odontologo: t.odontologo, monto });
  }
  return { lista, total: lista.reduce((a, x) => a + x.monto, 0), omitidos, recortado: r.rowCount > MAX_ANTERIORES };
}

/** Carga los turnos elegidos de la lista anterior (cada uno se vuelve a validar). */
async function cargarAnteriores(clinicaId, turnoIds, usuario) {
  const ids = [...new Set((Array.isArray(turnoIds) ? turnoIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_ANTERIORES);
  const propios = (await query("SELECT id FROM turnos WHERE clinica_id=$1 AND id = ANY($2::int[]) AND estado='atendido'", [clinicaId, ids])).rows.map((x) => x.id);
  let cargados = 0; let total = 0; const omitidos = {};
  for (const id of propios) {
    // Mismas reglas que al atender, salvo el interruptor: se pidió a mano.
    const r = await cargarAtencion(clinicaId, id, usuario, { ignorarApagado: true });
    if (r.ajusteId) { cargados += 1; total += r.monto; } else omitidos[r.omitido] = (omitidos[r.omitido] || 0) + 1;
  }
  const ajenos = ids.length - propios.length;
  if (ajenos) omitidos.no_encontrado = ajenos;
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'cargo_atenciones_anteriores', modulo: 'cuenta_corriente', detalle: { pedidos: ids.length, cargados, total, omitidos } });
  return { cargados, total, omitidos };
}

module.exports = { cargarAtencion, anularAtencion, exigirPeriodoAbierto, acompanarTurno, motivoParaNoCargar, atencionesPendientes, atencionesPendientesDe, anteriores, cargarAnteriores, MAX_ANTERIORES };
