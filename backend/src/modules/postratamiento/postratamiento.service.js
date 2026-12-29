/* Cómo sigue el paciente después del tratamiento.
   1) Al marcar «atendido» un tratamiento con días cargados se abre el seguimiento (y se deshace si el turno se marcó por error).
   2) Cada día previsto el paciente recibe un enlace privado y cuenta cómo está. A mano o, si la clínica lo activa, solo por WhatsApp.
   3) Con reglas fijas y a la vista se separa lo que hay que mirar. No es un diagnóstico: decide el profesional.
   4) Se cierra a mano, o solo cuando todas las preguntas terminaron sin nada para mirar. */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');
const { str } = require('../../utils/texto');
const auditoria = require('../../utils/auditoria');
const m = () => require('../mensajes/mensajes.service');

const VENCE = 3; // días que una pregunta sigue valiendo si no se mandó
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const VER = ['seguimiento.manage', 'controles_postoperatorios.manage'];
const REGLAS = [
  ['urgente', 'Dificultad para respirar o tragar, sangrado que no para, o fiebre con dolor de 5 o más o mucha hinchazón.'],
  ['atencion', 'Dolor de 6 o más, fiebre, mucha hinchazón, o dolor que subió 3 puntos o más desde la pregunta anterior.'],
];
function evaluar(r, antes) {
  if (r.dificultad || r.sangrado === 'mucho' || (r.fiebre && (r.dolor >= 5 || r.hinchazon === 'mucha'))) return 'urgente';
  if (r.dolor >= 6 || r.fiebre || r.hinchazon === 'mucha' || (antes && r.dolor - antes.dolor >= 3)) return 'atencion';
  return 'bien';
}
function validarDias(v) {
  const l = Array.isArray(v) ? v : String(v === null || v === undefined ? '' : v).split(/[\s,;y]+/).filter(Boolean);
  const n = l.map(Number);
  if (n.some((x) => !Number.isInteger(x) || x < 1 || x > 60)) throw new ApiError(400, 'Los días para preguntar cómo sigue van de 1 a 60, separados por comas (por ejemplo: 1, 3, 7)');
  const u = [...new Set(n)].sort((a, b) => a - b);
  if (u.length > 6) throw new ApiError(400, 'Se puede preguntar hasta 6 veces por tratamiento');
  return u;
}
const SUGERIDOS = [[/implant|injerto|elevacion de seno|regenerac/, [1, 3, 7, 14]], [/extracc|exodonc|cirug|muela de juicio|tercer molar|apicec|frenec|gingivec/, [1, 3, 7]], [/endodon|conducto|biopsia/, [1, 7]]];
const sinTilde = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const diasSugeridos = (nombre) => (SUGERIDOS.find(([r]) => r.test(sinTilde(nombre))) || [null, []])[1];
// Completa solo los tratamientos que no tienen días; nunca pisa lo que cargó la clínica.
async function usarSugeridos(clinicaId, u) {
  const l = (await query("SELECT id, nombre FROM tratamientos WHERE clinica_id=$1 AND activo AND seguimiento_dias='{}'", [clinicaId])).rows.map((t) => ({ ...t, dias: diasSugeridos(t.nombre) })).filter((t) => t.dias.length);
  for (const t of l) await query('UPDATE tratamientos SET seguimiento_dias=$2 WHERE id=$1', [t.id, t.dias]);
  if (l.length) await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'seguimiento_sugerido', modulo: 'tratamientos', detalle: { tratamientos: l.map((t) => t.nombre) } });
  return { completados: l.map((t) => ({ nombre: t.nombre, dias: t.dias })) };
}

// Las dos nunca frenan el cambio de estado del turno.
async function iniciar(clinicaId, turnoId) {
  try {
    const t = (await query(`SELECT t.id, t.paciente_id, t.odontologo_id, t.fecha::text AS fecha, tr.id AS trat, tr.nombre, tr.seguimiento_dias AS dias FROM turnos t JOIN tratamientos tr ON tr.id=t.tratamiento_id WHERE t.clinica_id=$1 AND t.id=$2 AND t.estado='atendido'`, [clinicaId, turnoId])).rows[0];
    // Una atención vieja que se carga recién ahora no genera preguntas atrasadas.
    if (!t || !t.dias.length || sumar(t.fecha, t.dias[t.dias.length - 1]) < hoyIso()) return null;
    return await conCandado(`postratamiento:${turnoId}`, async () => {
      const r = await query('INSERT INTO postratamientos (clinica_id, paciente_id, turno_id, tratamiento_id, tratamiento, odontologo_id, inicio) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (turno_id) DO NOTHING RETURNING id', [clinicaId, t.paciente_id, t.id, t.trat, t.nombre.slice(0, 200), t.odontologo_id, t.fecha]);
      if (!r.rowCount) return null;
      for (const d of t.dias) await query('INSERT INTO postratamiento_controles (clinica_id, postratamiento_id, dia, fecha) VALUES ($1,$2,$3,$4)', [clinicaId, r.rows[0].id, d, sumar(t.fecha, d)]);
      return r.rows[0].id;
    });
  } catch (e) { console.error('[postratamiento] no se pudo abrir:', e.message); return null; }
}
async function revertir(clinicaId, turnoId) {
  try {
    // Si el paciente ya contó algo, no se borra: se cierra con el motivo.
    await query("DELETE FROM postratamientos p WHERE clinica_id=$1 AND turno_id=$2 AND NOT EXISTS (SELECT 1 FROM postratamiento_controles c WHERE c.postratamiento_id=p.id AND (c.respondido_en IS NOT NULL OR c.enviado_en IS NOT NULL))", [clinicaId, turnoId]);
    await query("UPDATE postratamientos SET cerrado_en=now(), cierre='El turno dejó de estar atendido' WHERE clinica_id=$1 AND turno_id=$2 AND cerrado_en IS NULL", [clinicaId, turnoId]);
  } catch (e) { console.error('[postratamiento] no se pudo deshacer:', e.message); }
}

const SELECT = `SELECT c.id, c.clinica_id, c.dia, c.fecha::text AS fecha, c.enviado_en, c.respuestas, c.nivel, c.respondido_en, c.visto_en, c.nota, c.postratamiento_id, s.tratamiento, s.inicio::text AS inicio, s.cerrado_en, s.odontologo_id, s.turno_id,
    p.id AS pid, p.nombre, p.apellido, p.telefono, p.whatsapp, p.acepta_whatsapp, k.nombre AS clinica_nombre, k.telefono AS clinica_telefono, o.nombre AS odontologo
  FROM postratamiento_controles c JOIN postratamientos s ON s.id=c.postratamiento_id JOIN pacientes p ON p.id=s.paciente_id JOIN clinicas k ON k.id=c.clinica_id LEFT JOIN odontologos o ON o.id=s.odontologo_id`;
const texto = ({ nombre, clinica, tratamiento, enlace }) => `Hola ${nombre}, te escribimos de ${clinica}. ¿Cómo seguís después de tu ${String(tratamiento).toLowerCase()}? Contanos acá, lleva un minuto: ${enlace}`;
const datos = (x) => ({
  clinicaId: x.clinica_id, clinicaNombre: x.clinica_nombre, paciente: { id: x.pid, nombre: x.nombre, apellido: x.apellido, telefono: x.telefono, whatsapp: x.whatsapp, acepta_whatsapp: x.acepta_whatsapp }, tipo: 'postratamiento', referenciaId: x.id, clave: `postratamiento:${x.id}`,
  detalle: `queremos saber cómo seguís después de tu ${String(x.tratamiento).toLowerCase()}`, textoCon: (enlace) => texto({ nombre: x.nombre, clinica: x.clinica_nombre, tratamiento: x.tratamiento, enlace }),
});
async function pendientes(clinicaId) {
  return (await query(`${SELECT} WHERE c.clinica_id=$1 AND s.cerrado_en IS NULL AND p.activo AND c.enviado_en IS NULL AND c.respondido_en IS NULL AND c.fecha BETWEEN $2::date - ${VENCE} AND $2::date ORDER BY c.fecha, c.id`, [clinicaId, hoyIso()])).rows;
}
const marcarEnviado = (id) => query('UPDATE postratamiento_controles SET enviado_en=now() WHERE id=$1', [id]);
const ent = (v, que) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, `${que} inválido`); return n; };
async function control(clinicaId, id) {
  const x = (await query(`${SELECT} WHERE c.clinica_id=$1 AND c.id=$2`, [clinicaId, ent(id, 'Control')])).rows[0];
  if (!x) throw new ApiError(404, 'Seguimiento no encontrado'); return x;
}
async function enviarManual(clinicaId, id, u) {
  const x = await control(clinicaId, id); if (x.cerrado_en) throw new ApiError(409, 'Este seguimiento ya está cerrado');
  if (x.fecha > hoyIso()) throw new ApiError(409, 'Todavía no es el día de esta pregunta');
  const r = await m().mandar({ ...datos(x), clave: `postratamiento:${x.id}:manual:${Date.now()}` }, { manual: true, usuario: u }); await marcarEnviado(x.id); return r;
}
// Lo llama el envío automático de mensajes, con sus mismas horas y límites.
async function enviarAutomaticos(clinicaId) {
  let enviados = 0; let fallidos = 0;
  for (const x of await pendientes(clinicaId)) {
    const d = datos(x); if (m().noAcepta(d.paciente)) continue;
    try { const r = await m().mandar(d, { automatico: true }); if (r.ok) { enviados += 1; await marcarEnviado(x.id); } else fallidos += 1; } catch (e) { if (e.status !== 409) fallidos += 1; }
  }
  return { enviados, fallidos };
}

/* ------------------------------------------------------------ página del paciente */
async function info(e) {
  const x = (await query(`${SELECT} WHERE c.id=$1`, [e.referencia_id])).rows[0]; if (!x) throw new ApiError(404, 'Este enlace ya no está disponible');
  return { tipo: 'postratamiento', nombre: x.nombre, clinica: x.clinica_nombre, tratamiento: x.tratamiento, odontologo: x.odontologo, inicio: x.inicio, telefonoClinica: x.clinica_telefono, cerrado: !!x.cerrado_en, respondido: x.respuestas.length > 0 };
}
async function responder(token, d) {
  const e = await m().porToken(token); if (e.tipo !== 'postratamiento') throw new ApiError(400, 'Este enlace no es para contar cómo seguís');
  const b = d && typeof d === 'object' ? d : {};
  if (!Number.isInteger(b.dolor) || b.dolor < 0 || b.dolor > 10) throw new ApiError(400, 'Elegí cuánto te duele, del 0 al 10');
  if (!['no', 'poco', 'mucho'].includes(b.sangrado) || !['no', 'poca', 'mucha'].includes(b.hinchazon) || typeof b.fiebre !== 'boolean' || typeof b.dificultad !== 'boolean') throw new ApiError(400, 'Falta responder alguna pregunta');
  const r = { dolor: b.dolor, sangrado: b.sangrado, hinchazon: b.hinchazon, fiebre: b.fiebre, dificultad: b.dificultad, comentario: str(b.comentario).replace(/\s+/g, ' ').trim().slice(0, 500) || null, en: new Date().toISOString() };
  const res = await conCandado(`postcontrol:${e.referencia_id}`, async () => {
    const x = (await query(`${SELECT} WHERE c.id=$1`, [e.referencia_id])).rows[0]; if (!x) throw new ApiError(404, 'Este enlace ya no está disponible');
    if (x.respuestas.length >= 5) throw new ApiError(409, `Ya recibimos varias respuestas. Comunicate con la clínica${x.clinica_telefono ? ` al ${x.clinica_telefono}` : ''}.`);
    const previa = x.respuestas[x.respuestas.length - 1] || ((await query('SELECT respuestas->-1 AS r FROM postratamiento_controles WHERE postratamiento_id=$1 AND dia<$2 AND respondido_en IS NOT NULL ORDER BY dia DESC LIMIT 1', [x.postratamiento_id, x.dia])).rows[0] || {}).r || null;
    const nivel = evaluar(r, previa);
    await query('UPDATE postratamiento_controles SET respuestas=respuestas || $2::jsonb, nivel=$3, respondido_en=now(), enviado_en=COALESCE(enviado_en, now()), visto_en=NULL, visto_por=NULL, nota=NULL WHERE id=$1', [x.id, JSON.stringify([r]), nivel]);
    await query("UPDATE avisos_envios SET estado='respondido', respuesta='Contó cómo sigue', actualizado_en=now() WHERE tipo='postratamiento' AND referencia_id=$1", [x.id]);
    // Si avisa que está mal después de cerrado, se vuelve a abrir: alguien lo tiene que ver.
    if (nivel !== 'bien' && x.cerrado_en) await query('UPDATE postratamientos SET cerrado_en=NULL, cerrado_por=NULL, cierre=NULL WHERE id=$1', [x.postratamiento_id]);
    return { x, nivel };
  });
  const { x, nivel } = res;
  if (nivel !== 'bien') {
    await m().avisar(x.clinica_id, VER, { titulo: `${nivel === 'urgente' ? 'Llamar ya' : 'Para mirar'}: ${x.nombre} ${x.apellido}, después de ${String(x.tratamiento).toLowerCase()}`, mensaje: resumenTexto(r), ruta: 'seguimiento', entidad: 'paciente', entidadId: x.pid });
  } else await cerrarSiTermino(x.postratamiento_id);
  return { nivel, telefonoClinica: x.clinica_telefono, clinica: x.clinica_nombre };
}
const resumenTexto = (r) => [`Dolor ${r.dolor} de 10`, r.sangrado !== 'no' && `sangrado: ${r.sangrado}`, r.hinchazon !== 'no' && `hinchazón: ${r.hinchazon}`, r.fiebre && 'tiene fiebre', r.dificultad && 'le cuesta respirar o tragar', r.comentario && `«${r.comentario.slice(0, 200)}»`].filter(Boolean).join(' · ');

const TERMINO = `NOT EXISTS (SELECT 1 FROM postratamiento_controles c WHERE c.postratamiento_id=s.id AND ((c.respondido_en IS NULL AND c.fecha >= $1::date - ${VENCE}) OR (c.nivel IN ('atencion','urgente') AND c.visto_en IS NULL)))`;
const cerrarSiTermino = (id) => query(`UPDATE postratamientos s SET cerrado_en=now(), cierre='Terminó sin nada pendiente' WHERE s.id=$2 AND s.cerrado_en IS NULL AND ${TERMINO}`, [hoyIso(), id]);

/* ------------------------------------------------------------ panel */
async function panel(clinicaId, q) {
  const hoy = hoyIso(); await query(`UPDATE postratamientos s SET cerrado_en=now(), cierre='Terminó sin nada pendiente' WHERE s.clinica_id=$2 AND s.cerrado_en IS NULL AND ${TERMINO}`, [hoy, clinicaId]);
  const pid = q.pacienteId ? ent(q.pacienteId, 'Paciente') : null; const cerrados = q.ver === 'cerrados' || !!pid;
  const s = (await query(`SELECT s.id, s.paciente_id AS "pacienteId", p.nombre || ' ' || p.apellido AS paciente, p.telefono, s.tratamiento, s.odontologo_id AS "odontologoId", o.nombre AS odontologo, s.inicio::text AS inicio, s.cerrado_en AS "cerradoEn", s.cierre, u.nombre AS "cerradoPor"
      FROM postratamientos s JOIN pacientes p ON p.id=s.paciente_id LEFT JOIN odontologos o ON o.id=s.odontologo_id LEFT JOIN usuarios u ON u.id=s.cerrado_por
     WHERE s.clinica_id=$1 AND ${pid ? 's.paciente_id=$2' : (cerrados ? "s.cerrado_en > now() - interval '90 days' AND $2::int IS NULL" : 's.cerrado_en IS NULL AND $2::int IS NULL')} ORDER BY s.inicio DESC, s.id DESC`, [clinicaId, pid])).rows;
  const c = (await query(`SELECT c.id, c.postratamiento_id AS s, c.dia, c.fecha::text AS fecha, c.enviado_en AS "enviadoEn", c.respuestas, c.nivel, c.respondido_en AS "respondidoEn", c.visto_en AS "vistoEn", u.nombre AS "vistoPor", c.nota
      FROM postratamiento_controles c LEFT JOIN usuarios u ON u.id=c.visto_por WHERE c.clinica_id=$1 AND c.postratamiento_id = ANY($2::int[]) ORDER BY c.dia`, [clinicaId, s.map((x) => x.id)])).rows;
  const por = new Map(s.map((x) => [x.id, { ...x, controles: [] }]));
  for (const { s: sid, respuestas, ...x } of c) {
    const abierto = !por.get(sid).cerradoEn; const sinMandar = abierto && !x.enviadoEn && !x.respondidoEn;
    por.get(sid).controles.push({ ...x, respuestas: respuestas.map((r) => ({ ...r, texto: resumenTexto(r) })), estado: x.respondidoEn ? 'respondido' : x.enviadoEn ? 'sin_respuesta' : (x.fecha > hoy ? 'previsto' : (x.fecha < sumar(hoy, -VENCE) ? 'no_enviado' : 'para_enviar')), enviable: sinMandar && x.fecha <= hoy && x.fecha >= sumar(hoy, -VENCE) });
  }
  // De la sucursal elegida, más los urgentes sin ver de cualquiera: una molestia no puede quedar escondida por mirar otro local.
  const urgente = (x) => x.controles.some((k) => k.nivel === 'urgente' && !k.vistoEn); const suyos = pid ? null : new Set(await require('../../utils/sede').soloPacientes([...por.values()], (x) => x.pacienteId));
  const items = [...por.values()].filter((x) => !suyos || suyos.has(x) || urgente(x)); const orden = (x) => Math.min(...x.controles.map((k) => (k.vistoEn ? 9 : { urgente: 0, atencion: 1 }[k.nivel] ?? (k.enviable ? 2 : 5)))); items.sort((a, b) => orden(a) - orden(b));
  const todos = items.filter((x) => !x.cerradoEn).flatMap((x) => x.controles);
  const conf = (await query("SELECT postratamiento_auto AS auto, (SELECT count(*)::int FROM tratamientos WHERE clinica_id=$1 AND activo AND seguimiento_dias<>'{}') AS n FROM clinicas WHERE id=$1", [clinicaId])).rows[0];
  return { items, reglas: REGLAS, tratamientos: conf.n, automatico: conf.auto && require('../../utils/whatsapp').configurado(clinicaId), resumen: { paraMirar: todos.filter((x) => ['urgente', 'atencion'].includes(x.nivel) && !x.vistoEn).length, urgentes: todos.filter((x) => x.nivel === 'urgente' && !x.vistoEn).length, paraEnviar: todos.filter((x) => x.enviable).length, abiertos: items.filter((x) => !x.cerradoEn).length } };
}
async function atender(clinicaId, id, d, u) {
  const nota = str(d.nota).replace(/\s+/g, ' ').trim().slice(0, 500); if (nota.length < 3) throw new ApiError(400, 'Escribí qué se hizo (por ejemplo «Lo llamé, viene mañana»)');
  const x = await control(clinicaId, id); if (!x.respondido_en) throw new ApiError(409, 'El paciente todavía no respondió esta pregunta');
  const r = await query(`UPDATE postratamiento_controles SET visto_en=now(), visto_por=$2, nota=$3 WHERE id=$1 AND date_trunc('milliseconds', respondido_en)=$4`, [x.id, u.id, nota, x.respondido_en]);
  if (!r.rowCount) throw new ApiError(409, 'El paciente volvió a responder recién. Mirá la respuesta nueva.');
  await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'atender_postratamiento', modulo: 'seguimiento', entidadId: x.id, detalle: { pacienteId: x.pid, nivel: x.nivel } });
  return { ok: true };
}
async function cerrar(clinicaId, id, d, u) {
  const cierre = str(d.cierre).replace(/\s+/g, ' ').trim().slice(0, 500); if (cierre.length < 3) throw new ApiError(400, 'Escribí cómo terminó');
  const n = ent(id, 'Seguimiento'); const sin = await query("SELECT 1 FROM postratamiento_controles WHERE clinica_id=$1 AND postratamiento_id=$2 AND nivel IN ('atencion','urgente') AND visto_en IS NULL", [clinicaId, n]);
  if (sin.rowCount) throw new ApiError(409, 'Hay una respuesta sin atender. Anotá primero qué se hizo.');
  const r = await query('UPDATE postratamientos SET cerrado_en=now(), cerrado_por=$3, cierre=$4 WHERE clinica_id=$1 AND id=$2 AND cerrado_en IS NULL RETURNING paciente_id', [clinicaId, n, u.id, cierre]);
  if (!r.rowCount) throw new ApiError(404, 'Seguimiento no encontrado o ya cerrado');
  await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'cerrar_postratamiento', modulo: 'seguimiento', entidadId: n, detalle: { pacienteId: r.rows[0].paciente_id, cierre } }); return { ok: true };
}
module.exports = { VER, iniciar, revertir, pendientes, enviarManual, enviarAutomaticos, info, responder, panel, atender, cerrar, validarDias, usarSugeridos, texto, _internos: { evaluar, diasSugeridos } };
