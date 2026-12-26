/* Documentos clínicos y de cuenta en PDF, con datos reales de la base: historia clínica completa, una consulta, estado de cuenta y derivación.
   El diseño es el de utils/documento.js. Cada exportación queda en la auditoría. */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const documento = require('../../utils/documento');
const { estado, dia, momento, gs, num, C } = documento;

const baja = (t) => estado(t).toLowerCase();
const nombre = (p) => `${p.nombre} ${p.apellido}`;
const anotar = (clinicaId, u, accion, modulo, entidadId, detalle) => auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo, entidadId, ...(detalle ? { detalle } : {}) });
async function paciente(clinicaId, id) {
  const p = (await query('SELECT * FROM pacientes WHERE clinica_id=$1 AND id=$2', [clinicaId, Number(id)])).rows[0];
  if (!p) throw new ApiError(404, 'Paciente no encontrado');
  return p;
}
const CAMPOS_HC = [['motivo_consulta', 'Motivo'], ['anamnesis', 'Anamnesis'], ['diagnostico', 'Diagnóstico'], ['diagnostico_diferencial', 'Diagnóstico diferencial'],
  ['piezas', 'Piezas'], ['procedimiento', 'Procedimiento'], ['anestesia', 'Anestesia'], ['materiales', 'Materiales'], ['evolucion', 'Evolución'],
  ['complicaciones', 'Complicaciones'], ['observaciones', 'Observaciones'], ['indicaciones', 'Indicaciones'], ['medicacion', 'Medicación'], ['proxima_accion', 'Próximo paso']];
function consultaEnDoc(d, h) {
  d.cabe(60); d.texto(`${dia(h.fecha)} · ${h.odontologo_nombre || 'Profesional no indicado'}${h.enmendada_de_id ? ' · Enmienda' : ''}${h.firmada ? '' : ' · Borrador sin firmar'}`, { fuerte: true });
  if (h.enmendada_de_id) d.campo('Motivo de la enmienda', h.motivo_enmienda);
  for (const [k, t] of CAMPOS_HC) d.campo(t, k === 'piezas' && Array.isArray(h[k]) ? h[k].join(', ') : h[k]);
  if (h.firmada_en) d.texto(`Firmada el ${momento(h.firmada_en)}`, { chico: true, color: C.gris });
  d.doc.moveDown(0.6);
}
// Alergias y medicación: primero lo cargado una por una y después lo escrito a mano en la ficha.
async function alertas(d, clinicaId, p) {
  const [al, me] = await Promise.all([query('SELECT sustancia, reaccion, severidad FROM paciente_alergias WHERE clinica_id=$1 AND paciente_id=$2 AND activa ORDER BY sustancia', [clinicaId, p.id]), query('SELECT medicamento, dosis, frecuencia FROM paciente_medicacion WHERE clinica_id=$1 AND paciente_id=$2 AND activa ORDER BY medicamento', [clinicaId, p.id])]);
  return () => {
    d.campo('Alergias', [...al.rows.map((a) => `${a.sustancia}${a.severidad ? ` (${baja(a.severidad)})` : ''}${a.reaccion ? `: ${a.reaccion}` : ''}`), p.alergias].filter(Boolean).join('; ') || 'Sin alergias registradas');
    d.campo('Medicación actual', [...me.rows.map((m) => [m.medicamento, m.dosis, m.frecuencia].filter(Boolean).join(' ')), p.medicamentos].filter(Boolean).join('; ') || 'Sin medicación registrada');
    d.campo('Antecedentes médicos', p.antecedentes_medicos);
  };
}

async function historiaClinica(clinicaId, pacienteId, res, usuario) {
  const p = await paciente(clinicaId, pacienteId);
  const [hcs, odo, planes] = await Promise.all([
    query(`SELECT h.*, o.nombre AS odontologo_nombre FROM historia_clinica h LEFT JOIN odontologos o ON o.id=h.odontologo_id
            WHERE h.clinica_id=$1 AND h.paciente_id=$2 ORDER BY h.fecha DESC, h.id DESC`, [clinicaId, p.id]).then((r) => r.rows),
    query('SELECT pieza, superficie, estado, observacion FROM odontograma_piezas WHERE clinica_id=$1 AND paciente_id=$2 ORDER BY pieza, superficie', [clinicaId, p.id]).then((r) => r.rows),
    query(`SELECT pt.id, pt.nombre, pt.pieza, pt.estado, pt.fecha_inicio, (SELECT json_agg(json_build_object('nombre', e.nombre, 'estado', e.estado, 'fecha', e.fecha) ORDER BY e.orden, e.id) FROM etapas_tratamiento e WHERE e.plan_id=pt.id) AS etapas
             FROM planes_tratamiento pt WHERE pt.clinica_id=$1 AND pt.paciente_id=$2 ORDER BY pt.id DESC`, [clinicaId, p.id]).then((r) => r.rows),
  ]);
  const d = await documento.crear(res, { clinicaId, archivo: `historia-clinica-${p.apellido}-${p.nombre}`, tipo: 'HISTORIA CLÍNICA', lineas: [`Al ${dia(new Date())}`], corto: nombre(p), leyenda: 'Documento confidencial: contiene datos de salud.' });
  const ponerAlertas = await alertas(d, clinicaId, p); d.paciente(p, [{ F: 'Sexo: femenino', M: 'Sexo: masculino' }[p.sexo], p.grupo_sanguineo && `Grupo sanguíneo: ${p.grupo_sanguineo}`]);
  d.seccion('Antecedentes y alertas'); ponerAlertas(); d.campo('Antecedentes odontológicos', p.antecedentes_odontologicos);
  if (odo.length) { d.seccion('Odontograma (estado actual)'); d.tabla([{ t: 'Pieza', w: 10 }, { t: 'Cara', w: 22 }, { t: 'Estado', w: 26 }, { t: 'Observación', w: 42 }], odo.map((o) => ({ v: [o.pieza, ['completa', 'general'].includes(o.superficie) || !o.superficie ? 'Toda la pieza' : estado(o.superficie), estado(o.estado), o.observacion || '-'] }))); }
  if (planes.length) { d.seccion('Tratamientos'); d.tabla([{ t: 'Tratamiento', w: 50 }, { t: 'Pieza', w: 14 }, { t: 'Estado', w: 18 }, { t: 'Desde', w: 16 }], planes.map((x) => ({ v: [x.nombre, x.pieza || '-', estado(x.estado), x.fecha_inicio ? dia(x.fecha_inicio) : '-'], nota: x.etapas ? x.etapas.map((e) => `${e.nombre}: ${baja(e.estado)}${e.fecha && e.estado === 'completado' ? ` (${dia(e.fecha)})` : ''}`).join(' · ') : null }))); }
  d.seccion(`Consultas (${hcs.length})`); if (!hcs.length) d.texto('Sin consultas registradas.', { color: C.gris }); for (const h of hcs) consultaEnDoc(d, h);
  d.fin(); await anotar(clinicaId, usuario, 'exportar_historia_clinica', 'historia_clinica', p.id, { consultas: hcs.length });
}

async function consulta(clinicaId, hcId, res, usuario) {
  const h = (await query(`SELECT h.*, o.nombre AS odontologo_nombre, o.matricula FROM historia_clinica h LEFT JOIN odontologos o ON o.id=h.odontologo_id
                          WHERE h.clinica_id=$1 AND h.id=$2`, [clinicaId, Number(hcId)])).rows[0];
  if (!h) throw new ApiError(404, 'Consulta no encontrada');
  const p = await paciente(clinicaId, h.paciente_id);
  const d = await documento.crear(res, { clinicaId, archivo: `consulta-${h.id}`, tipo: 'CONSULTA ODONTOLÓGICA', numero: h.id, lineas: [`Fecha: ${dia(h.fecha)}`], corto: nombre(p), sello: h.firmada ? null : 'BORRADOR', leyenda: 'Documento confidencial: contiene datos de salud.' });
  d.paciente(p); consultaEnDoc(d, h); if (h.firmada) d.firmas([{ nombre: h.odontologo_nombre || 'Profesional', sub: [h.matricula && `Matrícula ${h.matricula}`] }], { abajo: true });
  d.fin(); await anotar(clinicaId, usuario, 'exportar_consulta', 'historia_clinica', h.id, { pacienteId: p.id });
}

// Mismos movimientos y mismo saldo que la ficha (Cuenta): cargos, pagos y ajustes en orden, y lo que falta pagar con su vencimiento.
async function estadoCuenta(clinicaId, pacienteId, res, usuario) {
  const p = await paciente(clinicaId, pacienteId); const c = await require('../finanzas-ext/cuentas.service').cuentaCorriente(clinicaId, p.id); const hoy = require('../../utils/recurso').hoyIso();
  const cuotas = (await query("SELECT c.numero, c.monto, c.vencimiento::text AS v, pp.cantidad_cuotas AS de, pp.presupuesto_id AS pres FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE pp.clinica_id=$1 AND pp.paciente_id=$2 AND pp.estado<>'cancelado' AND c.estado='pendiente' ORDER BY c.vencimiento, c.id", [clinicaId, p.id])).rows;
  const d = await documento.crear(res, { clinicaId, archivo: `estado-de-cuenta-${p.apellido}-${p.nombre}`, tipo: 'ESTADO DE CUENTA', lineas: [`Al ${dia(hoy)}`], corto: nombre(p), leyenda: 'Documento interno. No reemplaza a la factura.' });
  d.paciente(p); const s = Number(c.saldo);
  d.recuadro([...(s < 0 ? [['Saldo a favor del paciente', gs(-s), C.bien, true]] : [['Saldo pendiente', gs(s), C.tinta, true]]), ...(c.vencido > 0 ? [['Ya vencido', gs(c.vencido), C.alerta]] : []), ...(c.aVencer > 0 ? [[`Por vencer${c.proximoVencimiento ? ` (el próximo, ${dia(c.proximoVencimiento)})` : ''}`, gs(c.aVencer)]] : [])]);
  d.seccion('Movimientos'); d.tabla([{ t: 'Fecha', w: 13 }, { t: 'Concepto', w: 45 }, { t: 'Cargo (Gs.)', w: 15, a: 'right' }, { t: 'Pago (Gs.)', w: 15, a: 'right' }, { t: 'Saldo (Gs.)', w: 15, a: 'right' }], c.movimientos.map((m) => ({ v: [dia(m.fecha), m.concepto, m.debe ? num(m.debe) : '', m.haber ? num(m.haber) : '', num(m.saldo)] })), { vacio: 'Sin movimientos.' });
  if (cuotas.length) { d.seccion('Cuotas pendientes'); d.tabla([{ t: 'Cuota', w: 24 }, { t: 'Presupuesto', w: 24 }, { t: 'Vence', w: 20 }, { t: 'Monto (Gs.)', w: 20, a: 'right' }], cuotas.map((k) => ({ v: [`${k.numero} de ${k.de}`, k.pres ? `N.º ${k.pres}` : '-', `${dia(k.v)}${k.v < hoy ? ' (vencida)' : ''}`, num(k.monto)], color: k.v < hoy ? C.alerta : null }))); }
  d.fin(); await anotar(clinicaId, usuario, 'exportar_estado_cuenta', 'pagos', p.id);
}

// Informe de derivación (interconsulta): datos del paciente, alertas, motivo y las últimas consultas, para que el profesional de destino tenga el contexto.
async function derivacion(clinicaId, id, res, usuario) {
  const x = (await query(`SELECT d.*, oo.nombre AS origen_nombre, oo.matricula AS origen_matricula, od.nombre AS destino_nombre, od.especialidad AS destino_especialidad
                          FROM derivaciones d LEFT JOIN odontologos oo ON oo.id=d.odontologo_origen_id LEFT JOIN odontologos od ON od.id=d.odontologo_destino_id
                          WHERE d.clinica_id=$1 AND d.id=$2`, [clinicaId, Number(id)])).rows[0];
  if (!x) throw new ApiError(404, 'Derivación no encontrada');
  const p = await paciente(clinicaId, x.paciente_id);
  const hcs = (await query(`SELECT h.*, o.nombre AS odontologo_nombre FROM historia_clinica h LEFT JOIN odontologos o ON o.id=h.odontologo_id
           WHERE h.clinica_id=$1 AND h.paciente_id=$2 AND h.firmada ORDER BY h.fecha DESC, h.id DESC LIMIT 3`, [clinicaId, p.id])).rows;
  const d = await documento.crear(res, { clinicaId, archivo: `derivacion-${x.id}`, tipo: 'INFORME DE DERIVACIÓN', numero: x.id, lineas: [`Fecha: ${dia(x.creado_en)}`], corto: nombre(p), leyenda: 'Documento confidencial: contiene datos de salud.' });
  const ponerAlertas = await alertas(d, clinicaId, p); d.paciente(p); d.campo('Deriva', x.origen_nombre); d.campo('Para', [x.destino_nombre, x.destino_especialidad].filter(Boolean).join(', ')); d.campo('Especialidad solicitada', x.especialidad);
  d.seccion('Motivo de la derivación'); d.texto(x.motivo || '-'); d.campo('Observaciones', x.observaciones); d.seccion('Alertas'); ponerAlertas();
  if (hcs.length) { d.seccion('Últimas consultas'); for (const h of hcs) consultaEnDoc(d, h); } if (x.archivo_nombre) d.texto(`Adjunto en DOVA: ${x.archivo_nombre}`, { chico: true, color: C.gris });
  d.firmas([{ nombre: x.origen_nombre || 'Profesional', sub: [x.origen_matricula && `Matrícula ${x.origen_matricula}`] }], { abajo: true });
  d.fin(); await anotar(clinicaId, usuario, 'exportar_derivacion', 'derivaciones', x.id, { pacienteId: p.id });
}

module.exports = { historiaClinica, consulta, estadoCuenta, derivacion };
