/* A quién ofrecerle un turno que se liberó, en qué orden y por qué.
   Cada clínica elige cuánto pesa cada criterio. Por defecto manda la prioridad y, a igual prioridad, quien espera hace más. */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');
const { preferencia } = require('../../utils/preferencia');
const auditoria = require('../../utils/auditoria');

const POR_DEFECTO = { cuantos: 5, soloSiEntra: true, respetarPreferencia: true, pesos: { prioridad: 100, espera: 15, preferencia: 8, duracion: 4, asistencia: 3 } };
const NOMBRES = { prioridad: 'Prioridad que le puso la clínica', espera: 'Hace cuánto espera', preferencia: 'Pidió justo ese día u horario', duracion: 'Aprovecha bien el tiempo libre', asistencia: 'No faltó en el último año' };
const PRIORIDADES = ['urgente', 'alta', 'media', 'baja'];
const NIVEL = { urgente: 1, alta: 0.66, media: 0.33, normal: 0.33, baja: 0 };

async function criterios(clinicaId) {
  const c = ((await query('SELECT lista_espera_criterios AS c FROM clinicas WHERE id=$1', [clinicaId])).rows[0] || {}).c || {};
  return { ...POR_DEFECTO, ...c, pesos: { ...POR_DEFECTO.pesos, ...(c.pesos || {}) } };
}
async function guardarCriterios(clinicaId, d, u) {
  const n = (v, min, max, que) => { const x = Number(v); if (v === null || v === '' || !Number.isInteger(x) || x < min || x > max) throw new ApiError(400, `${que}: tiene que ser un número de ${min} a ${max}`); return x; };
  for (const k of ['soloSiEntra', 'respetarPreferencia']) if (typeof d[k] !== 'boolean') throw new ApiError(400, 'Datos inválidos');
  const c = { cuantos: n(d.cuantos, 1, 20, 'A cuántos ofrecer'), soloSiEntra: d.soloSiEntra, respetarPreferencia: d.respetarPreferencia, pesos: {} };
  for (const k of Object.keys(POR_DEFECTO.pesos)) c.pesos[k] = n((d.pesos || {})[k], 0, 100, NOMBRES[k]);
  await query('UPDATE clinicas SET lista_espera_criterios=$2 WHERE id=$1', [clinicaId, JSON.stringify(c)]);
  await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'config_lista_espera', modulo: 'agenda', detalle: c });
  return { ...c, nombres: NOMBRES };
}

const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
// Todos los que esperan en la clínica. Se lee una vez aunque haya muchos turnos liberados.
async function esperando(clinicaId) {
  return (await query(`SELECT le.id AS lista_espera_id, le.odontologo_id, le.prioridad, le.creado_en, (now()::date - le.creado_en::date) AS dias, concat_ws(' ', le.preferencia_dia, le.preferencia_horario) AS preferencia,
        le.tratamiento_id, tr.nombre AS tratamiento, tr.duracion_minutos AS dura, p.id, p.nombre, p.apellido, p.telefono, p.whatsapp, p.acepta_whatsapp,
        (SELECT count(*)::int FROM turnos x WHERE x.paciente_id=p.id AND x.estado='no_asistio' AND x.fecha >= $2::date - 365) AS faltas
      FROM lista_espera le JOIN pacientes p ON p.id=le.paciente_id LEFT JOIN tratamientos tr ON tr.id=le.tratamiento_id
     WHERE le.clinica_id=$1 AND le.estado IN ('esperando','contactado') AND p.activo
       AND NOT EXISTS (SELECT 1 FROM turnos t WHERE t.paciente_id=p.id AND t.fecha >= $2::date AND t.estado IN ('reservado','confirmado') AND t.origen IS NOT NULL AND t.creado_en > le.creado_en)
     ORDER BY le.creado_en`, [clinicaId, hoyIso()])).rows;
}
// oferta: { odontologoId, fecha, hora, duracion }
async function candidatos(clinicaId, oferta) { return ordenar(await esperando(clinicaId), oferta, await criterios(clinicaId)); }
function ordenar(r, oferta, c) {
  const [a, b] = oferta.hora.split(':').map(Number); const rato = { fecha: oferta.fecha, desde: oferta.hora.slice(0, 5), hasta: hhmm(Math.min(1439, a * 60 + b + oferta.duracion)) };
  const out = [];
  for (const p of r) {
    if (p.odontologo_id && p.odontologo_id !== oferta.odontologoId) continue;
    const entra = !p.dura || p.dura <= oferta.duracion; const pref = preferencia(p.preferencia, rato);
    if ((c.soloSiEntra && !entra) || (c.respetarPreferencia && !pref.va)) continue;
    const w = c.pesos; const por = [];
    if (p.prioridad === 'urgente' || p.prioridad === 'alta') por.push(`Prioridad ${p.prioridad}`);
    if (pref.va && pref.nombra) por.push('Pidió ese día u horario');
    if (p.dias >= 1) por.push(`Espera hace ${p.dias} día${p.dias === 1 ? '' : 's'}`);
    if (p.faltas) por.push(p.faltas === 1 ? 'Faltó 1 vez en el año' : `Faltó ${p.faltas} veces en el año`);
    if (!entra) por.push(`${p.tratamiento} lleva ${p.dura} minutos`);
    out.push({ ...p, entra, razones: por, puntos: w.prioridad * (NIVEL[p.prioridad] === undefined ? 0.33 : NIVEL[p.prioridad]) + w.espera * Math.min(1, p.dias / 60) + (pref.va && pref.nombra ? w.preferencia : 0) + (p.dura && entra ? w.duracion * (p.dura / oferta.duracion) : 0) + (p.faltas ? 0 : w.asistencia) });
  }
  out.sort((x, y) => y.puntos - x.puntos || x.creado_en - y.creado_en);
  // Quien está anotado dos veces cuenta una, por su mejor motivo.
  return out.filter((p, i) => out.findIndex((x) => x.id === p.id) === i).slice(0, Math.max(20, c.cuantos)).map((p) => ({ ...p, cuantos: c.cuantos }));
}
module.exports = { candidatos, esperando, ordenar, criterios, guardarCriterios, NOMBRES, PRIORIDADES };
