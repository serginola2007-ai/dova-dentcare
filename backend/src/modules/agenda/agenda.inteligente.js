/* Agenda inteligente: SOLO propone. Nunca mueve, cancela ni rechaza un turno.
   1) sugerir: los mejores horarios para un turno nuevo. Usa los libres de siempre (horario del odontólogo, descansos, bloqueos, turnos y
      sillones) más el margen entre pacientes, y prefiere los que no dejan un hueco inútil, los del odontólogo que ya lo atiende y lo que pide.
   2) huecos: ratos libres de los próximos días y a quién ofrecérselos (lista de espera, controles vencidos, tratamientos sin turno).
   3) riesgo: turnos que conviene confirmar con una llamada. Suma de puntos a la vista (nada de cajas negras), con pesos configurables y
      una comprobación contra lo que pasó en los últimos 90 días, para saber si acierta EN ESTA clínica. */
const express = require('express');
const { query } = require('../../config/db'); const { ApiError } = require('../../middlewares/error.middleware'); const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { hoyIso } = require('../../utils/recurso'); const auditoria = require('../../utils/auditoria');
const web = () => require('../web/web.service');

const POR_DEFECTO = { margen: 0, huecoMinimo: 30, medio: 30, alto: 55, pesos: { faltas: 40, reprogramar: 25, sinConfirmar: 20, primeraVez: 10, anticipacion: 10, franja: 10 } };
const NOMBRES = { faltas: 'Faltas del último año', reprogramar: 'Pidió reprogramar', sinConfirmar: 'Sin confirmar a 2 días o menos', primeraVez: 'Primera vez en la clínica', anticipacion: 'Turno dado con más de 30 días', franja: 'Día y horario con más faltas' };
const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; }; const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }; const dias = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000); const diaSem = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();
const fechaOk = (f, def) => { if (f === undefined || f === '') return def; if (typeof f !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`))) throw new ApiError(400, 'Fecha inválida'); return f; };

async function ajustes(clinicaId) { const f = (await query('SELECT agenda_inteligente a FROM clinicas WHERE id=$1', [clinicaId])).rows[0].a || {}; return { ...POR_DEFECTO, ...f, pesos: { ...POR_DEFECTO.pesos, ...(f.pesos || {}) } }; }
async function guardarAjustes(clinicaId, d, u) {
  const n = (v, min, max, que) => { const x = Number(v); if (!Number.isInteger(x) || x < min || x > max) throw new ApiError(400, `${que}: tiene que ser un número de ${min} a ${max}`); return x; };
  const a = { margen: n(d.margen, 0, 60, 'Minutos entre pacientes'), huecoMinimo: n(d.huecoMinimo, 10, 240, 'Hueco mínimo'), medio: n(d.medio, 5, 95, 'Riesgo medio'), alto: n(d.alto, 10, 100, 'Riesgo alto'), pesos: {} };
  if (a.alto <= a.medio) throw new ApiError(400, 'El riesgo alto tiene que empezar después del medio');
  for (const k of Object.keys(POR_DEFECTO.pesos)) a.pesos[k] = n((d.pesos || {})[k], 0, 100, NOMBRES[k]);
  await query('UPDATE clinicas SET agenda_inteligente=$2 WHERE id=$1', [clinicaId, JSON.stringify(a)]); await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'config_agenda_inteligente', modulo: 'agenda', detalle: a }); return { ...a, nombres: NOMBRES };
}

/* ------------------------------------------------------------ 1. sugerir horarios */
async function sugerir(clinicaId, q) {
  const cfg = await web().obtenerConfig(clinicaId); const aj = await ajustes(clinicaId); const hoy = hoyIso(); const id = (v, que) => { if (v === undefined || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, `${que} inválido`); return n; };
  const odoId = id(q.odontologoId, 'Odontólogo'); const tratId = id(q.tratamientoId, 'Tratamiento'); const pacId = id(q.pacienteId, 'Paciente');
  const desde = fechaOk(q.desde, hoy) < hoy ? hoy : fechaOk(q.desde, hoy); const hasta = sumar(desde, 21); const momento = ['manana', 'tarde'].includes(q.momento) ? q.momento : null;
  const trat = tratId ? (await query('SELECT nombre, duracion_minutos, categoria FROM tratamientos WHERE clinica_id=$1 AND id=$2', [clinicaId, tratId])).rows[0] : null; if (tratId && !trat) throw new ApiError(404, 'Tratamiento no encontrado');
  const duracion = Number(q.duracion) || (trat && trat.duracion_minutos) || 30; if (!Number.isInteger(duracion) || duracion < 5 || duracion > 480) throw new ApiError(400, 'La duración va de 5 a 480 minutos');
  const odos = (await query('SELECT id, nombre, especialidad FROM odontologos WHERE clinica_id=$1 AND activo AND ($2::int IS NULL OR id=$2) ORDER BY nombre', [clinicaId, odoId])).rows; if (!odos.length) return { duracion, sugerencias: [], motivo: 'No hay odontólogos disponibles.' };
  const [libres, turnos, prev] = await Promise.all([
    web().calcularLibres(clinicaId, { ...cfg, anticipacion_horas: 0, intervalo_minutos: Math.min(15, cfg.intervalo_minutos || 15) }, { desde, hasta, duracion, odontologoIds: odos.map((o) => o.id) }),
    query("SELECT odontologo_id o, fecha::text f, to_char(hora_inicio,'HH24:MI') h, duracion_minutos d, paciente_id p FROM turnos WHERE clinica_id=$1 AND fecha BETWEEN $2 AND $3 AND estado NOT IN ('cancelado','no_asistio','reprogramado')", [clinicaId, desde, hasta]),
    pacId ? query("SELECT odontologo_id o, count(*)::int n FROM turnos WHERE clinica_id=$1 AND paciente_id=$2 AND estado='atendido' GROUP BY 1 ORDER BY 2 DESC LIMIT 1", [clinicaId, pacId]) : { rows: [] }]);
  const ocup = new Map(); const delPac = new Map(); for (const t of turnos.rows) { const r = [aMin(t.h), aMin(t.h) + t.d]; const k = `${t.o}|${t.f}`; if (!ocup.has(k)) ocup.set(k, []); ocup.get(k).push(r); if (pacId && Number(t.p) === pacId) { if (!delPac.has(t.f)) delPac.set(t.f, []); delPac.get(t.f).push(r); } }
  const suyo = prev.rows[0] ? prev.rows[0].o : null; const espec = trat ? `${trat.categoria || ''} ${trat.nombre}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() : ''; const RAIZ = ['ortodon', 'endodon', 'periodon', 'implant', 'odontopediat', 'cirug', 'protes', 'estetic']; const raiz = RAIZ.find((r) => espec.includes(r));
  const franjas = (o, f) => ((o.h && o.h[String(diaSem(f))]) || []); const hor = Object.fromEntries((await query('SELECT id, horarios FROM odontologos WHERE id = ANY($1::int[])', [odos.map((o) => o.id)])).rows.map((x) => [x.id, { h: x.horarios && typeof x.horarios === 'object' ? x.horarios : cfg.horarios }]));
  const cand = []; const porId = new Map(odos.map((o) => [o.id, o]));
  for (const [f, hs] of Object.entries(libres)) for (const [h, ids] of Object.entries(hs)) {
    const m = aMin(h); if (momento === 'manana' && m >= 720) continue; if (momento === 'tarde' && m < 720) continue; if ((delPac.get(f) || []).some(([a, b]) => m < b && a < m + duracion)) continue; // el paciente ya está en otro turno
    for (const oid of ids) {
      const l = ocup.get(`${oid}|${f}`) || []; const fr = franjas(hor[oid], f).map(([a, b]) => [aMin(a), aMin(b)]).find(([a, b]) => m >= a && m + duracion <= b); if (!fr) continue;
      const antes = Math.max(fr[0], ...l.filter(([, b]) => b <= m).map(([, b]) => b)); const desp = Math.min(fr[1], ...l.filter(([a]) => a >= m + duracion).map(([a]) => a)); const pegaA = antes > fr[0] || l.some(([, b]) => b === antes); const pegaD = desp < fr[1];
      const gA = m - antes; const gD = desp - (m + duracion); if ((pegaA && gA < aj.margen) || (pegaD && gD < aj.margen)) continue; // margen entre pacientes
      const util = (g, pega) => { const x = g - (pega ? aj.margen : 0); return x <= 0 ? 0 : x < aj.huecoMinimo ? -1 : 1; }; const uA = util(gA, pegaA); const uD = util(gD, pegaD);
      let p = 50 - Math.min(20, dias(desde, f)); const por = [];
      if (uA === 0 && uD === 0) { p += 25; por.push('Completa justo un hueco'); } else if (uA === 0 || uD === 0) { p += 12; if (l.length && ((uA === 0 && pegaA) || (uD === 0 && pegaD))) por.push('Pegado a otro turno: no deja huecos'); } if (uA < 0) p -= 15; if (uD < 0) p -= 15;
      if (suyo === oid) { p += 15; por.push('Es quien ya lo atiende'); } if (raiz && String(porId.get(oid).especialidad || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(raiz)) { p += 15; por.push('Es su especialidad'); }
      cand.push({ fecha: f, hora: h, odontologoId: oid, odontologo: porId.get(oid).nombre, puntos: p, por });
    }
  }
  cand.sort((a, b) => b.puntos - a.puntos || `${a.fecha}${a.hora}`.localeCompare(`${b.fecha}${b.hora}`));
  // Variedad: hasta 2 por día y no dos horarios casi iguales con el mismo profesional.
  const out = []; for (const c of cand) { if (out.length >= 6) break; if (out.filter((x) => x.fecha === c.fecha).length >= 2 || out.some((x) => x.fecha === c.fecha && x.odontologoId === c.odontologoId && Math.abs(aMin(x.hora) - aMin(c.hora)) < 90)) continue; out.push(c); }
  if (!out.length) return { duracion, sugerencias: [], motivo: `No hay lugar para ${duracion} minutos en las próximas 3 semanas con esas condiciones.` };
  return { duracion, sugerencias: out.map(({ puntos, por, ...x }) => ({ ...x, motivo: por[0] || (x.fecha === out.map((y) => y.fecha).sort()[0] ? 'Lo más pronto' : 'Libre') })) }; // eslint-disable-line no-unused-vars
}

/* ------------------------------------------------------------ 2. huecos y a quién ofrecérselos */
async function huecos(clinicaId, q) {
  const aj = await ajustes(clinicaId); const cfg = await web().obtenerConfig(clinicaId); const hoy = hoyIso(); const n = Math.min(14, Math.max(1, Number(q.dias) || 3)); const hasta = sumar(hoy, n - 1); const paso = Math.min(15, cfg.intervalo_minutos || 15);
  const odos = (await query('SELECT id, nombre FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY nombre', [clinicaId])).rows; if (!odos.length) return { huecos: [], huecoMinimo: aj.huecoMinimo };
  // Con pasos de 15 min: los inicios libres seguidos forman un hueco.
  const libres = await web().calcularLibres(clinicaId, { ...cfg, anticipacion_horas: 1, intervalo_minutos: paso }, { desde: hoy, hasta, duracion: paso, odontologoIds: odos.map((o) => o.id) }); const lista = [];
  for (const [f, hs] of Object.entries(libres)) for (const o of odos) {
    let ini = null; let fin = null; const cerrar = () => { if (ini !== null && fin - ini >= aj.huecoMinimo + aj.margen) lista.push({ fecha: f, desde: aHora(ini), hasta: aHora(fin), minutos: fin - ini - aj.margen, odontologoId: o.id, odontologo: o.nombre }); ini = null; };
    for (const h of Object.keys(hs).filter((x) => hs[x].includes(o.id)).sort()) { const m = aMin(h); if (ini !== null && m !== fin) cerrar(); if (ini === null) ini = m; fin = m + paso; } cerrar();
  }
  lista.sort((a, b) => `${a.fecha}${a.desde}`.localeCompare(`${b.fecha}${b.desde}`)); const vis = lista.slice(0, 60);
  const sin = "NOT EXISTS (SELECT 1 FROM turnos t WHERE t.paciente_id=p.id AND t.fecha >= $2::date AND t.estado IN ('reservado','confirmado'))";
  const c = (await query(`SELECT * FROM (
      SELECT 1 AS orden, 'Lista de espera' AS por, p.id, p.nombre || ' ' || p.apellido AS paciente, p.telefono, le.odontologo_id AS odo, COALESCE(t.duracion_minutos,30) AS dur, t.id AS trat, t.nombre AS tratamiento, concat_ws(' ', le.preferencia_dia, le.preferencia_horario) AS pref,
          CASE le.prioridad WHEN 'urgente' THEN 0 WHEN 'alta' THEN 1 WHEN 'baja' THEN 3 ELSE 2 END AS prio, le.creado_en AS desde FROM lista_espera le JOIN pacientes p ON p.id=le.paciente_id AND p.activo LEFT JOIN tratamientos t ON t.id=le.tratamiento_id WHERE le.clinica_id=$1 AND le.estado IN ('esperando','contactado')
      UNION ALL SELECT * FROM (SELECT 2, 'Tratamiento sin turno', p.id, p.nombre || ' ' || p.apellido, p.telefono, pl.odontologo_id, COALESCE(t.duracion_minutos,30), t.id, pl.nombre, '', 2, pl.creado_en FROM planes_tratamiento pl JOIN pacientes p ON p.id=pl.paciente_id AND p.activo LEFT JOIN tratamientos t ON t.id=pl.tratamiento_id WHERE pl.clinica_id=$1 AND pl.estado NOT IN ('finalizado','cancelado') AND ${sin} ORDER BY pl.creado_en DESC LIMIT 60) a
      UNION ALL SELECT * FROM (SELECT 3, 'Control vencido', p.id, p.nombre || ' ' || p.apellido, p.telefono, r.odontologo_id, 30, NULL::int, rt.nombre, '', 2, r.proxima_fecha::timestamptz FROM paciente_recalls r JOIN recall_tipos rt ON rt.id=r.recall_tipo_id JOIN pacientes p ON p.id=r.paciente_id AND p.activo WHERE r.clinica_id=$1 AND r.estado='activo' AND r.proxima_fecha < $2::date AND ${sin} ORDER BY r.proxima_fecha DESC LIMIT 60) b) x ORDER BY orden, prio, desde`, [clinicaId, hoy])).rows;
  const DIAS = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']; const plano = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // La preferencia es texto libre: solo descarta cuando nombra otros días u otro momento.
  const prefiere = (p, h) => { const t = plano(p); if (!t) return true; const d = DIAS.filter((x) => new RegExp(`\\b${x}`).test(t)); if (d.length && !d.includes(DIAS[diaSem(h.fecha)])) return false; const man = /\bmanana/.test(t); const tar = /\btarde/.test(t); return !(man !== tar && ((man && aMin(h.desde) >= 720) || (tar && aMin(h.hasta) <= 720))); };
  const usados = new Map();
  for (const h of vis) {
    h.candidatos = [];
    // Cada paciente se propone en pocos huecos: si no, aparecerían siempre los mismos.
    for (const x of c) { if (h.candidatos.length >= 3) break; if (x.dur > h.minutos || (x.odo && x.odo !== h.odontologoId) || !prefiere(x.pref, h) || (usados.get(x.id) || 0) >= 2 || h.candidatos.some((y) => y.pacienteId === x.id)) continue; usados.set(x.id, (usados.get(x.id) || 0) + 1); h.candidatos.push({ pacienteId: x.id, paciente: x.paciente, telefono: x.telefono, por: x.por, tratamiento: x.tratamiento, tratamientoId: x.trat, duracion: x.dur, preferencia: x.pref || null }); }
  }
  return { huecoMinimo: aj.huecoMinimo, huecos: vis, minutosLibres: lista.reduce((a, h) => a + h.minutos, 0) };
}

/* ------------------------------------------------------------ 3. posibles faltas */
// Datos de cada turno tal como se conocían ANTES de su fecha (sirve igual para los que vienen y para comprobar los pasados).
const DATOS = `SELECT t.id, t.fecha::text AS fecha, to_char(t.hora_inicio,'HH24:MI') AS hora, t.estado, t.confirmacion, t.paciente_id AS "pacienteId", p.nombre || ' ' || p.apellido AS paciente, COALESCE(p.whatsapp, p.telefono) AS telefono, o.nombre AS odontologo, tr.nombre AS tratamiento,
    (t.fecha - (t.creado_en AT TIME ZONE $4)::date) AS anticipacion, h.faltas, h.previos, extract(dow FROM t.fecha)::int AS dow, (t.hora_inicio >= '12:00') AS tarde
  FROM turnos t JOIN pacientes p ON p.id=t.paciente_id JOIN odontologos o ON o.id=t.odontologo_id LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id
  LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE x.estado='no_asistio' AND x.fecha >= t.fecha - 365)::int AS faltas, count(*) FILTER (WHERE x.estado IN ('atendido','no_asistio'))::int AS previos FROM turnos x WHERE x.paciente_id=t.paciente_id AND x.fecha < t.fecha) h ON true
  WHERE t.clinica_id=$1 AND t.fecha BETWEEN $2 AND $3`;
function puntuar(t, aj, malas, hoy) {
  const w = aj.pesos; const r = []; const faltan = hoy ? dias(hoy, t.fecha) : 0; const mas = (k, pts, texto) => { if (pts > 0) r.push({ clave: k, puntos: Math.round(pts), texto }); };
  if (t.faltas) mas('faltas', w.faltas * Math.min(1, 0.6 + 0.4 * (t.faltas - 1)), t.faltas === 1 ? 'Faltó 1 vez en el último año' : `Faltó ${t.faltas} veces en el último año`);
  if (t.confirmacion === 'pide_reprogramar') mas('reprogramar', w.reprogramar, 'Pidió reprogramar'); else if (hoy && t.confirmacion !== 'confirmado' && t.estado !== 'confirmado' && faltan <= 2) mas('sinConfirmar', w.sinConfirmar, 'Todavía no confirmó');
  if (!t.previos) mas('primeraVez', w.primeraVez, 'Es su primera vez'); if (t.anticipacion > 30) mas('anticipacion', w.anticipacion, `Lo reservó hace ${t.anticipacion - Math.max(0, faltan)} días`); if (malas.has(`${t.dow}|${t.tarde}`)) mas('franja', w.franja, 'En ese día y horario se falta más');
  const puntos = Math.min(100, r.reduce((a, x) => a + x.puntos, 0)); return { puntos, nivel: puntos >= aj.alto ? 'alto' : puntos >= aj.medio ? 'medio' : 'bajo', razones: r.sort((a, b) => b.puntos - a.puntos) };
}
async function franjasMalas(clinicaId, hasta) {
  const r = (await query("SELECT extract(dow FROM fecha)::int dow, (hora_inicio >= '12:00') tarde, count(*)::int n, count(*) FILTER (WHERE estado='no_asistio')::int f FROM turnos WHERE clinica_id=$1 AND fecha BETWEEN $2::date-365 AND $2::date-1 AND estado IN ('atendido','no_asistio') GROUP BY 1,2", [clinicaId, hasta])).rows;
  const n = r.reduce((a, x) => a + x.n, 0); const f = r.reduce((a, x) => a + x.f, 0); if (!n || !f) return new Set(); return new Set(r.filter((x) => x.n >= 30 && x.f / x.n > 1.5 * (f / n)).map((x) => `${x.dow}|${x.tarde}`));
}
async function riesgo(clinicaId, q) {
  const aj = await ajustes(clinicaId); const hoy = hoyIso(); const n = Math.min(14, Math.max(1, Number(q.dias) || 3)); const tz = process.env.DOVA_TZ || 'America/Asuncion'; const malas = await franjasMalas(clinicaId, hoy);
  const prox = (await query(`${DATOS} AND t.estado IN ('reservado','confirmado') AND (t.fecha + t.hora_inicio) > (now() AT TIME ZONE $4) ORDER BY t.fecha, t.hora_inicio`, [clinicaId, hoy, sumar(hoy, n - 1), tz])).rows; const lista = prox.map((t) => ({ ...t, ...puntuar(t, aj, malas, hoy) }));
  // ¿Acierta? Con los turnos de los últimos 90 días, sin usar la confirmación (hoy ya no se sabe cómo estaba dos días antes).
  const antes = sumar(hoy, -90); const mp = await franjasMalas(clinicaId, antes); const pas = (await query(`${DATOS} AND t.estado IN ('atendido','no_asistio')`, [clinicaId, antes, sumar(hoy, -1), tz])).rows; const g = { marcados: { n: 0, f: 0 }, resto: { n: 0, f: 0 } };
  for (const t of pas) { const x = puntuar({ ...t, confirmacion: null }, aj, mp, null); const b = x.nivel === 'bajo' ? g.resto : g.marcados; b.n += 1; if (t.estado === 'no_asistio') b.f += 1; } const pct = (x) => (x.n ? Math.round((x.f / x.n) * 1000) / 10 : null);
  return { turnos: lista.filter((t) => t.nivel !== 'bajo').sort((a, b) => a.fecha.localeCompare(b.fecha) || b.puntos - a.puntos).map(({ dow, tarde, ...t }) => t), revisados: lista.length, comprobacion: { marcados: g.marcados.n, faltaronMarcados: pct(g.marcados), resto: g.resto.n, faltaronResto: pct(g.resto), alcanza: g.marcados.n >= 20 && g.resto.n >= 20 } }; // eslint-disable-line no-unused-vars
}

const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } }; const router = express.Router();
router.get('/sugerir', requirePermiso('agenda.create'), h((req) => sugerir(req.clinicaId, req.query))); router.get('/huecos', requirePermiso('agenda.create', 'agenda.edit'), h((req) => huecos(req.clinicaId, req.query))); router.get('/riesgo', requirePermiso('agenda.edit'), h((req) => riesgo(req.clinicaId, req.query)));
router.get('/inteligente/ajustes', requirePermiso('agenda.edit', 'agenda.config'), h(async (req) => ({ ...await ajustes(req.clinicaId), nombres: NOMBRES }))); router.put('/inteligente/ajustes', requirePermiso('clinica.config.manage', 'agenda.config'), h((req) => guardarAjustes(req.clinicaId, req.body || {}, req.usuario)));
module.exports = { router, sugerir, huecos, riesgo, _internos: { puntuar, POR_DEFECTO } };
