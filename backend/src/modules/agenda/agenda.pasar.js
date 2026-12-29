/* Pasar los turnos de un odontólogo a otros (se va de la clínica, licencia, vacaciones).
   - Vista previa: turnos pendientes del período y, para cada uno, quién puede atenderlo
     a esa misma hora (atiende en ese horario, sin otro turno ni bloqueo). Propone uno:
     el que ya atendió al paciente, si no el de la misma especialidad, si no el menos cargado.
     Los que no tienen a nadie libre quedan para reprogramar.
   - Aplicar: vuelve a verificar cada turno con candado; nunca deja dos turnos superpuestos.
   - Opcional: pasar también sus pacientes en curso (planes, controles, ortodoncia, lista de espera).
   - Devuelve el aviso de WhatsApp de cada paciente para mandarlo con un clic. */
const express = require('express');
const { query, conCandado } = require('../../config/db');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const { hoyIso } = require('../../utils/recurso');
const { enlaceWhatsapp, fmtDia } = require('../../utils/mensajes');

const PENDIENTES = "('reservado','confirmado')";
const MAX = 1000;
const aMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const diaSemana = (iso) => String(new Date(`${iso}T12:00:00Z`).getUTCDay());
const fecha = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const hora = (v) => String(v).slice(0, 5);

function validarFecha(v, campo) {
  if (v === undefined || v === null || v === '') return null;
  const f = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`))) throw new ApiError(400, `${campo}: fecha inválida`);
  return f;
}

async function odontologo(clinicaId, id, campo = 'Odontólogo') {
  const r = await query('SELECT id, nombre, especialidad, horarios, activo FROM odontologos WHERE clinica_id=$1 AND id=$2', [clinicaId, Number(id) || 0]);
  if (!r.rowCount) throw new ApiError(404, `${campo} no encontrado`);
  return r.rows[0];
}

/** Turnos pendientes del odontólogo desde una fecha (para avisar antes de desactivarlo). */
async function pendientesDe(clinicaId, odontologoId) {
  return (await query(`SELECT count(*)::int n FROM turnos WHERE clinica_id=$1 AND odontologo_id=$2 AND estado IN ${PENDIENTES} AND fecha >= $3::date`, [clinicaId, odontologoId, hoyIso()])).rows[0].n;
}

// Evalúa quién puede tomar cada turno. `asignados` simula los turnos que ya se le pasaron en esta tanda.
async function evaluar(clinicaId, turnos, origenId, { destinoId = null } = {}) {
  if (!turnos.length) return [];
  const cfg = await require('../web/web.service').obtenerConfig(clinicaId);
  const odos = (await query('SELECT id, nombre, especialidad, horarios FROM odontologos WHERE clinica_id=$1 AND activo AND id<>$2 ORDER BY nombre', [clinicaId, origenId])).rows
    .filter((o) => !destinoId || o.id === Number(destinoId));
  const origen = (await query('SELECT especialidad FROM odontologos WHERE id=$1', [origenId])).rows[0] || {};
  const fechas = [...new Set(turnos.map((t) => fecha(t.fecha)))];
  const ids = turnos.map((t) => t.id);
  const [ocup, bloq, previos] = await Promise.all([
    query(`SELECT odontologo_id, fecha, hora_inicio, duracion_minutos FROM turnos WHERE clinica_id=$1 AND fecha = ANY($2::date[])
             AND estado NOT IN ('cancelado','no_asistio','reprogramado') AND NOT (id = ANY($3::int[]))`, [clinicaId, fechas, ids]),
    query(`SELECT odontologo_id, sillon_id, fecha, fecha_hasta, hora_desde, hora_hasta FROM agenda_bloqueos WHERE clinica_id=$1
             AND fecha <= (SELECT max(d) FROM unnest($2::date[]) d) AND COALESCE(fecha_hasta, fecha) >= (SELECT min(d) FROM unnest($2::date[]) d)`, [clinicaId, fechas]),
    query(`SELECT paciente_id, odontologo_id, count(*)::int n FROM turnos WHERE clinica_id=$1 AND estado='atendido' AND paciente_id = ANY($2::int[]) GROUP BY 1,2`,
      [clinicaId, [...new Set(turnos.map((t) => t.paciente_id))]]),
  ]);
  const ocupado = new Map(); // `${odo}|${fecha}` → [[ini, fin]]
  const sumar = (odo, f, ini, fin) => { const k = `${odo}|${f}`; if (!ocupado.has(k)) ocupado.set(k, []); ocupado.get(k).push([ini, fin]); };
  for (const o of ocup.rows) { const ini = aMin(hora(o.hora_inicio)); sumar(o.odontologo_id, fecha(o.fecha), ini, ini + Number(o.duracion_minutos || 30)); }
  const carga = new Map(odos.map((o) => [o.id, 0]));
  const res = [];
  for (const t of turnos) {
    const f = fecha(t.fecha); const ini = aMin(hora(t.hora_inicio)); const fin = ini + Number(t.duracion_minutos || 30);
    const libres = [];
    for (const o of odos) {
      const horario = o.horarios && typeof o.horarios === 'object' ? o.horarios : (cfg.horarios || {});
      const franjas = Array.isArray(horario[diaSemana(f)]) ? horario[diaSemana(f)] : [];
      if (!franjas.some(([a, b]) => ini >= aMin(a) && fin <= aMin(b))) continue;
      const bloqueado = bloq.rows.some((b) => (b.odontologo_id === o.id || (b.odontologo_id === null && b.sillon_id === null))
        && fecha(b.fecha) <= f && fecha(b.fecha_hasta || b.fecha) >= f
        && (!b.hora_desde || (ini < aMin(hora(b.hora_hasta)) && fin > aMin(hora(b.hora_desde)))));
      if (bloqueado) continue;
      if ((ocupado.get(`${o.id}|${f}`) || []).some(([a, b]) => ini < b && fin > a)) continue;
      libres.push(o);
    }
    let propuesto = null;
    if (libres.length) {
      const atendio = (pid) => libres.map((o) => ({ o, n: (previos.rows.find((p) => p.paciente_id === pid && p.odontologo_id === o.id) || {}).n || 0 })).filter((x) => x.n).sort((a, b) => b.n - a.n)[0];
      const conocido = atendio(t.paciente_id);
      const misma = libres.filter((o) => origen.especialidad && o.especialidad === origen.especialidad);
      propuesto = conocido ? conocido.o : (misma.length ? misma : libres).slice().sort((a, b) => carga.get(a.id) - carga.get(b.id) || a.nombre.localeCompare(b.nombre))[0];
      carga.set(propuesto.id, carga.get(propuesto.id) + 1);
      sumar(propuesto.id, f, ini, fin); // ese horario queda tomado para el resto de la tanda
    }
    res.push({ t, libres, propuesto });
  }
  return res;
}

async function turnosDe(clinicaId, origenId, desde, hasta, ids = null) {
  const p = [clinicaId, origenId, desde];
  let extra = '';
  if (hasta) { p.push(hasta); extra += ` AND t.fecha <= $${p.length}::date`; }
  if (ids) { p.push(ids); extra += ` AND t.id = ANY($${p.length}::int[])`; }
  return (await query(`SELECT t.id, t.fecha, t.hora_inicio, t.duracion_minutos, t.paciente_id, t.sillon_id, t.estado,
      p.nombre || ' ' || p.apellido AS paciente, p.telefono, tr.nombre AS tratamiento
    FROM turnos t JOIN pacientes p ON p.id=t.paciente_id LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id
    WHERE t.clinica_id=$1 AND t.odontologo_id=$2 AND t.estado IN ${PENDIENTES} AND t.fecha >= $3::date ${extra}
    ORDER BY t.fecha, t.hora_inicio LIMIT ${MAX}`, p)).rows;
}

async function vista(clinicaId, q) {
  const origen = await odontologo(clinicaId, q.origenId);
  const desde = validarFecha(q.desde, 'Desde') || hoyIso();
  const hasta = validarFecha(q.hasta, 'Hasta');
  if (hasta && hasta < desde) throw new ApiError(400, 'La fecha «hasta» es anterior a «desde»');
  const destinoId = q.destinoId ? (await odontologo(clinicaId, q.destinoId, 'Destino')).id : null;
  if (destinoId === origen.id) throw new ApiError(400, 'Elegí otro odontólogo como destino');
  const turnos = await turnosDe(clinicaId, origen.id, desde, hasta);
  const ev = await evaluar(clinicaId, turnos, origen.id, { destinoId });
  const lista = ev.map(({ t, libres, propuesto }) => ({
    turnoId: t.id, fecha: fecha(t.fecha), hora: hora(t.hora_inicio), duracion: t.duracion_minutos, paciente: t.paciente, tratamiento: t.tratamiento,
    propuesto: propuesto ? { id: propuesto.id, nombre: propuesto.nombre } : null,
    libres: libres.map((o) => ({ id: o.id, nombre: o.nombre })),
  }));
  const enCurso = await pacientesEnCurso(clinicaId, origen.id);
  return { origen: { id: origen.id, nombre: origen.nombre }, desde, hasta, turnos: lista, conLugar: lista.filter((x) => x.propuesto).length, sinLugar: lista.filter((x) => !x.propuesto).length, enCurso };
}

async function pacientesEnCurso(clinicaId, odoId) {
  const n = async (sql) => (await query(sql, [clinicaId, odoId])).rows[0].n;
  return {
    planes: await n("SELECT count(*)::int n FROM planes_tratamiento WHERE clinica_id=$1 AND odontologo_id=$2 AND estado NOT IN ('finalizado','cancelado')"),
    controles: await n("SELECT count(*)::int n FROM paciente_recalls WHERE clinica_id=$1 AND odontologo_id=$2 AND estado='activo'"),
    controlesPostoperatorios: await n("SELECT count(*)::int n FROM controles_programados WHERE clinica_id=$1 AND odontologo_id=$2 AND estado='pendiente'"),
    ortodoncia: await n('SELECT count(*)::int n FROM orto_casos WHERE clinica_id=$1 AND odontologo_id=$2 AND fecha_retiro_real IS NULL'),
    listaEspera: await n("SELECT count(*)::int n FROM lista_espera WHERE clinica_id=$1 AND odontologo_id=$2 AND estado IN ('esperando','contactado')"),
  };
}

async function aplicar(clinicaId, d, usuario) {
  const origen = await odontologo(clinicaId, d.origenId);
  const pedidos = (Array.isArray(d.asignaciones) ? d.asignaciones : []).slice(0, MAX)
    .map((a) => ({ turnoId: Number(a && a.turnoId), odontologoId: Number(a && a.odontologoId) }))
    .filter((a) => Number.isInteger(a.turnoId) && a.turnoId > 0 && Number.isInteger(a.odontologoId) && a.odontologoId > 0);
  if (!pedidos.length && !d.pacientesA) throw new ApiError(400, 'No hay turnos elegidos para pasar');
  const destinos = new Map();
  for (const id of new Set([...pedidos.map((a) => a.odontologoId), ...(d.pacientesA ? [Number(d.pacientesA)] : [])])) {
    const o = await odontologo(clinicaId, id, 'Destino');
    if (!o.activo) throw new ApiError(400, `${o.nombre} está inactivo`);
    if (o.id === origen.id) throw new ApiError(400, 'Elegí otro odontólogo como destino');
    destinos.set(o.id, o);
  }
  const clinica = (await query('SELECT nombre FROM clinicas WHERE id=$1', [clinicaId])).rows[0].nombre;
  const pasados = []; const fallidos = [];
  for (const a of pedidos) {
    const t0 = (await query('SELECT fecha, sillon_id FROM turnos WHERE clinica_id=$1 AND id=$2 AND odontologo_id=$3', [clinicaId, a.turnoId, origen.id])).rows[0];
    if (!t0) { fallidos.push({ turnoId: a.turnoId, motivo: 'El turno ya no es de este odontólogo' }); continue; }
    const f = fecha(t0.fecha);
    try {
      await conCandado([`agenda:odo:${clinicaId}:${a.odontologoId}:${f}`, `agenda:odo:${clinicaId}:${origen.id}:${f}`], async () => {
        const [t] = await turnosDe(clinicaId, origen.id, f, f, [a.turnoId]);
        if (!t) throw new ApiError(409, 'El turno ya no está pendiente');
        const [ev] = await evaluar(clinicaId, [t], origen.id, { destinoId: a.odontologoId });
        if (!ev.libres.length) throw new ApiError(409, `${destinos.get(a.odontologoId).nombre} ya no está libre a esa hora`);
        await query('UPDATE turnos SET odontologo_id=$1 WHERE clinica_id=$2 AND id=$3', [a.odontologoId, clinicaId, t.id]);
        await require('./agenda.repository').registrarHistorial(t.id, usuario.id, { odontologoId: { de: origen.id, a: a.odontologoId }, motivo: 'Turnos pasados de odontólogo' });
        const dest = destinos.get(a.odontologoId);
        const texto = `Hola ${t.paciente.split(' ')[0]}, te saludamos de ${clinica}. Tu turno del ${fmtDia(f)} a las ${hora(t.hora_inicio)} se mantiene, pero te va a atender ${dest.nombre} en lugar de ${origen.nombre}. Si preferís otro día u horario, respondé este mensaje.`;
        pasados.push({ turnoId: t.id, fecha: f, hora: hora(t.hora_inicio), paciente: t.paciente, destino: dest.nombre, whatsapp: t.telefono ? enlaceWhatsapp(t.telefono, texto) : null });
      });
    } catch (e) { fallidos.push({ turnoId: a.turnoId, motivo: e.message }); }
  }
  // Pacientes en curso (planes, controles, ortodoncia, lista de espera) → un solo destino.
  let pacientes = null;
  if (d.pacientesA) {
    const dest = Number(d.pacientesA); const u = async (sql) => (await query(sql, [dest, clinicaId, origen.id])).rowCount;
    // Todo junto: no puede quedar la mitad con cada odontólogo.
    pacientes = await conCandado(`odo:pasar:${clinicaId}:${origen.id}`, async () => ({
      planes: await u("UPDATE planes_tratamiento SET odontologo_id=$1 WHERE clinica_id=$2 AND odontologo_id=$3 AND estado NOT IN ('finalizado','cancelado')"),
      controles: await u("UPDATE paciente_recalls SET odontologo_id=$1 WHERE clinica_id=$2 AND odontologo_id=$3 AND estado='activo'"),
      controlesPostoperatorios: await u("UPDATE controles_programados SET odontologo_id=$1 WHERE clinica_id=$2 AND odontologo_id=$3 AND estado='pendiente'"),
      ortodoncia: await u('UPDATE orto_casos SET odontologo_id=$1 WHERE clinica_id=$2 AND odontologo_id=$3 AND fecha_retiro_real IS NULL'),
      listaEspera: await u("UPDATE lista_espera SET odontologo_id=$1 WHERE clinica_id=$2 AND odontologo_id=$3 AND estado IN ('esperando','contactado')"),
    }));
  }
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'turnos_pasados', modulo: 'agenda', entidadId: origen.id,
    detalle: { origen: origen.nombre, pasados: pasados.length, fallidos: fallidos.length, destinos: [...destinos.values()].map((o) => o.nombre), pacientes } });
  return { pasados, fallidos, pacientes, quedan: await pendientesDe(clinicaId, origen.id) };
}

const h = (fn) => (req, res, next) => Promise.resolve(fn(req)).then((r) => res.json(r)).catch(next);
const router = express.Router();
router.get('/pasar', requirePermiso('agenda.edit'), h((req) => vista(req.clinicaId, req.query)));
router.post('/pasar', requirePermiso('agenda.edit'), h((req) => aplicar(req.clinicaId, req.body || {}, req.usuario)));

module.exports = { router, pendientesDe, vista, aplicar };
