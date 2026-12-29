/* Cuenta corriente del paciente, antigüedad de deuda, comisiones y metas.

   Criterio contable (coherente con el resumen que ya mostraba DOVA):
   - DEBE: presupuestos ACEPTADOS (lo que el paciente se comprometió a pagar)
           + ajustes de tipo "recargo" + atenciones cargadas solas al atender ("atencion").
   - HABER: pagos con estado "pagado" + ajustes que reducen deuda
           (descuento, bonificación, cortesía, incobrable, nota de crédito).
   - Saldo > 0: el paciente debe. Saldo < 0: saldo a favor (anticipo).
   Antigüedad: los pagos se imputan a las deudas más viejas primero (FIFO).
   Un presupuesto financiado con un plan de cuotas no vence todo junto: la entrega vence el día
   que se armó el plan y cada cuota en su vencimiento. Lo que todavía no vence va aparte
   («a vencer») y no cuenta como deuda atrasada. */
const { query } = require('../../config/db');
const formas = require('../../utils/metodos');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');

const AJUSTES_CREDITO = ['descuento', 'bonificacion', 'cortesia', 'incobrable', 'nota_credito'];
const AJUSTES_NOMBRE = { descuento: 'Descuento', bonificacion: 'Bonificación', cortesia: 'Cortesía', incobrable: 'Incobrable', nota_credito: 'Nota de crédito', recargo: 'Recargo' };
const AJUSTES_DEBITO = ['recargo', 'atencion']; // 'atencion' lo genera solo DOVA al atender (cargo-atencion.js)

function diasEntre(desdeIso, hastaIso) {
  return Math.round((Date.parse(`${hastaIso}T12:00:00Z`) - Date.parse(`${String(desdeIso).slice(0, 10)}T12:00:00Z`)) / 86400000);
}

// Planes de cuotas sin presupuesto (ortodoncia): el plan es el cargo. Misma regla que la vista dova_cuenta.
const SQL_PLANES = `SELECT d.ref AS id, d.paciente_id, d.fecha, d.debe AS total, EXISTS (SELECT 1 FROM orto_casos o WHERE o.plan_pago_id=d.ref) AS orto, pp.estado='cancelado' AS cancelado
  FROM dova_cuenta d JOIN planes_pago pp ON pp.id=d.ref WHERE d.clinica_id=$1 AND d.paciente_id = ANY($2::int[]) AND d.tipo='plan' AND d.debe > 0`;

async function movimientos(clinicaId, pacienteId) {
  const [pres, pagos, ajustes, planes] = await Promise.all([
    query("SELECT id, fecha, total, observaciones FROM presupuestos WHERE clinica_id=$1 AND paciente_id=$2 AND estado='aceptado'", [clinicaId, pacienteId]),
    query("SELECT id, fecha, monto, metodo, concepto FROM pagos WHERE clinica_id=$1 AND paciente_id=$2 AND estado='pagado'", [clinicaId, pacienteId]),
    query('SELECT a.*, u.nombre AS usuario_nombre FROM ajustes_cuenta a LEFT JOIN usuarios u ON u.id=a.usuario_id WHERE a.clinica_id=$1 AND a.paciente_id=$2 AND NOT a.anulado', [clinicaId, pacienteId]),
    query(SQL_PLANES, [clinicaId, [Number(pacienteId)]]),
  ]);
  return armarMovimientos(pres.rows, pagos.rows, ajustes.rows, await formas.nombres(clinicaId), planes.rows);
}

// Un solo formateador: crear uno por fila es lo más lento de todo el cálculo.
const FECHA_PY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' });
const fechaDe = (f) => (f instanceof Date ? FECHA_PY.format(f) : String(f).slice(0, 10));
function armarMovimientos(pres, pagos, ajustes, metodos = {}, planes = []) {
  const lista = [
    ...planes.map((p) => ({ fecha: fechaDe(p.fecha), tipo: 'plan', referenciaId: p.id, concepto: `${p.orto ? 'Ortodoncia' : 'Plan de cuotas'} (plan N.º ${p.id})${p.cancelado ? ', anulado: lo que se cobró' : ''}`, debe: Number(p.total), haber: 0 })),
    ...pres.map((p) => ({ fecha: fechaDe(p.fecha), tipo: 'presupuesto', referenciaId: p.id, concepto: `Presupuesto N.º ${p.id}`, debe: Number(p.total), haber: 0 })),
    ...pagos.map((p) => ({ fecha: fechaDe(p.fecha), tipo: 'pago', referenciaId: p.id, concepto: `Pago: ${formas.nombre(metodos, p.metodo).replace(/^[A-ZÁÉÍÓÚ](?=[a-z])/, (l) => l.toLowerCase())}${p.concepto ? ' — ' + p.concepto : ''}`, debe: 0, haber: Number(p.monto) })),
    ...ajustes.map((a) => ({
      fecha: fechaDe(a.fecha), tipo: 'ajuste', subtipo: a.tipo, referenciaId: a.id, turnoId: a.turno_id || undefined, concepto: a.tipo === 'atencion' ? a.motivo : `${AJUSTES_NOMBRE[a.tipo] || a.tipo}: ${a.motivo}`,
      debe: AJUSTES_DEBITO.includes(a.tipo) ? Number(a.monto) : 0, haber: AJUSTES_CREDITO.includes(a.tipo) ? Number(a.monto) : 0, usuario: a.usuario_nombre,
    })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.debe ? -1 : 1));
  let saldo = 0;
  for (const m of lista) { saldo = Math.round((saldo + m.debe - m.haber) * 100) / 100; m.saldo = saldo; }
  return lista;
}

const r2 = (n) => Math.round(n * 100) / 100;

/* Calendario de vencimientos de los presupuestos financiados del paciente:
   { [presupuestoId o 'plan'+id]: [{ fecha, monto, concepto }] }. Lo que el plan no cubre del presupuesto
   vence el día del presupuesto (no se agrega acá). */
async function calendarioPlanes(clinicaId, pacienteId) {
  return (await calendarios(clinicaId, pacienteId))[Number(pacienteId)] || {};
}
// Lo mismo para todos los pacientes de la clínica (o uno): { [pacienteId]: { [presupuestoId]: [...] } }.
async function calendarios(clinicaId, pacienteId = null) {
  const r = await query(`SELECT pp.id, pp.paciente_id, pp.presupuesto_id, pp.entrega, pp.creado_en,
      COALESCE(json_agg(json_build_object('v', c.vencimiento::text, 'm', c.monto, 'n', c.numero) ORDER BY c.numero) FILTER (WHERE c.id IS NOT NULL), '[]') AS cuotas
    FROM planes_pago pp LEFT JOIN cuotas c ON c.plan_pago_id=pp.id
    WHERE pp.clinica_id=$1 AND ($2::int IS NULL OR pp.paciente_id=$2) AND pp.estado NOT IN ('cancelado','cancelada','anulado')
    GROUP BY pp.id`, [clinicaId, pacienteId === null ? null : Number(pacienteId)]);
  const todos = {};
  for (const p of r.rows) {
    const cal = (todos[p.paciente_id] = todos[p.paciente_id] || {});
    const k = p.presupuesto_id || `plan${p.id}`; const l = (cal[k] = cal[k] || []);
    if (Number(p.entrega) > 0) l.push({ fecha: fechaDe(p.creado_en), monto: Number(p.entrega), concepto: `Entrega del plan #${p.id}` });
    for (const c of p.cuotas) l.push({ fecha: c.v, monto: Number(c.m), concepto: `Cuota ${c.n} del plan #${p.id}` });
  }
  return todos;
}

/* Deudas del paciente con su fecha de vencimiento (presupuestos financiados partidos en entrega
   y cuotas), los pagos imputados primero a lo más viejo, y lo pendiente repartido en tramos
   de atraso o en «a vencer». */
function antiguedad(lista, hoy = hoyIso(), calendario = {}) {
  const deudas = [];
  for (const m of lista.filter((x) => x.debe > 0)) {
    const plan = m.tipo === 'presupuesto' ? calendario[m.referenciaId] : m.tipo === 'plan' ? calendario[`plan${m.referenciaId}`] : null;
    if (plan && plan.length) {
      let resto = m.debe;
      for (const c of plan) { const usa = Math.min(c.monto, resto); if (usa > 0) deudas.push({ fecha: c.fecha, pendiente: usa }); resto = r2(resto - usa); }
      if (resto > 0) deudas.push({ fecha: m.fecha, pendiente: resto });
    } else deudas.push({ fecha: m.fecha, pendiente: m.debe });
  }
  deudas.sort((a, b) => a.fecha.localeCompare(b.fecha));
  let credito = lista.reduce((s, m) => s + m.haber, 0);
  for (const d of deudas) { const usa = Math.min(d.pendiente, credito); d.pendiente = r2(d.pendiente - usa); credito = r2(credito - usa); }
  const tramos = { '0_30': 0, '31_60': 0, '61_90': 0, '90_mas': 0 };
  let aVencer = 0; let proximoVencimiento = null;
  for (const d of deudas) {
    if (d.pendiente <= 0) continue;
    if (d.fecha > hoy) { aVencer = r2(aVencer + d.pendiente); if (!proximoVencimiento) proximoVencimiento = d.fecha; continue; }
    const dias = diasEntre(d.fecha, hoy);
    const k = dias <= 30 ? '0_30' : dias <= 60 ? '31_60' : dias <= 90 ? '61_90' : '90_mas';
    tramos[k] = r2(tramos[k] + d.pendiente);
  }
  const vencido = r2(Object.values(tramos).reduce((a, b) => a + b, 0));
  return { tramos, vencido, aVencer, proximoVencimiento, saldoAFavor: r2(credito) };
}

// Antigüedad de un paciente (lo usa también el resumen de la ficha).
async function antiguedadPaciente(clinicaId, pacienteId, lista, calendario) {
  const l = lista || await movimientos(clinicaId, pacienteId);
  return antiguedad(l, hoyIso(), calendario || await calendarioPlanes(clinicaId, pacienteId));
}

async function cuentaCorriente(clinicaId, pacienteId) {
  const pac = await query('SELECT id, nombre, apellido FROM pacientes WHERE clinica_id=$1 AND id=$2', [clinicaId, pacienteId]);
  if (!pac.rowCount) throw new ApiError(404, 'Paciente no encontrado');
  const lista = await movimientos(clinicaId, pacienteId);
  const saldo = lista.length ? lista[lista.length - 1].saldo : 0;
  const cuotas = await query(
    `SELECT c.*, pp.id AS plan_pago_id FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id
      WHERE pp.clinica_id=$1 AND pp.paciente_id=$2 AND c.estado='pendiente' ORDER BY c.vencimiento`, [clinicaId, pacienteId]);
  return {
    paciente: pac.rows[0], movimientos: lista, saldo, ...(await antiguedadPaciente(clinicaId, pacienteId, lista)),
    cuotasPendientes: cuotas.rows, cuotasVencidas: cuotas.rows.filter((c) => String(c.vencimiento) < hoyIso()).length,
  };
}

// Antigüedad de deuda de toda la clínica (lista de cobranza). Primero la base dice quién debe
// (un saldo por paciente) y después se traen de una vez los movimientos solo de esos.
async function reporteAntiguedad(clinicaId, soloEstos = null) {
  const pacs = await query(
    `WITH s AS (SELECT paciente_id FROM dova_cuenta WHERE clinica_id=$1 GROUP BY paciente_id HAVING sum(debe-haber) > 0)
     SELECT p.id, p.nombre, p.apellido, p.telefono, p.whatsapp FROM pacientes p JOIN s ON s.paciente_id=p.id WHERE p.clinica_id=$1 AND ($2::int[] IS NULL OR dova_sede_paciente(p.id) = ANY($2)) AND ($3::int[] IS NULL OR p.id = ANY($3)) ORDER BY p.id`,
    [clinicaId, soloEstos ? null : require('../../utils/sede').filtro(), soloEstos]);
  const ids = pacs.rows.map((p) => p.id);
  const [pres, pagos, ajustes, planes] = ids.length ? await Promise.all([
    query("SELECT id, paciente_id, fecha, total FROM presupuestos WHERE clinica_id=$1 AND estado='aceptado' AND paciente_id = ANY($2::int[])", [clinicaId, ids]),
    query("SELECT id, paciente_id, fecha, monto, metodo FROM pagos WHERE clinica_id=$1 AND estado='pagado' AND paciente_id = ANY($2::int[])", [clinicaId, ids]),
    query('SELECT id, paciente_id, fecha, tipo, monto, motivo FROM ajustes_cuenta WHERE clinica_id=$1 AND NOT anulado AND paciente_id = ANY($2::int[])', [clinicaId, ids]),
    query(SQL_PLANES, [clinicaId, ids]),
  ]) : [{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }];
  const porPaciente = (filas) => { const m = new Map(); for (const f of filas) { const l = m.get(f.paciente_id); if (l) l.push(f); else m.set(f.paciente_id, [f]); } return m; };
  const [mPres, mPagos, mAjustes, mPlanes] = [pres, pagos, ajustes, planes].map((r) => porPaciente(r.rows));
  const filas = [];
  const cals = await calendarios(clinicaId);
  const totales = { saldo: 0, vencido: 0, aVencer: 0, conDeudaVencida: 0, '0_30': 0, '31_60': 0, '61_90': 0, '90_mas': 0 };
  for (const p of pacs.rows) {
    const lista = armarMovimientos(mPres.get(p.id) || [], mPagos.get(p.id) || [], mAjustes.get(p.id) || [], {}, mPlanes.get(p.id) || []);
    const saldo = lista.length ? lista[lista.length - 1].saldo : 0;
    if (saldo <= 0) continue;
    const { tramos, vencido, aVencer, proximoVencimiento } = antiguedad(lista, hoyIso(), cals[p.id] || {});
    const ultimoPago = [...lista].reverse().find((m) => m.tipo === 'pago');
    filas.push({ paciente: p, saldo, vencido, aVencer, proximoVencimiento, tramos, ultimoPago: ultimoPago ? ultimoPago.fecha : null });
    totales.saldo += saldo; totales.vencido += vencido; totales.aVencer += aVencer;
    if (vencido > 0) totales.conDeudaVencida += 1;
    for (const k of Object.keys(tramos)) totales[k] += tramos[k];
  }
  filas.sort((a, b) => b.tramos['90_mas'] - a.tramos['90_mas'] || b.vencido - a.vencido || b.saldo - a.saldo);
  for (const k of Object.keys(totales)) totales[k] = Math.round(totales[k] * 100) / 100;
  return { filas, totales };
}

// ================================ COMISIONES ================================
// Producción = sesiones realizadas en el período × valor por sesión del plan
// (precio neto del plan ÷ sesiones totales). Comisión = producción × % de la
// regla (específica del tratamiento o general del odontólogo), menos el costo
// de laboratorio de sus trabajos del período × % general, si la regla lo indica.
async function calcularComisiones(clinicaId, { odontologoId, desde, hasta }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde || '') || !/^\d{4}-\d{2}-\d{2}$/.test(hasta || '')) throw new ApiError(400, 'Indicá desde y hasta (AAAA-MM-DD)');
  if (hasta < desde) throw new ApiError(400, 'El rango de fechas es inválido');
  const params = [clinicaId, desde, hasta];
  let filtro = '';
  if (odontologoId) { params.push(Number(odontologoId)); filtro = `AND COALESCE(s.odontologo_id, pt.odontologo_id)=$${params.length}`; }
  const ses = await query(
    `SELECT s.id, s.fecha, COALESCE(s.odontologo_id, pt.odontologo_id) AS odontologo_id, s.procedimiento, pt.id AS plan_id, pt.nombre AS plan_nombre, pt.tratamiento_id,
            pt.precio, pt.descuento, GREATEST(pt.sesiones_totales,1) AS sesiones_totales, p.nombre AS paciente_nombre, p.apellido AS paciente_apellido
       FROM sesiones_tratamiento s JOIN planes_tratamiento pt ON pt.id=s.plan_id JOIN pacientes p ON p.id=pt.paciente_id
      WHERE pt.clinica_id=$1 AND s.estado='realizada' AND s.fecha BETWEEN $2 AND $3 AND COALESCE(s.odontologo_id, pt.odontologo_id) IS NOT NULL ${filtro}
      ORDER BY s.fecha`, params);
  // Atenciones cargadas solas al marcar "atendido" (trabajos fuera de un plan): también son producción.
  const at = await query(
    `SELECT a.id, a.fecha, a.odontologo_id, a.tratamiento_id, a.monto, COALESCE(tr.nombre, 'Atención') AS tratamiento, p.nombre AS paciente_nombre, p.apellido AS paciente_apellido
       FROM ajustes_cuenta a JOIN pacientes p ON p.id=a.paciente_id LEFT JOIN tratamientos tr ON tr.id=a.tratamiento_id
      WHERE a.clinica_id=$1 AND a.tipo='atencion' AND NOT a.anulado AND a.fecha BETWEEN $2 AND $3 AND a.odontologo_id IS NOT NULL
        ${odontologoId ? `AND a.odontologo_id=$${params.length}` : ''}
      ORDER BY a.fecha`, params);
  const reglas = await query('SELECT * FROM comision_reglas WHERE clinica_id=$1 AND activa', [clinicaId]);
  const lab = await query(
    `SELECT odontologo_id, COALESCE(sum(costo),0) AS costo FROM laboratorio
      WHERE clinica_id=$1 AND estado NOT IN ('cancelado') AND COALESCE(fecha_recepcion, fecha_envio, creado_en::date) BETWEEN $2 AND $3 AND odontologo_id IS NOT NULL
      GROUP BY odontologo_id`, [clinicaId, desde, hasta]);
  const odont = await query('SELECT id, nombre FROM odontologos WHERE clinica_id=$1', [clinicaId]);
  const nombre = Object.fromEntries(odont.rows.map((o) => [o.id, o.nombre]));
  const labPor = Object.fromEntries(lab.rows.map((l) => [l.odontologo_id, Number(l.costo)]));
  const por = {};
  for (const s of ses.rows) {
    const reglaEsp = reglas.rows.find((r) => r.odontologo_id === s.odontologo_id && r.tratamiento_id && r.tratamiento_id === s.tratamiento_id);
    const reglaGen = reglas.rows.find((r) => r.odontologo_id === s.odontologo_id && !r.tratamiento_id);
    const regla = reglaEsp || reglaGen;
    const valor = Math.round(((Number(s.precio) * (1 - Number(s.descuento || 0) / 100)) / Number(s.sesiones_totales)) * 100) / 100;
    const pct = regla ? Number(regla.porcentaje) : 0;
    const o = por[s.odontologo_id] || (por[s.odontologo_id] = { odontologoId: s.odontologo_id, odontologo: nombre[s.odontologo_id], produccion: 0, comisionBruta: 0, sesiones: 0, detalle: [], reglaGeneral: reglaGen || null, sinRegla: 0 });
    o.produccion += valor; o.sesiones++;
    o.comisionBruta += valor * pct / 100;
    if (!regla) o.sinRegla++;
    o.detalle.push({ sesionId: s.id, fecha: s.fecha, paciente: `${s.paciente_nombre} ${s.paciente_apellido}`, plan: s.plan_nombre, valor, porcentaje: pct, comision: Math.round(valor * pct) / 100 });
  }
  for (const a of at.rows) {
    const regla = reglas.rows.find((r) => r.odontologo_id === a.odontologo_id && r.tratamiento_id && r.tratamiento_id === a.tratamiento_id)
      || reglas.rows.find((r) => r.odontologo_id === a.odontologo_id && !r.tratamiento_id);
    const valor = Number(a.monto); const pct = regla ? Number(regla.porcentaje) : 0;
    const o = por[a.odontologo_id] || (por[a.odontologo_id] = { odontologoId: a.odontologo_id, odontologo: nombre[a.odontologo_id], produccion: 0, comisionBruta: 0, sesiones: 0, detalle: [], reglaGeneral: reglas.rows.find((r) => r.odontologo_id === a.odontologo_id && !r.tratamiento_id) || null, sinRegla: 0 });
    o.produccion += valor; o.sesiones++;
    o.comisionBruta += valor * pct / 100;
    if (!regla) o.sinRegla++;
    o.detalle.push({ atencionId: a.id, fecha: a.fecha, paciente: `${a.paciente_nombre} ${a.paciente_apellido || ''}`.trim(), plan: `${a.tratamiento} (atención)`, tratamientoId: a.tratamiento_id, tratamiento: a.tratamiento, valor, porcentaje: pct, comision: Math.round(valor * pct) / 100 });
  }
  const resultado = Object.values(por).map((o) => {
    const costoLab = labPor[o.odontologoId] || 0;
    const descuenta = o.reglaGeneral ? o.reglaGeneral.descontar_laboratorio : false;
    const descuentoLab = descuenta ? Math.round(costoLab * Number(o.reglaGeneral.porcentaje)) / 100 : 0;
    const { reglaGeneral, ...rest } = o;
    return {
      ...rest, produccion: Math.round(o.produccion * 100) / 100, costoLaboratorio: costoLab, descuentoLaboratorio: descuentoLab,
      comision: Math.round((o.comisionBruta - descuentoLab) * 100) / 100, comisionBruta: Math.round(o.comisionBruta * 100) / 100,
      porcentajeGeneral: reglaGeneral ? Number(reglaGeneral.porcentaje) : null,
    };
  });
  return { desde, hasta, odontologos: resultado };
}

// ================================== METAS ==================================
async function progresoMetas(clinicaId, periodo) {
  if (!/^\d{4}-\d{2}$/.test(periodo || '')) throw new ApiError(400, 'Periodo inválido (AAAA-MM)');
  const desde = `${periodo}-01`;
  const [y, m] = periodo.split('-').map(Number);
  const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const metas = await query('SELECT m.*, o.nombre AS odontologo_nombre FROM metas m LEFT JOIN odontologos o ON o.id=m.odontologo_id WHERE m.clinica_id=$1 AND m.periodo=$2 ORDER BY m.tipo', [clinicaId, periodo]);
  const out = [];
  for (const meta of metas.rows) {
    const od = meta.odontologo_id;
    let actual = 0;
    if (meta.tipo === 'produccion') {
      actual = (await calcularComisiones(clinicaId, { odontologoId: od, desde, hasta })).odontologos.reduce((s, o) => s + o.produccion, 0);
    } else if (meta.tipo === 'cobranza') {
      actual = Number((await query("SELECT COALESCE(sum(monto),0) AS n FROM pagos WHERE clinica_id=$1 AND estado='pagado' AND (fecha AT TIME ZONE 'America/Asuncion')::date BETWEEN $2 AND $3", [clinicaId, desde, hasta])).rows[0].n);
    } else if (meta.tipo === 'pacientes_nuevos') {
      actual = Number((await query('SELECT count(*) AS n FROM pacientes WHERE clinica_id=$1 AND creado_en::date BETWEEN $2 AND $3', [clinicaId, desde, hasta])).rows[0].n);
    } else if (meta.tipo === 'turnos_atendidos') {
      actual = Number((await query(`SELECT count(*) AS n FROM turnos WHERE clinica_id=$1 AND estado='atendido' AND fecha BETWEEN $2 AND $3 ${od ? 'AND odontologo_id=$4' : ''}`, od ? [clinicaId, desde, hasta, od] : [clinicaId, desde, hasta])).rows[0].n);
    } else if (meta.tipo === 'tasa_aceptacion') {
      const r = (await query(`SELECT count(*) FILTER (WHERE estado='aceptado') AS a, count(*) FILTER (WHERE estado IN ('aceptado','rechazado','vencido')) AS t
                                FROM presupuestos WHERE clinica_id=$1 AND fecha BETWEEN $2 AND $3 ${od ? 'AND odontologo_id=$4' : ''}`, od ? [clinicaId, desde, hasta, od] : [clinicaId, desde, hasta])).rows[0];
      actual = Number(r.t) ? Math.round((Number(r.a) / Number(r.t)) * 1000) / 10 : 0;
    }
    actual = Math.round(actual * 100) / 100;
    out.push({ ...meta, actual, avancePct: Number(meta.objetivo) ? Math.round((actual / Number(meta.objetivo)) * 1000) / 10 : null });
  }
  return { periodo, desde, hasta, metas: out };
}

// ============================ PRECIO / COBERTURA ============================
async function precioParaPaciente(clinicaId, pacienteId, tratamientoId) {
  const [pac, trat] = await Promise.all([
    query('SELECT id, lista_precio_id FROM pacientes WHERE clinica_id=$1 AND id=$2', [clinicaId, pacienteId]),
    query('SELECT id, nombre, categoria, precio FROM tratamientos WHERE clinica_id=$1 AND id=$2', [clinicaId, tratamientoId]),
  ]);
  if (!pac.rowCount) throw new ApiError(404, 'Paciente no encontrado');
  if (!trat.rowCount) throw new ApiError(404, 'Tratamiento no encontrado');
  const t = trat.rows[0];
  let precio = Number(t.precio); let origenPrecio = 'lista base';
  const cob = await query(
    `SELECT pc.*, ap.nombre AS plan_nombre, ap.cobertura_general, ap.cobertura, ap.copago_fijo, ap.requiere_autorizacion, ap.tope_anual, a.nombre AS aseguradora_nombre, a.id AS aseguradora_id
       FROM paciente_coberturas pc JOIN aseguradora_planes ap ON ap.id=pc.plan_id JOIN aseguradoras a ON a.id=ap.aseguradora_id
      WHERE pc.clinica_id=$1 AND pc.paciente_id=$2 AND pc.activa AND ap.activo AND a.activa
        AND (pc.vigencia_hasta IS NULL OR pc.vigencia_hasta >= current_date) AND (pc.vigencia_desde IS NULL OR pc.vigencia_desde <= current_date)
      ORDER BY pc.principal DESC LIMIT 1`, [clinicaId, pacienteId]);
  const cobertura = cob.rows[0] || null;
  // Lista de precios: la del paciente, o la del convenio de su cobertura.
  const listaId = pac.rows[0].lista_precio_id
    || (cobertura && (await query('SELECT id FROM listas_precios WHERE clinica_id=$1 AND aseguradora_id=$2 AND activa ORDER BY id LIMIT 1', [clinicaId, cobertura.aseguradora_id])).rows[0]?.id);
  if (listaId) {
    const it = await query('SELECT li.precio, l.nombre FROM lista_precio_items li JOIN listas_precios l ON l.id=li.lista_id WHERE li.lista_id=$1 AND li.tratamiento_id=$2', [listaId, tratamientoId]);
    if (it.rowCount) { precio = Number(it.rows[0].precio); origenPrecio = `lista "${it.rows[0].nombre}"`; }
  }
  let cubre = 0; let porcentaje = 0;
  if (cobertura) {
    const porCategoria = cobertura.cobertura || {};
    porcentaje = Number(t.categoria && porCategoria[t.categoria] !== undefined ? porCategoria[t.categoria] : cobertura.cobertura_general) || 0;
    cubre = Math.round(precio * porcentaje) / 100;
    if (cobertura.copago_fijo) cubre = Math.max(0, Math.min(cubre, precio - Number(cobertura.copago_fijo)));
  }
  return {
    tratamiento: t, precio, origenPrecio,
    cobertura: cobertura ? { aseguradora: cobertura.aseguradora_nombre, plan: cobertura.plan_nombre, afiliado: cobertura.numero_afiliado, porcentaje, requiereAutorizacion: cobertura.requiere_autorizacion } : null,
    montoCubierto: cubre, aCargoPaciente: Math.round((precio - cubre) * 100) / 100,
  };
}

// Llamarla DENTRO de la transacción que guarda: FOR SHARE hace que un cierre simultáneo espere a que esta termine
// (o que esta espere al cierre y lo vea).
async function verificarBloqueoContable(clinicaId, fecha) {
  const r = await query('SELECT fecha_bloqueo_contable FROM clinicas WHERE id=$1 FOR SHARE', [clinicaId]);
  const bloqueo = r.rows[0] && r.rows[0].fecha_bloqueo_contable;
  if (bloqueo && String(fecha).slice(0, 10) <= String(bloqueo).slice(0, 10)) {
    throw new ApiError(409, `El período contable está cerrado hasta el ${String(bloqueo).slice(0, 10)}: no se pueden registrar ni modificar movimientos de esa fecha o anteriores.`);
  }
}

/** Rentabilidad del período: lo producido menos insumos, laboratorio y comisión.
 *  Por tratamiento no incluye laboratorio (el trabajo de laboratorio no está atado a un tratamiento): ese costo se muestra por odontólogo y en el total. */
// Costos que carga la clínica: por sesión, porcentaje de lo realizado, o por mes (repartido según los minutos de sillón de TODA la clínica).
function mesesDe(desde, hasta) {
  let n = 0;
  for (let d = new Date(`${desde}T12:00:00Z`); d.toISOString().slice(0, 10) <= hasta; d.setUTCDate(d.getUTCDate() + 1)) n += 1 / new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return n;
}
async function rentabilidad(clinicaId, { desde, hasta, odontologoId }) {
  // Se calcula siempre toda la clínica: lo mensual se reparte entre todos aunque se mire a un solo odontólogo.
  const entera = await calcularComisiones(clinicaId, { desde, hasta });
  const com = odontologoId ? { ...entera, odontologos: entera.odontologos.filter((o) => o.odontologoId === Number(odontologoId)) } : entera;
  const [costos, dura, delTurno] = await Promise.all([
    query('SELECT nombre, tipo, valor::float AS valor, tratamiento_id FROM costos_clinica WHERE clinica_id=$1 AND activo ORDER BY id', [clinicaId]),
    query('SELECT id, COALESCE(duracion_minutos,30) AS m FROM tratamientos WHERE clinica_id=$1', [clinicaId]),
    // Lo descontado al atender (kit del tratamiento y kit base, con sus correcciones y devoluciones).
    query(`SELECT t.odontologo_id, t.tratamiento_id, sum((CASE WHEN ct.origen='devolucion' THEN -1 ELSE 1 END) * ct.cantidad * COALESCE(i.precio_compra,0))::float AS costo,
                  count(DISTINCT i.id) FILTER (WHERE i.precio_compra IS NULL)::int AS sin_precio
             FROM consumos_turno ct JOIN turnos t ON t.id=ct.turno_id JOIN insumos i ON i.id=ct.insumo_id
            WHERE ct.clinica_id=$1 AND t.estado='atendido' AND t.fecha BETWEEN $2 AND $3 GROUP BY 1,2`, [clinicaId, desde, hasta])]);
  const minDe = Object.fromEntries(dura.rows.map((t) => [t.id, Number(t.m)]));
  const sesIds = entera.odontologos.flatMap((o) => o.detalle.filter((d) => d.sesionId).map((d) => d.sesionId));
  const redondear = (n) => Math.round(n * 100) / 100;
  const info = sesIds.length ? (await query(
    `SELECT s.id, COALESCE(t.id,0) AS tratamiento_id, COALESCE(t.nombre, 'Sin tratamiento del catálogo') AS tratamiento,
            COALESCE((SELECT sum(sm.cantidad * COALESCE(i.precio_compra,0)) FROM sesion_materiales sm JOIN insumos i ON i.id=sm.insumo_id WHERE sm.sesion_id=s.id),0) AS costo_insumos,
            (SELECT count(*) FROM sesion_materiales sm JOIN insumos i ON i.id=sm.insumo_id WHERE sm.sesion_id=s.id AND i.precio_compra IS NULL)::int AS insumos_sin_precio
       FROM sesiones_tratamiento s JOIN planes_tratamiento pt ON pt.id=s.plan_id LEFT JOIN tratamientos t ON t.id=pt.tratamiento_id
      WHERE pt.clinica_id=$1 AND s.id = ANY($2::int[])`, [clinicaId, sesIds])).rows : [];
  const porSes = Object.fromEntries(info.map((x) => [x.id, x]));
  const trat = {}; const odo = [];
  let insumosSinPrecio = 0;
  const idTrat = (d) => (d.atencionId ? d.tratamientoId || 0 : (porSes[d.sesionId] || {}).tratamiento_id || 0);
  const minutos = (o) => o.detalle.reduce((a, d) => a + (minDe[idTrat(d)] || 30), 0);
  const totalMin = entera.odontologos.reduce((a, o) => a + minutos(o), 0);
  const mensual = costos.rows.filter((k) => k.tipo === 'mensual').reduce((a, k) => a + k.valor, 0) * mesesDe(desde, hasta);
  const otrosDe = (t, valor) => costos.rows.reduce((a, k) => a + (k.tratamiento_id && k.tratamiento_id !== t ? 0 : k.tipo === 'por_sesion' ? k.valor : k.tipo === 'porcentaje' ? (valor * k.valor) / 100 : 0), 0) + (totalMin ? (mensual * (minDe[t] || 30)) / totalMin : 0);
  for (const o of com.odontologos) {
    let insumos = 0; let otros = 0;
    for (const d of o.detalle) {
      const x = d.atencionId ? { tratamiento_id: d.tratamientoId || 0, tratamiento: d.tratamiento, costo_insumos: 0, insumos_sin_precio: 0 } : porSes[d.sesionId]; if (!x) continue;
      const ci = Number(x.costo_insumos); insumos += ci; insumosSinPrecio += x.insumos_sin_precio;
      const t = trat[x.tratamiento_id] || (trat[x.tratamiento_id] = { tratamientoId: x.tratamiento_id || null, tratamiento: x.tratamiento, sesiones: 0, produccion: 0, costoInsumos: 0, otrosCostos: 0, comision: 0 });
      const ot = otrosDe(x.tratamiento_id, d.valor); otros += ot; t.otrosCostos += ot;
      t.sesiones += 1; t.produccion += d.valor; t.costoInsumos += ci; t.comision += d.comision;
    }
    for (const k of delTurno.rows.filter((y) => y.odontologo_id === o.odontologoId)) { insumos += k.costo; insumosSinPrecio += k.sin_precio; if (trat[k.tratamiento_id]) trat[k.tratamiento_id].costoInsumos += k.costo; }
    const comision = o.comision; // ya descontado el laboratorio si la regla lo indica
    const margen = o.produccion - insumos - o.costoLaboratorio - otros - comision;
    odo.push({ odontologoId: o.odontologoId, odontologo: o.odontologo, sesiones: o.sesiones, produccion: redondear(o.produccion), costoInsumos: redondear(insumos), costoLaboratorio: redondear(o.costoLaboratorio), otrosCostos: redondear(otros), comision: redondear(comision), margen: redondear(margen), margenPct: o.produccion > 0 ? redondear((margen / o.produccion) * 100) : null });
  }
  const porTratamiento = Object.values(trat).map((t) => {
    const margen = t.produccion - t.costoInsumos - t.otrosCostos - t.comision;
    return { ...t, produccion: redondear(t.produccion), costoInsumos: redondear(t.costoInsumos), otrosCostos: redondear(t.otrosCostos), comision: redondear(t.comision), margen: redondear(margen), margenPct: t.produccion > 0 ? redondear((margen / t.produccion) * 100) : null };
  }).sort((a, b) => b.margen - a.margen);
  const sum = (arr, k) => redondear(arr.reduce((acc, x) => acc + x[k], 0));
  const totales = { sesiones: sum(odo, 'sesiones'), produccion: sum(odo, 'produccion'), costoInsumos: sum(odo, 'costoInsumos'), costoLaboratorio: sum(odo, 'costoLaboratorio'), otrosCostos: sum(odo, 'otrosCostos'), comision: sum(odo, 'comision'), margen: sum(odo, 'margen') };
  totales.margenPct = totales.produccion > 0 ? redondear((totales.margen / totales.produccion) * 100) : null;
  return { desde, hasta, totales, porTratamiento, porOdontologo: odo.sort((a, b) => b.margen - a.margen), otros: costos.rows.map((k) => k.nombre), avisos: { insumosSinPrecio, mensualSinRepartir: mensual > 0 && !totalMin } };
}

module.exports = { rentabilidad, cuentaCorriente, reporteAntiguedad, antiguedadPaciente, calcularComisiones, progresoMetas, precioParaPaciente, verificarBloqueoContable, movimientos, AJUSTES_CREDITO, AJUSTES_DEBITO };
