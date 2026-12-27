/* Interesados: quien preguntó y todavía no es paciente.
   Entran a mano, desde una consulta de la página web (solos) o desde una conversación de WhatsApp (con un toque).
   Un teléfono no se repite entre los abiertos, y si ya es paciente se avisa en lugar de duplicarlo. */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso, verificarReferencia } = require('../../utils/recurso');
const { enlaceWhatsapp, normalizarTelefonoPy } = require('../../utils/mensajes');
const { str } = require('../../utils/texto');
const auditoria = require('../../utils/auditoria');
const pacientes = require('../pacientes/pacientes.service');

const ABIERTAS = ['nuevo', 'contactado', 'decidiendo'];
const ETAPA = { nuevo: 'Nuevo', contactado: 'Contactado', decidiendo: 'Lo está pensando', paciente: 'Es paciente', perdido: 'No siguió' };
const ORIGENES = ['pagina_web', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'google', 'recomendacion_paciente', 'recomendacion_profesional', 'cartel', 'paso_por_la_zona', 'campana', 'seguro_convenio', 'otro'];
const ult9 = (t) => String(t || '').replace(/\D/g, '').slice(-9);
const DIG = (c) => `right(regexp_replace(COALESCE(${c},''),'\\D','','g'),9)`;
const txt = (v, n) => str(v).replace(/\s+/g, ' ').trim().slice(0, n) || null;
const ent = (v, que) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, `${que} inválido`); return n; };
const fecha = (v) => { if (v === null || v === undefined || v === '') return null; if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T12:00:00Z`)) || new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) !== v) throw new ApiError(400, 'La fecha es inválida'); return v; };
const anotar = (id, tipo, texto, u) => query('INSERT INTO interesado_actividad (interesado_id, tipo, texto, usuario_id) VALUES ($1,$2,$3,$4)', [id, tipo, texto.slice(0, 1000), u ? u.id : null]);
const auditar = (cid, u, accion, id, detalle) => auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo: 'interesados', entidadId: id, detalle });

const pacientePor = async (cid, tel) => (ult9(tel).length < 7 ? null : (await query(`SELECT id, nombre || ' ' || apellido AS nombre FROM pacientes WHERE clinica_id=$1 AND activo AND (${DIG('telefono')}=$2 OR ${DIG('whatsapp')}=$2) ORDER BY id LIMIT 1`, [cid, ult9(tel)])).rows[0] || null);
const abiertoPor = async (cid, tel, menos = 0) => (ult9(tel).length < 7 ? null : (await query(`SELECT id, nombre FROM interesados WHERE clinica_id=$1 AND etapa = ANY($2) AND ${DIG('telefono')}=$3 AND id<>$4 LIMIT 1`, [cid, ABIERTAS, ult9(tel), menos])).rows[0] || null);

async function leer(cid, d) {
  const out = {};
  if (d.nombre !== undefined) { out.nombre = txt(d.nombre, 200); if (!out.nombre) throw new ApiError(400, 'Escribí el nombre'); }
  if (d.telefono !== undefined) { out.telefono = txt(d.telefono, 40); if (out.telefono && ult9(out.telefono).length < 6) throw new ApiError(400, 'El teléfono no es válido'); }
  if (d.email !== undefined) { out.email = txt(d.email, 150); if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new ApiError(400, 'El correo no es válido'); }
  if (d.origen !== undefined) { if (!ORIGENES.includes(d.origen)) throw new ApiError(400, 'Origen inválido'); out.origen = d.origen; }
  if (d.interes !== undefined) out.interes = txt(d.interes, 200);
  if (d.tratamientoId !== undefined) { out.tratamiento_id = d.tratamientoId ? ent(d.tratamientoId, 'Tratamiento') : null; if (out.tratamiento_id) await verificarReferencia(cid, 'tratamientos', out.tratamiento_id, 'Tratamiento'); }
  if (d.responsableId !== undefined) { out.responsable_id = d.responsableId ? ent(d.responsableId, 'Responsable') : null; if (out.responsable_id) await verificarReferencia(cid, 'usuarios', out.responsable_id, 'Responsable'); }
  if (d.proximaFecha !== undefined) { out.proxima_fecha = fecha(d.proximaFecha); out.avisado_en = null; }
  if (d.proximaAccion !== undefined) out.proxima_accion = txt(d.proximaAccion, 200);
  return out;
}
async function insertar(cid, o, u) {
  const c = Object.keys(o); const r = await query(`INSERT INTO interesados (clinica_id, creado_por, ${c.join(', ')}) VALUES ($1,$2,${c.map((_, i) => `$${i + 3}`).join(',')}) RETURNING id`, [cid, u ? u.id : null, ...c.map((k) => o[k])]);
  return r.rows[0].id;
}
async function crear(cid, d, u) {
  const o = await leer(cid, { origen: 'otro', ...d, nombre: d.nombre || '' });
  if (!o.telefono && !o.email) throw new ApiError(400, 'Cargá un teléfono o un correo: si no, no hay cómo contactarlo');
  if (d.conversacionId) { const v = (await query('SELECT id FROM wa_conversaciones WHERE clinica_id=$1 AND id=$2', [cid, ent(d.conversacionId, 'Conversación')])).rows[0]; if (!v) throw new ApiError(400, 'La conversación no es de esta clínica'); o.conversacion_id = v.id; }
  return conCandado(`interesado:${cid}:${ult9(o.telefono) || o.email}`, async () => {
    const p = await pacientePor(cid, o.telefono); if (p && d.igual !== true) throw new ApiError(409, `Ese teléfono es de ${p.nombre}, que ya es paciente.`, { codigo: 'YA_PACIENTE', pacienteId: p.id });
    const y = await abiertoPor(cid, o.telefono); if (y) throw new ApiError(409, `Ese teléfono ya está cargado: ${y.nombre}.`, { codigo: 'YA_CARGADO', interesadoId: y.id });
    const id = await insertar(cid, o, u); const n = txt(d.nota, 1000); if (n) await anotar(id, 'nota', n, u);
    await auditar(cid, u, 'crear_interesado', id, { origen: o.origen }); return obtener(cid, id);
  });
}
// Consulta de la página web: entra sola si no es paciente. Si ya estaba, se suma a su historia. Nunca frena la consulta.
async function desdeWeb(cid, s) {
  try {
    if (await pacientePor(cid, s.telefono)) return null;
    return await conCandado(`interesado:${cid}:${ult9(s.telefono) || s.email}`, async () => {
      const y = await abiertoPor(cid, s.telefono); if (y) { await anotar(y.id, 'web', `Volvió a escribir desde la página: ${s.mensaje}`); return y.id; }
      const id = await insertar(cid, { nombre: s.nombre, telefono: txt(s.telefono, 40), email: s.email || null, origen: 'pagina_web', interes: txt(s.mensaje, 200), solicitud_id: s.id }); await anotar(id, 'web', `Escribió desde la página: ${s.mensaje}`); return id;
    });
  } catch (e) { console.error('[interesados] consulta web:', e.message); return null; }
}

const COLS = `i.id, i.nombre, i.telefono, i.email, i.origen, i.interes, i.tratamiento_id AS "tratamientoId", t.nombre AS tratamiento, i.etapa, i.motivo_perdido AS "motivoPerdido", i.responsable_id AS "responsableId", u.nombre AS responsable,
  i.proxima_fecha::text AS "proximaFecha", i.proxima_accion AS "proximaAccion", i.paciente_id AS "pacienteId", i.conversacion_id AS "conversacionId", i.creado_en AS "creadoEn", i.etapa_en AS "etapaEn"`;
const DESDE = 'FROM interesados i LEFT JOIN tratamientos t ON t.id=i.tratamiento_id LEFT JOIN usuarios u ON u.id=i.responsable_id';
async function obtener(cid, id) {
  const x = (await query(`SELECT ${COLS} ${DESDE} WHERE i.clinica_id=$1 AND i.id=$2`, [cid, ent(id, 'Interesado')])).rows[0]; if (!x) throw new ApiError(404, 'Interesado no encontrado');
  x.actividad = (await query('SELECT a.id, a.tipo, a.texto, a.creado_en AS "creadoEn", u.nombre AS usuario FROM interesado_actividad a LEFT JOIN usuarios u ON u.id=a.usuario_id WHERE a.interesado_id=$1 ORDER BY a.creado_en DESC, a.id DESC', [x.id])).rows;
  x.yaPaciente = ABIERTAS.includes(x.etapa) ? await pacientePor(cid, x.telefono) : null;
  x.etapas = ETAPA;
  x.whatsapp = normalizarTelefonoPy(x.telefono) ? enlaceWhatsapp(x.telefono, `Hola ${x.nombre.split(' ')[0]}, te escribimos por tu consulta. ¿En qué podemos ayudarte?`) : null;
  return x;
}
async function listar(cid, q = {}) {
  const p = [cid]; const c = [];
  if (q.responsableId) { p.push(ent(q.responsableId, 'Responsable')); c.push(`i.responsable_id=$${p.length}`); }
  if (q.origen) { if (!ORIGENES.includes(q.origen)) throw new ApiError(400, 'Origen inválido'); p.push(q.origen); c.push(`i.origen=$${p.length}`); }
  // Los terminados, solo los de los últimos 60 días: el resto queda en los números y se encuentra buscando.
  const t = txt(q.texto, 80); if (t) { p.push(require('../../utils/nombres').palabras(t), `%${t.toLowerCase()}%`); c.push(`(${require('../../utils/nombres').claveSql('i.nombre')} LIKE ALL($${p.length - 1}::text[]) OR lower(COALESCE(i.interes,'')) LIKE $${p.length} OR i.telefono LIKE $${p.length})`); } else c.push(`(i.etapa IN ('nuevo','contactado','decidiendo') OR i.etapa_en > now() - interval '60 days')`);
  const items = (await query(`SELECT ${COLS} ${DESDE} WHERE i.clinica_id=$1 AND ${c.join(' AND ')} ORDER BY i.proxima_fecha NULLS LAST, i.creado_en DESC`, p)).rows;
  const hoy = hoyIso(); for (const x of items) x.atrasado = !!(x.proximaFecha && x.proximaFecha < hoy && ABIERTAS.includes(x.etapa));
  return { items, etapas: ETAPA, origenes: ORIGENES };
}
async function actualizar(cid, id, d, u) {
  const n = ent(id, 'Interesado'); const o = await leer(cid, d); if (!Object.keys(o).length) return obtener(cid, n);
  return conCandado(`interesado:id:${n}`, async () => {
    if (o.telefono) { const y = await abiertoPor(cid, o.telefono, n); if (y) throw new ApiError(409, `Ese teléfono ya está cargado: ${y.nombre}.`, { codigo: 'YA_CARGADO', interesadoId: y.id }); }
    const c = Object.keys(o); const r = await query(`UPDATE interesados SET ${c.map((k, i) => `${k}=$${i + 3}`).join(', ')} WHERE clinica_id=$1 AND id=$2`, [cid, n, ...c.map((k) => o[k])]); if (!r.rowCount) throw new ApiError(404, 'Interesado no encontrado');
    await auditar(cid, u, 'editar_interesado', n, { campos: c }); return obtener(cid, n);
  });
}
async function nota(cid, id, d, u) {
  const x = await obtener(cid, id); const t = txt(d.texto, 1000); if (!t) throw new ApiError(400, 'Escribí la nota'); await anotar(x.id, 'nota', t, u);
  if (x.etapa === 'nuevo' && d.contactado === true) return cambiarEtapa(cid, x.id, { etapa: 'contactado' }, u); return obtener(cid, x.id);
}
async function cambiarEtapa(cid, id, d, u) {
  if (!ETAPA[d.etapa]) throw new ApiError(400, 'Etapa inválida'); if (d.etapa === 'paciente') throw new ApiError(400, 'Para que sea paciente usá «Ya es paciente»: crea o vincula su ficha');
  const motivo = txt(d.motivo, 200); if (d.etapa === 'perdido' && !motivo) throw new ApiError(400, 'Escribí por qué no siguió');
  return conCandado(`interesado:id:${ent(id, 'Interesado')}`, async () => {
    const x = await obtener(cid, id); if (x.etapa === d.etapa) return x; if (x.etapa === 'paciente') throw new ApiError(409, 'Ya es paciente');
    if (ABIERTAS.includes(d.etapa) && !ABIERTAS.includes(x.etapa)) { const y = await abiertoPor(cid, x.telefono, x.id); if (y) throw new ApiError(409, `Ese teléfono ya está cargado: ${y.nombre}.`); }
    await query(`UPDATE interesados SET etapa=$3, etapa_en=now(), motivo_perdido=$4${d.etapa === 'perdido' ? ', proxima_fecha=NULL, proxima_accion=NULL' : ''} WHERE clinica_id=$1 AND id=$2`, [cid, x.id, d.etapa, d.etapa === 'perdido' ? motivo : null]);
    await anotar(x.id, 'etapa', `${ETAPA[x.etapa]} → ${ETAPA[d.etapa]}${motivo && d.etapa === 'perdido' ? `: ${motivo}` : ''}`, u); await auditar(cid, u, 'etapa_interesado', x.id, { de: x.etapa, a: d.etapa }); return obtener(cid, x.id);
  });
}
// Se hizo paciente: con { pacienteId } se vincula una ficha que ya existe; si no, se crea con los datos del formulario.
async function convertir(cid, id, d, u) {
  return conCandado(`interesado:id:${ent(id, 'Interesado')}`, async () => {
    const x = await obtener(cid, id); if (x.etapa === 'paciente') throw new ApiError(409, 'Ya es paciente');
    let pid;
    if (d.pacienteId) { pid = ent(d.pacienteId, 'Paciente'); await verificarReferencia(cid, 'pacientes', pid, 'Paciente'); } else {
      const nombre = txt(d.nombre, 100); const apellido = txt(d.apellido, 100); if (!nombre || !apellido) throw new ApiError(400, 'Escribí el nombre y el apellido');
      if (x.yaPaciente && d.igual !== true) throw new ApiError(409, `Hay una ficha con ese teléfono: ${x.yaPaciente.nombre}. Vinculala, o creá otra si es un familiar.`, { codigo: 'YA_PACIENTE', pacienteId: x.yaPaciente.id });
      pid = (await pacientes.crear(cid, { nombre, apellido, ci: txt(d.ci, 30) || undefined, telefono: x.telefono || undefined, whatsapp: x.telefono || undefined, email: x.email || undefined, fuenteReferencia: x.origen }, u)).id;
    }
    await query("UPDATE interesados SET etapa='paciente', etapa_en=now(), paciente_id=$3, motivo_perdido=NULL, proxima_fecha=NULL, proxima_accion=NULL WHERE clinica_id=$1 AND id=$2", [cid, x.id, pid]);
    if (x.conversacionId) await query('UPDATE wa_conversaciones SET paciente_id=$3 WHERE clinica_id=$1 AND id=$2 AND paciente_id IS NULL', [cid, x.conversacionId, pid]);
    await anotar(x.id, 'etapa', `${ETAPA[x.etapa]} → ${ETAPA.paciente}`, u); await auditar(cid, u, 'convertir_interesado', x.id, { pacienteId: pid, fichaNueva: !d.pacienteId }); return obtener(cid, x.id);
  });
}
async function eliminar(cid, id, u) {
  const r = await query('DELETE FROM interesados WHERE clinica_id=$1 AND id=$2 RETURNING origen, etapa', [cid, ent(id, 'Interesado')]); if (!r.rowCount) throw new ApiError(404, 'Interesado no encontrado'); await auditar(cid, u, 'eliminar_interesado', Number(id), r.rows[0]); return { ok: true };
}
// De dónde vienen los que terminan siendo pacientes, y cuánto pagaron desde entonces.
async function numeros(cid, q = {}) {
  const meses = [3, 6, 12].includes(Number(q.meses)) ? Number(q.meses) : 6;
  const o = (await query(`SELECT i.origen, count(*)::int AS total, count(*) FILTER (WHERE i.etapa='paciente')::int AS pacientes, count(*) FILTER (WHERE i.etapa='perdido')::int AS perdidos,
        COALESCE(sum((SELECT sum(g.monto) FROM pagos g WHERE g.paciente_id=i.paciente_id AND g.clinica_id=i.clinica_id AND g.estado='pagado' AND g.fecha >= i.creado_en)) FILTER (WHERE i.etapa='paciente'),0)::float AS cobrado,
        avg(extract(epoch FROM i.etapa_en - i.creado_en)/86400) FILTER (WHERE i.etapa='paciente')::float AS dias
      FROM interesados i WHERE i.clinica_id=$1 AND i.creado_en >= now() - ($2 || ' months')::interval GROUP BY 1 ORDER BY 2 DESC`, [cid, meses])).rows;
  const m = (await query("SELECT motivo_perdido AS motivo, count(*)::int AS n FROM interesados WHERE clinica_id=$1 AND etapa='perdido' AND creado_en >= now() - ($2 || ' months')::interval GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10", [cid, meses])).rows;
  return { meses, origenes: o.map((x) => ({ ...x, porcentaje: x.total ? Math.round((x.pacientes / x.total) * 100) : null, dias: x.dias === null ? null : Math.round(x.dias) })), motivos: m };
}
// El día que toca hacer algo se avisa una vez al responsable (o a quien maneja interesados).
async function avisarProximos() {
  const r = await query(`SELECT i.id, i.clinica_id, i.nombre, i.proxima_accion, i.responsable_id FROM interesados i JOIN clinicas c ON c.id=i.clinica_id AND c.activa WHERE i.etapa = ANY($1) AND i.proxima_fecha <= $2::date AND i.avisado_en IS NULL ORDER BY i.id LIMIT 500`, [ABIERTAS, hoyIso()]);
  let avisados = 0;
  for (const x of r.rows) {
    if (!(await query('UPDATE interesados SET avisado_en=now() WHERE id=$1 AND avisado_en IS NULL', [x.id])).rowCount) continue;
    const a = { titulo: `Hoy toca: ${x.nombre}`, mensaje: x.proxima_accion || 'Volver a contactar', ruta: 'interesados', entidad: 'interesado', entidadId: x.id };
    const activo = x.responsable_id && (await query('SELECT 1 FROM usuarios WHERE id=$1 AND activo AND eliminado_en IS NULL', [x.responsable_id])).rowCount;
    if (activo) await require('../notificaciones/notificaciones.service').notificar(x.clinica_id, x.responsable_id, { tipo: 'interesados', ...a, titulo: a.titulo.slice(0, 150) }); else await require('../mensajes/mensajes.service').avisar(x.clinica_id, ['interesados.manage'], a);
    avisados += 1;
  }
  return { avisados };
}
module.exports = { crear, desdeWeb, listar, obtener, actualizar, nota, cambiarEtapa, convertir, eliminar, numeros, avisarProximos };
