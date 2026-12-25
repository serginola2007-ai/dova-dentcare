/* Motor de reglas. Cada 5 minutos: busca hechos nuevos de cada regla activa, los anota una sola vez y hace la acción.
   - Una regla solo mira lo que pasa desde que se activó: encenderla nunca dispara sobre lo viejo.
   - Fuera de su horario no hace nada; lo que pasó mientras tanto se hace al abrir el horario (hasta VENTANA días atrás).
   - Si una acción falla se reintenta a los 5, 30 y 120 minutos; después queda «fallida», a la vista, para reintentar a mano.
   - Freno: si una regla pasa de TOPE acciones en 24 horas se apaga sola y se avisa. */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { modulosHabilitados } = require('../../config/planes');
const auditoria = require('../../utils/auditoria');
const correo = require('../../utils/correo');
const { hoyIso } = require('../../utils/recurso');
const { ACTIVADORES, CAMPOS, ORIGENES } = require('./activadores');

const VENTANA = 10; const TOPE = Number(process.env.DOVA_TOPE_REGLA) || 300; const ESPERAS = [5, 30, 120];
const TZ = () => process.env.DOVA_TZ || 'America/Asuncion';
const mal = (m) => new ApiError(400, m);
const txt = (v, que, max, req) => { if (v === undefined || v === null || v === '') { if (req) throw mal(`Falta ${que}`); return ''; } if (typeof v !== 'string') throw mal(`${que}: dato no válido`); const t = v.trim(); if (req && !t) throw mal(`Falta ${que}`); if (t.length > max) throw mal(`${que}: hasta ${max} caracteres`); return t; };
const ent = (v, que, min, max) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max || typeof v === 'object') throw mal(`${que}: tiene que ser un número entre ${min} y ${max}`); return n; };
const auditar = (cid, u, accion, id, detalle) => auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo: 'automatizaciones', entidadId: id, detalle });
const existe = async (sql, p) => (await query(sql, p)).rowCount > 0;

// ---------- Validar una regla
async function validar(cid, d) {
  const nombre = txt(d.nombre, 'el nombre', 120, true); const a = Object.hasOwn(ACTIVADORES, d.activador) ? ACTIVADORES[d.activador] : null; if (!a) throw mal('Elegí cuándo se dispara');
  const dias = a.sinEspera ? 0 : ent(d.dias ?? a.diasPorDefecto ?? 0, 'Los días de espera', a.minimo || 0, 730);
  if (d.condiciones !== undefined && !Array.isArray(d.condiciones)) throw mal('Condiciones no válidas'); if ((d.condiciones || []).length > 6) throw mal('Hasta 6 condiciones por regla');
  const condiciones = []; for (const c of d.condiciones || []) {
    if (!c || !a.campos.includes(c.campo) || !CAMPOS[c.campo].ops.includes(c.op)) throw mal('Hay una condición que no corresponde a este disparador'); const f = CAMPOS[c.campo]; let valor;
    if (f.tipo === 'numero') valor = ent(c.valor, f.texto, 0, 2e9); else if (f.tipo === 'si_no') { if (typeof c.valor !== 'boolean') throw mal(`${f.texto}: elegí sí o no`); valor = c.valor; }
    else if (c.campo === 'origen') { if (!Object.hasOwn(ORIGENES, String(c.valor))) throw mal('Elegí de dónde llegó'); valor = String(c.valor); }
    else { valor = ent(c.valor, f.texto, 1, 2147483647); const t = c.campo === 'tratamientoId' ? 'tratamientos' : 'odontologos'; if (!await existe(`SELECT 1 FROM ${t} WHERE id=$1 AND clinica_id=$2`, [valor, cid])) throw mal(`${f.texto}: no encontrado`); }
    condiciones.push({ campo: c.campo, op: c.op, valor });
  }
  const p = d.parametros && typeof d.parametros === 'object' && !Array.isArray(d.parametros) ? d.parametros : {}; let parametros;
  const vars = (t) => { for (const m of t.matchAll(/\{([^{}]*)\}/g)) if (!a.vars.includes(m[1])) throw mal(`«{${m[1]}}» no se puede usar acá. Podés usar: ${a.vars.map((x) => `{${x}}`).join(', ')}`); return t; };
  const usuario = async (v) => { const id = ent(v, 'La persona', 1, 2147483647); if (!await existe('SELECT 1 FROM usuarios WHERE id=$1 AND clinica_id=$2 AND activo AND eliminado_en IS NULL', [id, cid])) throw mal('Esa persona no está activa en la clínica'); return id; };
  if (d.accion === 'tarea') { if (p.prioridad && !['baja', 'media', 'alta'].includes(p.prioridad)) throw mal('Prioridad no válida'); parametros = { titulo: vars(txt(p.titulo, 'el título de la tarea', 150, true)), descripcion: vars(txt(p.descripcion, 'El detalle', 1000)), asignadoA: p.asignadoA ? await usuario(p.asignadoA) : null, plazo: ent(p.plazo ?? 0, 'El plazo', 0, 90), prioridad: p.prioridad || 'media' }; }
  else if (d.accion === 'aviso') {
    if (!['usuario', 'rol'].includes(p.a)) throw mal('Elegí a quién avisar'); const rolId = p.a === 'rol' ? ent(p.rolId, 'El rol', 1, 2147483647) : null; if (rolId && !await existe('SELECT 1 FROM roles WHERE id=$1 AND clinica_id=$2', [rolId, cid])) throw mal('Ese rol no es de la clínica');
    parametros = { titulo: vars(txt(p.titulo, 'el título del aviso', 120, true)), mensaje: vars(txt(p.mensaje, 'El mensaje', 400)), a: p.a, rolId, usuarioId: p.a === 'usuario' ? await usuario(p.usuarioId) : null };
  } else if (d.accion === 'correo') {
    if (!a.vars.includes('paciente') || d.activador === 'laboratorio_atrasado') throw mal('Con este disparador no hay un paciente a quien escribirle'); parametros = { asunto: vars(txt(p.asunto, 'el asunto', 120, true)), texto: vars(txt(p.texto, 'el texto del correo', 2000, true)) };
  } else throw mal('Elegí qué tiene que hacer');
  const h = d.horario && typeof d.horario === 'object' ? d.horario : {}; const lista = h.dias === undefined ? [1, 2, 3, 4, 5, 6] : h.dias; if (!Array.isArray(lista) || !lista.length || lista.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw mal('Elegí al menos un día');
  const desde = ent(h.desde ?? 8, 'La hora de inicio', 0, 23); const hasta = ent(h.hasta ?? 20, 'La hora de fin', 1, 24); if (desde >= hasta) throw mal('El horario tiene que terminar después de empezar');
  return { nombre, activador: d.activador, dias, condiciones, accion: d.accion, parametros, horario: { dias: [...new Set(lista)].sort(), desde, hasta } };
}

// ---------- Decidir y escribir
function cumple(condiciones, x) {
  return condiciones.every((c) => { const v = x[c.campo]; const nada = v === null || v === undefined; if (c.op === 'no_es') return nada || String(v) !== String(c.valor); if (nada) return false; if (c.op === 'desde') return Number(v) >= c.valor; if (c.op === 'hasta') return Number(v) <= c.valor; return String(v) === String(c.valor); });
}
const mostrar = (k, v) => (v === null || v === undefined || v === '' ? { tratamiento: 'su atención', profesional: 'sin profesional', interes: 'sin detalle' }[k] || '' : k === 'monto' ? `Gs. ${Math.round(v).toLocaleString('es-PY')}` : k === 'origen' ? ORIGENES[v] || v : String(v));
const escribir = (plantilla, x, max) => String(plantilla || '').replace(/\{([a-z]+)\}/g, (_m, k) => mostrar(k, x[k])).slice(0, max);
function enHorario(h, ahora = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: TZ(), weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(ahora).map((x) => [x.type, x.value])); const dia = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday); const hora = Number(p.hour);
  return h.dias.includes(dia) && hora >= h.desde && hora < h.hasta;
}
async function hechos(cid, regla, desde, sinAnotar) {
  const a = ACTIVADORES[regla.activador]; const piso = a.porDia ? "date_trunc('day', $4::timestamptz AT TIME ZONE $2) AT TIME ZONE $2" : '$4::timestamptz';
  const r = await query(`SELECT * FROM (${a.sql}) e WHERE e.momento + make_interval(days => $3::int) >= ${piso} AND e.momento + make_interval(days => $3::int) <= now() ${sinAnotar ? 'AND NOT EXISTS (SELECT 1 FROM automatizacion_ejecuciones x WHERE x.automatizacion_id=$5 AND x.clave=e.clave)' : ''} ORDER BY e.momento DESC`, [cid, TZ(), regla.dias, desde, ...(sinAnotar ? [regla.id] : [])]);
  return r.rows.filter((x) => cumple(regla.condiciones, x));
}

// ---------- Acciones. Devuelven { texto } si se hizo, { omitida } si no correspondía; lanzan si falló.
const HACER = {
  async tarea(cid, r, e) {
    const p = r.parametros; const activo = p.asignadoA && await existe('SELECT 1 FROM usuarios WHERE id=$1 AND clinica_id=$2 AND activo AND eliminado_en IS NULL', [p.asignadoA, cid]);
    const titulo = escribir(p.titulo, e.datos, 200);
    await query("INSERT INTO tareas (clinica_id, titulo, descripcion, paciente_id, asignado_a, creado_por, vencimiento, prioridad, estado) VALUES ($1,$2,$3,$4,$5,$6,$7::date + $8::int,$9,'pendiente')", [cid, titulo, [escribir(p.descripcion, e.datos, 1500), `Creada por la regla «${r.nombre}».`].filter(Boolean).join('\n'), e.paciente_id, activo ? p.asignadoA : null, r.creado_por, hoyIso(), p.plazo, p.prioridad]);
    return { texto: `Tarea: ${titulo}${p.asignadoA && !activo ? ' (sin asignar: esa persona ya no está activa)' : ''}` };
  },
  async aviso(cid, r, e) {
    const p = r.parametros; const us = (await query(`SELECT id, nombre FROM usuarios WHERE clinica_id=$1 AND activo AND eliminado_en IS NULL AND ${p.a === 'rol' ? 'rol_id' : 'id'}=$2`, [cid, p.a === 'rol' ? p.rolId : p.usuarioId])).rows; if (!us.length) return { omitida: 'No hay nadie activo a quien avisar' };
    const titulo = escribir(p.titulo, e.datos, 150); const n = require('../notificaciones/notificaciones.service');
    for (const u of us) await n.notificar(cid, u.id, { tipo: 'automatizacion', titulo, mensaje: escribir(p.mensaje, e.datos, 500), entidad: e.paciente_id ? 'paciente' : null, entidadId: e.paciente_id, ruta: e.paciente_id ? `paciente/${e.paciente_id}` : r.activador === 'stock_bajo' ? 'inventario' : r.activador === 'interesado_nuevo' ? 'interesados' : null });
    return { texto: `Aviso a ${us.length === 1 ? us[0].nombre : `${us.length} personas`}: ${titulo}` };
  },
  async correo(cid, r, e) {
    if (!correo.configurado()) throw new Error('El correo no está configurado en el servidor');
    const p = (await query('SELECT email, acepta_recordatorios AS acepta, activo FROM pacientes WHERE id=$1 AND clinica_id=$2', [e.paciente_id, cid])).rows[0]; if (!p || !p.activo) return { omitida: 'El paciente ya no está activo' }; if (!p.email) return { omitida: 'El paciente no tiene correo cargado' }; if (p.acepta === false) return { omitida: 'El paciente pidió no recibir mensajes' };
    const c = (await query('SELECT nombre FROM clinicas WHERE id=$1', [cid])).rows[0]; const asunto = escribir(r.parametros.asunto, e.datos, 150); const texto = escribir(r.parametros.texto, e.datos, 3000);
    try { await correo.enviar({ para: p.email, asunto, texto: `${texto}\n\n${c.nombre}`, htmlCuerpo: correo.html(asunto, texto.split(/\n+/).map((l) => `<p>${correo.esc(l)}</p>`), c.nombre) }); } catch (er) { if (er.codigo === 'CORREO_DEMO') return { omitida: 'Correo de demostración: no se envía' }; throw er; }
    return { texto: `Correo a ${p.email}: ${asunto}` };
  },
};

async function ejecutar(r, id) {
  // Tomarla es atómico: aunque corran dos servidores, uno solo la hace.
  const e = (await query("UPDATE automatizacion_ejecuciones SET estado='en_curso', intentos=intentos+1, proximo_intento=now() + interval '30 minutes' WHERE id=$1 AND estado='pendiente' RETURNING *", [id])).rows[0]; if (!e) return null;
  const cerrar = (estado, resultado, espera) => query(`UPDATE automatizacion_ejecuciones SET estado=$2::varchar, resultado=$3, terminado_en=CASE WHEN $2::varchar='pendiente' THEN NULL ELSE now() END, proximo_intento=now() + make_interval(mins => $4::int) WHERE id=$1`, [id, estado, String(resultado).slice(0, 300), espera || 0]);
  try {
    // La tarea y su anotación se guardan juntas o no se guarda ninguna.
    const hacer = async () => { const s = await HACER[r.accion](r.clinica_id, r, e); await cerrar(s.omitida ? 'omitida' : 'hecha', s.omitida || s.texto); return s.omitida ? 'omitida' : 'hecha'; };
    return await (r.accion === 'correo' ? hacer() : conCandado(`automatizacion:${id}`, hacer));
  } catch (er) {
    console.error('[automatizaciones]', er.message); const n = ESPERAS[e.intentos - 1]; await cerrar(n ? 'pendiente' : 'fallida', er.codigo || /no está configurado/.test(er.message) ? er.message : 'No se pudo completar. Se puede reintentar.', n); return n ? 'reintento' : 'fallida';
  }
}

async function procesar({ clinicaId } = {}) {
  const out = { reglas: 0, hechas: 0, omitidas: 0, fallidas: 0 };
  // Lo que quedó a medias (se apagó el servidor): no se repite solo, porque no se sabe si salió.
  await query("UPDATE automatizacion_ejecuciones SET estado='fallida', terminado_en=now(), resultado='Quedó a medias al reiniciarse el servidor. Fijate si se hizo antes de reintentar.' WHERE estado='en_curso' AND proximo_intento < now()");
  const reglas = (await query('SELECT a.*, c.plan, c.modulos_extra, c.modulos_quitar FROM automatizaciones a JOIN clinicas c ON c.id=a.clinica_id AND c.activa WHERE a.activa AND a.eliminada_en IS NULL AND ($1::int IS NULL OR a.clinica_id=$1) ORDER BY a.id', [clinicaId || null])).rows;
  for (const r of reglas) {
    if (!modulosHabilitados(r).has('automatizaciones') || !enHorario(r.horario)) continue; out.reglas += 1;
    try {
      const piso = new Date(Math.max(new Date(r.desde).getTime(), Date.now() - VENTANA * 86400000)); const nuevos = await hechos(r.clinica_id, r, piso, true);
      const van = (await query("SELECT count(*)::int n FROM automatizacion_ejecuciones WHERE automatizacion_id=$1 AND creado_en > now() - interval '24 hours'", [r.id])).rows[0].n;
      if (van + nuevos.length > TOPE) {
        const por = `Se frenó sola: iba a hacer ${van + nuevos.length} acciones en 24 horas (el máximo es ${TOPE}). Revisá sus condiciones.`; await query('UPDATE automatizaciones SET activa=false, frenada=$2 WHERE id=$1', [r.id, por]);
        await require('../mensajes/mensajes.service').avisar(r.clinica_id, ['automatizaciones.manage'], { titulo: `La regla «${r.nombre}» se frenó`, mensaje: por, ruta: 'automatizaciones' }); continue;
      }
      for (const x of nuevos.reverse()) { const { clave, momento: _m, paciente_id: pid, ...datos } = x; await query('INSERT INTO automatizacion_ejecuciones (clinica_id, automatizacion_id, clave, paciente_id, datos) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [r.clinica_id, r.id, clave, pid, JSON.stringify(datos)]); }
      for (const p of (await query("SELECT id FROM automatizacion_ejecuciones WHERE automatizacion_id=$1 AND estado='pendiente' AND proximo_intento <= now() ORDER BY id LIMIT $2", [r.id, TOPE])).rows) { const s = await ejecutar(r, p.id); if (s === 'hecha') out.hechas += 1; else if (s === 'omitida') out.omitidas += 1; else if (s === 'fallida') out.fallidas += 1; }
    } catch (e) { out.fallidas += 1; console.error(`[automatizaciones] regla ${r.id}:`, e.message); }
  }
  return out;
}

// ---------- Pantalla
const salida = (r) => ({ id: r.id, nombre: r.nombre, activador: r.activador, dias: r.dias, condiciones: r.condiciones, accion: r.accion, parametros: r.parametros, horario: r.horario, activa: r.activa, frenada: r.frenada, desde: r.desde, hechas: r.hechas, fallidas: r.fallidas, ultima: r.ultima });
async function listar(cid) {
  const [reglas, us, roles, tr, od] = await Promise.all([
    query(`SELECT a.*, x.hechas, x.fallidas, x.ultima FROM automatizaciones a LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE estado='hecha' AND creado_en > now() - interval '30 days')::int hechas, count(*) FILTER (WHERE estado='fallida' AND creado_en > now() - interval '30 days')::int fallidas, max(terminado_en) FILTER (WHERE estado='hecha') ultima FROM automatizacion_ejecuciones WHERE automatizacion_id=a.id) x ON true WHERE a.clinica_id=$1 AND a.eliminada_en IS NULL ORDER BY a.activa DESC, a.nombre`, [cid]),
    query('SELECT id, nombre FROM usuarios WHERE clinica_id=$1 AND activo AND eliminado_en IS NULL ORDER BY nombre', [cid]), query('SELECT id, nombre FROM roles WHERE clinica_id=$1 ORDER BY nombre', [cid]),
    query('SELECT id, nombre FROM tratamientos WHERE clinica_id=$1 AND activo ORDER BY nombre', [cid]), query('SELECT id, nombre FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY nombre', [cid])]);
  return { reglas: reglas.rows.map(salida), activadores: Object.fromEntries(Object.entries(ACTIVADORES).map(([k, { sql: _s, porDia: _p, ...a }]) => [k, a])), campos: CAMPOS, origenes: ORIGENES, usuarios: us.rows, roles: roles.rows, tratamientos: tr.rows, odontologos: od.rows, correo: correo.configurado() };
}
const idDe = (v) => ent(v, 'La regla', 1, 2147483647);
async function buscar(cid, id) { const r = (await query('SELECT * FROM automatizaciones WHERE id=$1 AND clinica_id=$2 AND eliminada_en IS NULL', [idDe(id), cid])).rows[0]; if (!r) throw new ApiError(404, 'Regla no encontrada'); return r; }
async function crear(cid, d, u) {
  const v = await validar(cid, d);
  return conCandado(`automatizaciones:${cid}`, async () => {
    if ((await query('SELECT count(*)::int n FROM automatizaciones WHERE clinica_id=$1 AND eliminada_en IS NULL', [cid])).rows[0].n >= 50) throw new ApiError(409, 'Hasta 50 reglas por clínica: eliminá las que no uses');
    const r = (await query('INSERT INTO automatizaciones (clinica_id, nombre, activador, dias, condiciones, accion, parametros, horario, activa, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *', [cid, v.nombre, v.activador, v.dias, JSON.stringify(v.condiciones), v.accion, JSON.stringify(v.parametros), JSON.stringify(v.horario), d.activa === true, u.id])).rows[0];
    await auditar(cid, u, 'crear_automatizacion', r.id, { ...v, activa: r.activa }); return salida(r);
  });
}
async function actualizar(cid, id, d, u) {
  const v = await validar(cid, d); const a = await buscar(cid, id);
  const r = (await query('UPDATE automatizaciones SET nombre=$2, activador=$3::varchar, dias=$4::int, condiciones=$5::jsonb, accion=$6, parametros=$7, horario=$8, actualizado_en=now(), desde=CASE WHEN activador<>$3::varchar OR dias<>$4::int OR condiciones<>$5::jsonb THEN now() ELSE desde END WHERE id=$1 RETURNING *', [a.id, v.nombre, v.activador, v.dias, JSON.stringify(v.condiciones), v.accion, JSON.stringify(v.parametros), JSON.stringify(v.horario)])).rows[0];
  await auditar(cid, u, 'editar_automatizacion', a.id, { antes: { nombre: a.nombre, activador: a.activador, dias: a.dias, condiciones: a.condiciones, accion: a.accion, parametros: a.parametros, horario: a.horario }, despues: v }); return salida(r);
}
async function activar(cid, id, d, u) {
  if (typeof d.activa !== 'boolean') throw mal('Falta indicar si se enciende o se apaga'); const a = await buscar(cid, id); if (a.activa === d.activa) return salida(a);
  if (d.activa) await validar(cid, a);
  const r = (await query('UPDATE automatizaciones SET activa=$2::boolean, frenada=NULL, desde=CASE WHEN $2::boolean THEN now() ELSE desde END, actualizado_en=now() WHERE id=$1 RETURNING *', [a.id, d.activa])).rows[0];
  if (!d.activa) await query("UPDATE automatizacion_ejecuciones SET estado='omitida', terminado_en=now(), resultado='La regla se apagó antes de hacerlo' WHERE automatizacion_id=$1 AND estado='pendiente'", [a.id]);
  await auditar(cid, u, d.activa ? 'encender_automatizacion' : 'apagar_automatizacion', a.id, { nombre: a.nombre }); return salida(r);
}
async function eliminar(cid, id, u) { const a = await buscar(cid, id); await query('UPDATE automatizaciones SET activa=false, eliminada_en=now() WHERE id=$1', [a.id]); await query("UPDATE automatizacion_ejecuciones SET estado='omitida', terminado_en=now(), resultado='La regla se eliminó antes de hacerlo' WHERE automatizacion_id=$1 AND estado='pendiente'", [a.id]); await auditar(cid, u, 'eliminar_automatizacion', a.id, { nombre: a.nombre }); return { ok: true }; }
// Qué habría hecho en los últimos 30 días. No hace nada.
async function vistaPrevia(cid, d) {
  const v = await validar(cid, d); const x = await hechos(cid, v, new Date(Date.now() - 30 * 86400000), false); const p = v.parametros;
  return { total: x.length, tope: TOPE, ejemplos: x.slice(0, 8).map((e) => ({ de: e.paciente || e.nombre || e.insumo, texto: escribir(p.titulo || p.asunto, e, 200), detalle: escribir(p.descripcion || p.mensaje || p.texto, e, 300) })) };
}
async function historial(cid, q) {
  const f = ['e.clinica_id=$1']; const v = [cid]; if (q.reglaId) { v.push(idDe(q.reglaId)); f.push(`e.automatizacion_id=$${v.length}`); } if (q.estado) { if (!['pendiente', 'hecha', 'omitida', 'fallida'].includes(q.estado)) throw mal('Estado no válido'); v.push(q.estado); f.push(`e.estado=$${v.length}`); }
  const pag = ent(q.pagina ?? 1, 'La página', 1, 100000); const r = await query(`SELECT e.id, e.estado, e.intentos, e.resultado, e.proximo_intento AS "proximoIntento", COALESCE(e.terminado_en, e.creado_en) AS cuando, e.paciente_id AS "pacienteId", COALESCE(e.datos->>'paciente', e.datos->>'nombre', e.datos->>'insumo') AS de, a.nombre AS regla, a.eliminada_en IS NOT NULL AS eliminada, count(*) OVER()::int AS total
    FROM automatizacion_ejecuciones e JOIN automatizaciones a ON a.id=e.automatizacion_id WHERE ${f.join(' AND ')} ORDER BY e.id DESC LIMIT 50 OFFSET ${(pag - 1) * 50}`, v);
  return { total: r.rows[0] ? r.rows[0].total : 0, pagina: pag, porPagina: 50, items: r.rows.map(({ total: _t, ...x }) => x) };
}
async function reintentar(cid, id, u) {
  const e = (await query("SELECT e.id, a.id AS regla FROM automatizacion_ejecuciones e JOIN automatizaciones a ON a.id=e.automatizacion_id AND a.eliminada_en IS NULL WHERE e.id=$1 AND e.clinica_id=$2", [idDe(id), cid])).rows[0]; if (!e) throw new ApiError(404, 'No encontrado');
  if (!(await query("UPDATE automatizacion_ejecuciones SET estado='pendiente', intentos=0, proximo_intento=now(), terminado_en=NULL WHERE id=$1 AND estado='fallida' RETURNING id", [e.id])).rowCount) throw new ApiError(409, 'Solo se reintenta lo que falló');
  await auditar(cid, u, 'reintentar_automatizacion', e.regla, { ejecucion: e.id }); const estado = await ejecutar(await buscar(cid, e.regla), e.id); return { estado, resultado: (await query('SELECT resultado FROM automatizacion_ejecuciones WHERE id=$1', [e.id])).rows[0].resultado };
}
module.exports = { listar, crear, actualizar, activar, eliminar, vistaPrevia, historial, reintentar, procesar, _: { cumple, enHorario, escribir } };
