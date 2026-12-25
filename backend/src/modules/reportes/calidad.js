/* Informes → Calidad clínica: si las historias, los consentimientos y los controles están al día, y cómo terminan los tratamientos.
   Cada número dice sobre cuántos se midió y trae los casos, para poder completarlos. No puntúa ni compara a las personas entre sí:
   un odontólogo ve lo suyo; administración ve todo y puede filtrar. */
const express = require('express');
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { hoyIso } = require('../../utils/recurso');

const CASOS = 200;
const PAC = "p.id AS \"pacienteId\", p.nombre || ' ' || p.apellido AS paciente";
// $1 clínica, $2 desde, $3 hasta, $4 odontólogo (o NULL). Cada consulta devuelve una fila por caso medido, con `mal`.
const MEDIDAS = [
  { id: 'historia', titulo: 'Atenciones sin historia clínica', que: 'Pacientes atendidos que ese día no tienen nada escrito en su historia.', ideal: 'Lo esperable es 0.',
    sql: `SELECT ${PAC}, t.fecha::text AS fecha, COALESCE(tr.nombre, t.motivo, 'Atención') AS detalle, NOT EXISTS (SELECT 1 FROM historia_clinica h WHERE h.paciente_id=t.paciente_id AND h.clinica_id=t.clinica_id AND h.fecha=t.fecha) AS mal
      FROM turnos t JOIN pacientes p ON p.id=t.paciente_id LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id WHERE t.clinica_id=$1 AND t.estado='atendido' AND t.fecha BETWEEN $2 AND $3 AND ($4::int IS NULL OR t.odontologo_id=$4)` },
  { id: 'consentimiento', titulo: 'Tratamientos sin consentimiento firmado', que: 'De los tratamientos marcados «Pide consentimiento» en el catálogo, los que se hicieron sin uno firmado en los 12 meses previos.', ideal: 'Lo esperable es 0.', vacio: 'Ningún tratamiento está marcado «Pide consentimiento». Se marca en Catálogo → Tratamientos → editar.',
    sql: `SELECT ${PAC}, t.fecha::text AS fecha, tr.nombre AS detalle, NOT EXISTS (SELECT 1 FROM consentimientos c WHERE c.paciente_id=t.paciente_id AND c.clinica_id=t.clinica_id AND c.firmado_en IS NOT NULL AND c.anulado_en IS NULL AND c.firmado_en::date BETWEEN t.fecha - 365 AND t.fecha) AS mal
      FROM turnos t JOIN tratamientos tr ON tr.id=t.tratamiento_id AND tr.pide_consentimiento JOIN pacientes p ON p.id=t.paciente_id WHERE t.clinica_id=$1 AND t.estado='atendido' AND t.fecha BETWEEN $2 AND $3 AND ($4::int IS NULL OR t.odontologo_id=$4)` },
  { id: 'antecedentes', titulo: 'Pacientes atendidos sin antecedentes de salud', que: 'Pacientes atendidos que no tienen anamnesis, ni alergias, medicación o condiciones cargadas.', ideal: 'Conviene que sea 0: una alergia sin preguntar es un riesgo.',
    sql: `SELECT DISTINCT ON (p.id) ${PAC}, t.fecha::text AS fecha, 'Última atención del período' AS detalle, NOT (EXISTS (SELECT 1 FROM anamnesis a WHERE a.paciente_id=p.id) OR EXISTS (SELECT 1 FROM paciente_alergias a WHERE a.paciente_id=p.id) OR EXISTS (SELECT 1 FROM paciente_medicacion a WHERE a.paciente_id=p.id)
        OR EXISTS (SELECT 1 FROM paciente_condiciones a WHERE a.paciente_id=p.id) OR btrim(concat(p.alergias, p.medicamentos, p.antecedentes_medicos)) <> '') AS mal
      FROM turnos t JOIN pacientes p ON p.id=t.paciente_id WHERE t.clinica_id=$1 AND t.estado='atendido' AND t.fecha BETWEEN $2 AND $3 AND ($4::int IS NULL OR t.odontologo_id=$4) ORDER BY p.id, t.fecha DESC` },
  { id: 'repetidos', titulo: 'Tratamientos que hubo que repetir', que: 'Planes que empezaron en el período por el mismo tratamiento, en la misma pieza, menos de un año después de haberlo terminado.', ideal: 'Sirve para ver qué se repite y por qué: puede haber motivos válidos.',
    sql: `SELECT ${PAC}, n.creado_en::date::text AS fecha, n.nombre || ', pieza ' || n.pieza AS detalle, EXISTS (SELECT 1 FROM planes_tratamiento v WHERE v.clinica_id=n.clinica_id AND v.paciente_id=n.paciente_id AND v.id<>n.id AND v.pieza=n.pieza AND v.tratamiento_id=n.tratamiento_id AND v.estado='finalizado'
          AND v.creado_en < n.creado_en AND v.actualizado_en BETWEEN n.creado_en - interval '1 year' AND n.creado_en) AS mal
      FROM planes_tratamiento n JOIN pacientes p ON p.id=n.paciente_id WHERE n.clinica_id=$1 AND n.estado<>'cancelado' AND n.pieza IS NOT NULL AND n.tratamiento_id IS NOT NULL AND n.creado_en::date BETWEEN $2 AND $3 AND ($4::int IS NULL OR n.odontologo_id=$4)` },
  { id: 'molestias', titulo: 'Molestias después del tratamiento', que: 'De quienes contaron cómo seguían, los que avisaron algo para mirar o urgente.', ideal: 'Compará con el período anterior.', vacio: 'Nadie contó todavía cómo siguió (Seguimiento → Cómo siguen los pacientes).',
    sql: `SELECT ${PAC}, s.inicio::text AS fecha, s.tratamiento AS detalle, bool_or(c.nivel IN ('atencion','urgente')) AS mal FROM postratamientos s JOIN postratamiento_controles c ON c.postratamiento_id=s.id AND c.respondido_en IS NOT NULL JOIN pacientes p ON p.id=s.paciente_id
      WHERE s.clinica_id=$1 AND s.inicio BETWEEN $2 AND $3 AND ($4::int IS NULL OR s.odontologo_id=$4) GROUP BY s.id, p.id` },
  { id: 'controles', titulo: 'Controles vencidos sin hacer', que: 'Controles programados después de un tratamiento cuya fecha ya pasó y siguen pendientes.', ideal: 'Lo esperable es 0.',
    sql: `SELECT ${PAC}, k.fecha_programada::text AS fecha, k.titulo AS detalle, (k.estado='pendiente') AS mal FROM controles_programados k JOIN pacientes p ON p.id=k.paciente_id
      WHERE k.clinica_id=$1 AND k.estado NOT IN ('cancelado','archivado') AND k.fecha_programada BETWEEN $2 AND $3 AND k.fecha_programada < $5::date AND ($4::int IS NULL OR k.odontologo_id=$4)` },
];
async function medir(clinicaId, m, desde, hasta, odo, conCasos) {
  const p = [clinicaId, desde, hasta, odo]; if (m.sql.includes('$5')) p.push(hoyIso());
  const r = (await query(`WITH x AS (${m.sql}) SELECT (SELECT count(*)::int FROM x) AS total, (SELECT count(*)::int FROM x WHERE mal) AS mal${conCasos ? `, (SELECT COALESCE(json_agg(y), '[]') FROM (SELECT "pacienteId", paciente, fecha, detalle FROM x WHERE mal ORDER BY fecha DESC LIMIT ${CASOS}) y) AS casos` : ''}`, p)).rows[0];
  return { ...r, porcentaje: r.total ? Math.round((r.mal / r.total) * 1000) / 10 : null };
}
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function calidad(clinicaId, q, usuario) {
  const dias = [30, 90, 180, 365].includes(Number(q.dias)) ? Number(q.dias) : 90; const hasta = hoyIso(); const desde = sumar(hasta, 1 - dias);
  // Quien no es administración ve solo lo suyo.
  const todo = (usuario.permisos || []).includes('rentabilidad.view'); let odo = null;
  if (!todo) { if (!usuario.odontologoId) throw new ApiError(403, 'Tu usuario no está vinculado a un odontólogo'); odo = usuario.odontologoId; } else if (q.odontologoId) { odo = Number(q.odontologoId); if (!Number.isInteger(odo) || odo <= 0) throw new ApiError(400, 'Odontólogo inválido'); }
  const medidas = await Promise.all(MEDIDAS.map(async (m) => { const [a, b] = await Promise.all([medir(clinicaId, m, desde, hasta, odo, true), medir(clinicaId, m, sumar(desde, -dias), sumar(desde, -1), odo, false)]); return { id: m.id, titulo: m.titulo, que: m.que, ideal: m.ideal, vacio: m.vacio || 'No hubo casos para medir en este período.', ...a, antes: b.porcentaje }; }));
  const e = (await query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE nps>=9)::int AS a, count(*) FILTER (WHERE nps<=6)::int AS b FROM encuestas_satisfaccion WHERE clinica_id=$1 AND fecha BETWEEN $2 AND $3 AND nps IS NOT NULL AND ($4::int IS NULL OR odontologo_id=$4)`, [clinicaId, desde, hasta, odo])).rows[0];
  const est = todo && !odo ? (await query(`SELECT count(*)::int AS ciclos, count(*) FILTER (WHERE indicador_quimico='falla' OR indicador_biologico='falla' OR bowie_dick='falla' OR estado='rechazado')::int AS fallas,
      (SELECT count(*)::int FROM esterilizacion_paquetes q JOIN esterilizacion_ciclos k ON k.id=q.ciclo_id WHERE k.clinica_id=$1 AND q.estado='disponible' AND q.fecha_vencimiento < $3::date) AS vencidos FROM esterilizacion_ciclos WHERE clinica_id=$1 AND fecha::date BETWEEN $2 AND $3`, [clinicaId, desde, hasta])).rows[0] : null;
  return { desde, hasta, dias, soloPropio: !todo, medidas, satisfaccion: e.n ? { encuestas: e.n, nps: Math.round(((e.a - e.b) / e.n) * 100) } : null, esterilizacion: est, casosMaximo: CASOS };
}
const router = express.Router();
router.get('/calidad', requirePermiso('kpis.view'), async (req, res, next) => { try { res.json(await calidad(req.clinicaId, req.query, req.usuario)); } catch (e) { next(e); } });
module.exports = { router, calidad };
