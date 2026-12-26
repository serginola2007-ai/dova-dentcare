/* Compromisos de pago: «el paciente prometió pagar X el día Y».
   - Estado calculado con los cobros hechos desde que se registró hasta el compromiso siguiente:
       cumplido (cobró el monto a tiempo) · tarde (lo cobró después) · parcial (algo, y ya venció) · incumplido · vigente · cancelado.
     No se guarda: si se anula un cobro, se corrige solo.
   - Mientras está vigente no salen los avisos automáticos de cobro a ese paciente (sería insistirle por algo ya acordado).
   - Un aviso al responsable el día que vence sin cumplirse, y por WhatsApp al paciente el día anterior (con los avisos de cobro). */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { monto: validarMonto } = require('../../utils/montos');
const { hoyIso, verificarReferencia } = require('../../utils/recurso');
const { enlaceWhatsapp, normalizarTelefonoPy, fmtDia } = require('../../utils/mensajes');
const auditoria = require('../../utils/auditoria');

const TZ = () => process.env.DOVA_TZ || 'America/Asuncion';
const gs = (n) => `Gs. ${Math.round(Number(n) || 0).toLocaleString('es-PY')}`;

// $1 = clínica, $2 = hoy, $3 = huso. Cobrado a tiempo y en total dentro del período de cada compromiso.
const BASE = `WITH c AS (
    SELECT k.*, lead(k.creado_en) OVER (PARTITION BY k.paciente_id ORDER BY k.creado_en, k.id) AS siguiente FROM compromisos_pago k WHERE k.clinica_id=$1),
  x AS (SELECT c.*, COALESCE(p.total,0) AS cobrado, COALESCE(p.a_tiempo,0) AS a_tiempo FROM c LEFT JOIN LATERAL (
      SELECT sum(g.monto) AS total, sum(g.monto) FILTER (WHERE (g.fecha AT TIME ZONE $3)::date <= c.fecha) AS a_tiempo
        FROM pagos g WHERE g.paciente_id=c.paciente_id AND g.clinica_id=c.clinica_id AND g.estado='pagado' AND g.fecha >= c.creado_en AND (c.siguiente IS NULL OR g.fecha < c.siguiente)) p ON true),
  e AS (SELECT x.*, CASE WHEN cancelado_en IS NOT NULL THEN 'cancelado' WHEN a_tiempo >= monto THEN 'cumplido' WHEN cobrado >= monto THEN 'tarde'
      WHEN fecha >= $2::date THEN 'vigente' WHEN cobrado > 0 THEN 'parcial' ELSE 'incumplido' END AS estado FROM x)`;
const COLS = `e.id, e.paciente_id AS "pacienteId", e.monto::float AS monto, e.fecha::text AS fecha, e.nota, e.estado, e.cobrado::float AS cobrado, e.creado_en AS "creadoEn", e.cancelado_motivo AS motivo,
  p.nombre || ' ' || p.apellido AS paciente, p.telefono, p.whatsapp, p.acepta_whatsapp, u.nombre AS responsable, e.responsable_id AS "responsableId", cu.nombre AS "creadoPor"`;
const DESDE = 'FROM e JOIN pacientes p ON p.id=e.paciente_id LEFT JOIN usuarios u ON u.id=e.responsable_id LEFT JOIN usuarios cu ON cu.id=e.creado_por';
// Con una sucursal elegida ($4), los de sus pacientes. Lo automático (vigentes, avisarVencidos) no pasa por acá.
const DE_SEDE = '($4::int[] IS NULL OR dova_sede_paciente(e.paciente_id) = ANY($4))';
const params = (cid) => [cid, hoyIso(), TZ()];
const ESTADOS = ['vigente', 'cumplido', 'tarde', 'parcial', 'incumplido', 'cancelado'];

const salida = (f) => {
  const { telefono, whatsapp, acepta_whatsapp: acepta, ...x } = f;
  const tel = acepta === false ? null : normalizarTelefonoPy(whatsapp || telefono);
  const falta = Math.max(0, x.monto - x.cobrado);
  return { ...x, falta, whatsapp: tel && ['vigente', 'parcial', 'incumplido'].includes(x.estado) ? enlaceWhatsapp(whatsapp || telefono, `Hola ${x.paciente.split(' ')[0]}, te recordamos que quedamos en el pago de ${gs(falta)} para el ${fmtDia(x.fecha)}. Cualquier cosa, avisanos.`) : null };
};
async function listar(clinicaId, q = {}) {
  const s = require('../../utils/sede').filtro(); const p = [...params(clinicaId), q.pacienteId ? null : s]; const cond = [DE_SEDE];
  if (q.estado) { if (!ESTADOS.includes(q.estado) && q.estado !== 'abiertos') throw new ApiError(400, 'Estado inválido'); if (q.estado === 'abiertos') cond.push("e.estado IN ('vigente','parcial','incumplido') AND e.siguiente IS NULL"); else { p.push(q.estado); cond.push(`e.estado=$${p.length}`); } }
  if (q.pacienteId) { const n = Number(q.pacienteId); if (!Number.isInteger(n)) throw new ApiError(400, 'Paciente inválido'); p.push(n); cond.push(`e.paciente_id=$${p.length}`); }
  const r = await query(`${BASE} SELECT ${COLS} ${DESDE} WHERE ${cond.join(' AND ')} ORDER BY (e.estado IN ('incumplido','parcial')) DESC, e.fecha ${q.estado === 'abiertos' ? 'ASC' : 'DESC'}, e.id DESC LIMIT 500`, p);
  // Cumplimiento de los que ya vencieron en los últimos 90 días (sin los cancelados).
  const t = (await query(`${BASE} SELECT count(*) FILTER (WHERE estado='vigente')::int AS vigentes, COALESCE(sum(monto-cobrado) FILTER (WHERE estado='vigente'),0)::float AS esperado,
      count(*) FILTER (WHERE estado IN ('parcial','incumplido') AND siguiente IS NULL)::int AS vencidos, count(*) FILTER (WHERE estado='cumplido' AND fecha >= $2::date-90)::int AS cumplidos,
      count(*) FILTER (WHERE estado IN ('cumplido','tarde','parcial','incumplido') AND fecha >= $2::date-90)::int AS cerrados FROM e WHERE ${DE_SEDE}`, [...params(clinicaId), s])).rows[0];
  return { items: r.rows.map(salida), resumen: { ...t, cumplimiento: t.cerrados ? Math.round((t.cumplidos / t.cerrados) * 100) : null } };
}

const fechaValida = (f) => typeof f === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(`${f}T12:00:00Z`)) && new Date(`${f}T12:00:00Z`).toISOString().slice(0, 10) === f;
async function crear(clinicaId, d, usuario) {
  const pacienteId = Number(d.pacienteId); if (!Number.isInteger(pacienteId) || pacienteId <= 0) throw new ApiError(400, 'Elegí el paciente');
  await verificarReferencia(clinicaId, 'pacientes', pacienteId, 'Paciente');
  const monto = validarMonto(d.monto, { campo: 'El monto' });
  if (!fechaValida(d.fecha)) throw new ApiError(400, 'La fecha es inválida');
  const hoy = hoyIso(); if (d.fecha < hoy) throw new ApiError(400, 'La fecha prometida no puede ser anterior a hoy');
  if (Date.parse(d.fecha) - Date.parse(hoy) > 366 * 86400000) throw new ApiError(400, 'La fecha prometida es demasiado lejana');
  let resp = usuario.id;
  if (d.responsableId) { resp = Number(d.responsableId); await verificarReferencia(clinicaId, 'usuarios', resp, 'Responsable'); }
  if (usuario.soporte && !d.responsableId) resp = null;
  return conCandado(`compromiso:${pacienteId}`, async () => {
    const vig = (await listar(clinicaId, { pacienteId })).items.find((x) => x.estado === 'vigente');
    if (vig && d.reemplazar !== true) throw new ApiError(409, `Ya tiene un compromiso vigente: ${gs(vig.monto)} para el ${fmtDia(vig.fecha)}.`, { codigo: 'COMPROMISO_VIGENTE' });
    if (vig) await query("UPDATE compromisos_pago SET cancelado_en=now(), cancelado_motivo='Reemplazado por otro compromiso' WHERE id=$1", [vig.id]);
    const r = await query('INSERT INTO compromisos_pago (clinica_id, paciente_id, monto, fecha, nota, responsable_id, creado_por, creado_en) VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp()) RETURNING id',
      [clinicaId, pacienteId, monto, d.fecha, d.nota ? String(d.nota).trim().slice(0, 300) : null, resp, usuario.id]);
    await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'crear_compromiso_pago', modulo: 'finanzas', entidadId: r.rows[0].id, detalle: { pacienteId, monto, fecha: d.fecha, reemplaza: vig ? vig.id : null } });
    return (await listar(clinicaId, { pacienteId })).items.find((x) => x.id === r.rows[0].id);
  });
}
async function cancelar(clinicaId, id, d, usuario) {
  const motivo = String((d && d.motivo) || '').trim(); if (motivo.length < 3) throw new ApiError(400, 'Escribí el motivo');
  const r = await query('UPDATE compromisos_pago SET cancelado_en=now(), cancelado_motivo=$3 WHERE id=$1 AND clinica_id=$2 AND cancelado_en IS NULL RETURNING paciente_id', [Number(id) || 0, clinicaId, motivo.slice(0, 200)]);
  if (!r.rowCount) throw new ApiError(404, 'Compromiso no encontrado o ya cancelado');
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'cancelar_compromiso_pago', modulo: 'finanzas', entidadId: Number(id), detalle: { motivo } });
  return { ok: true };
}

// Pacientes con un compromiso vigente (para no mandarles avisos automáticos): Map pacienteId → { monto, fecha }.
async function vigentes(clinicaId) {
  const r = await query(`${BASE} SELECT paciente_id, monto::float AS monto, fecha::text AS fecha, id, (monto-cobrado)::float AS falta FROM e WHERE estado='vigente'`, params(clinicaId));
  return new Map(r.rows.map((x) => [x.paciente_id, x]));
}

/* Automático: avisa al responsable (o a quien gestiona cobros) los que vencieron sin cumplirse. Una sola vez cada uno. */
async function avisarVencidos() {
  const cl = await query(`SELECT DISTINCT k.clinica_id FROM compromisos_pago k JOIN clinicas c ON c.id=k.clinica_id AND c.activa WHERE k.cancelado_en IS NULL AND k.avisado_en IS NULL AND k.fecha < $1::date AND k.fecha > $1::date - 15`, [hoyIso()]);
  let avisados = 0;
  for (const { clinica_id: cid } of cl.rows) {
    const r = await query(`${BASE} SELECT ${COLS} ${DESDE} WHERE e.estado IN ('parcial','incumplido') AND e.siguiente IS NULL AND e.avisado_en IS NULL AND e.fecha > $2::date - 15`, params(cid));
    for (const f of r.rows) {
      const tomo = await query('UPDATE compromisos_pago SET avisado_en=now() WHERE id=$1 AND avisado_en IS NULL', [f.id]); if (!tomo.rowCount) continue;
      const titulo = `${f.paciente} no cumplió su compromiso de pago`.slice(0, 150);
      const mensaje = `Quedó en pagar ${gs(f.monto)} el ${fmtDia(f.fecha)}${f.cobrado ? ` y pagó ${gs(f.cobrado)}` : ''}. Finanzas → Compromisos de pago.`;
      const activo = f.responsableId && (await query('SELECT 1 FROM usuarios WHERE id=$1 AND activo AND eliminado_en IS NULL', [f.responsableId])).rowCount;
      if (activo) await require('../notificaciones/notificaciones.service').notificar(cid, f.responsableId, { tipo: 'cobranza', titulo, mensaje, entidad: 'paciente', entidadId: f.pacienteId, ruta: 'finanzas' });
      else await require('./cobranza.service').avisar(cid, { titulo, mensaje, entidad: 'paciente', entidadId: f.pacienteId });
      avisados += 1;
    }
  }
  return { avisados };
}

module.exports = { listar, crear, cancelar, vigentes, avisarVencidos };
