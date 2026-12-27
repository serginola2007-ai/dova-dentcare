/* Bandeja de WhatsApp: recibir, responder, asignar y no dejar a nadie sin contestar.
   - Solo la API oficial de Meta (utils/whatsapp.js). Los mensajes llegan por el webhook firmado (recordatorios.procesarWebhook).
   - De qué clínica es un mensaje lo decide el número que lo recibió. Si es el número compartido del servidor, el último mensaje que
     se le mandó a ese teléfono o, si no hay, el paciente con ese teléfono (solo si está en una única clínica). Ante la duda NO se
     muestra a nadie: es preferible a mostrarle a una clínica el mensaje de un paciente de otra.
   - Meta deja escribir texto libre hasta 24 h después del último mensaje del paciente. Después, solo plantillas aprobadas.
   - espera_desde: desde cuándo el paciente espera respuesta (NULL = nadie espera). */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const whatsapp = require('../../utils/whatsapp');
const { normalizarTelefonoPy } = require('../../utils/mensajes');
const { verificarReferencia } = require('../../utils/recurso');

const CATEGORIAS = ['turno', 'pago', 'presupuesto', 'urgencia', 'reclamo', 'precio', 'otro']; const ESTADOS = ['abierta', 'pendiente', 'cerrada'];
const VENTANA_MS = 24 * 3600 * 1000;
const ult9 = (t) => String(t || '').replace(/\D/g, '').slice(-9);

/* ------------------------------------------------------------ a quién pertenece */
async function clinicaDeNumero(numeroId) {
  const n = typeof numeroId === 'string' && /^\d{5,30}$/.test(numeroId) ? numeroId : null;
  if (!n) return { propia: null, servidor: true };
  const r = await query('SELECT clinica_id FROM clinica_integraciones WHERE wa_numero_id=$1 UNION SELECT clinica_id FROM odontologos WHERE whatsapp_phone_id=$1', [n]);
  if (r.rowCount === 1) return { propia: r.rows[0].clinica_id, servidor: false };
  return { propia: null, servidor: n === whatsapp.cfg().numeroId };
}
async function buscarClinica(tel, numeroId) {
  const k = await clinicaDeNumero(numeroId);
  if (k.propia) return k.propia;
  if (!k.servidor) return null;
  const u = await query(`SELECT clinica_id FROM (SELECT clinica_id, creado_en FROM recordatorios_envios WHERE telefono=$1 UNION ALL SELECT clinica_id, creado_en FROM cobranza_envios WHERE telefono=$1
      UNION ALL SELECT clinica_id, creado_en FROM avisos_envios WHERE telefono=$1 UNION ALL SELECT clinica_id, ultimo_en FROM wa_conversaciones WHERE telefono=$1) x WHERE creado_en > now() - interval '30 days' ORDER BY creado_en DESC LIMIT 1`, [tel]);
  if (u.rowCount) return u.rows[0].clinica_id;
  const p = await query(`SELECT DISTINCT p.clinica_id FROM pacientes p JOIN clinicas c ON c.id=p.clinica_id AND c.activa LEFT JOIN clinica_integraciones i ON i.clinica_id=c.id
     WHERE p.activo AND i.wa_numero_id IS NULL AND (right(regexp_replace(COALESCE(p.whatsapp,''),'\\D','','g'),9)=$1 OR right(regexp_replace(COALESCE(p.telefono,''),'\\D','','g'),9)=$1) LIMIT 2`, [ult9(tel)]);
  return p.rowCount === 1 ? p.rows[0].clinica_id : null;
}
async function pacientesCon(clinicaId, tel) {
  const r = (await query(`SELECT id, nombre, apellido, ci FROM pacientes WHERE clinica_id=$1 AND activo AND (right(regexp_replace(COALESCE(whatsapp,''),'\\D','','g'),9)=$2 OR right(regexp_replace(COALESCE(telefono,''),'\\D','','g'),9)=$2) ORDER BY apellido, nombre LIMIT 10`, [clinicaId, ult9(tel)])).rows;
  if (r.length || ult9(tel).length < 9) return r;
  // Dos números en el mismo campo: el índice solo mira el último.
  return (await query(`SELECT id, nombre, apellido, ci FROM pacientes WHERE clinica_id=$1 AND activo AND (length(whatsapp) > 18 OR length(telefono) > 18)
     AND regexp_replace(COALESCE(whatsapp,'') || ' ' || COALESCE(telefono,''),'\\D','','g') LIKE '%' || $2 || '%' ORDER BY apellido, nombre LIMIT 10`, [clinicaId, ult9(tel)])).rows;
}

// Clasificación por palabras: sugerencia que se puede cambiar. Urgencia primero: es lo que no puede esperar.
const REGLAS = [
  ['urgencia', /\b(urgen\w*|dolor|duele\w*|sangr\w*|hincha\w*|inflama\w*|golpe\w*|se me (cayo|salio|rompio)|fiebre|emergencia)\b/],
  ['reclamo', /\b(reclam\w*|queja\w*|mal atendid\w*|devol\w*|enojad\w*|pesim\w*)\b/],
  ['pago', /\b(pag(o|ue|ar|ado)|transfer\w*|deposit\w*|cuota\w*|factura\w*|comprobante|deuda|recibo)\b/],
  ['presupuesto', /\bpresupuest\w*\b/],
  ['turno', /\b(turno\w*|cita\w*|agend\w*|reserv\w*|hora(rio)?s?|cancel\w*|reprogram\w*|disponib\w*|consulta)\b/],
  ['precio', /\b(precio\w*|cuanto (cuesta|sale|vale|cobran)|costo\w*|promo\w*)\b/],
];
function clasificar(texto) {
  const t = String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const r = REGLAS.find(([, re]) => re.test(t)); return r ? r[0] : null;
}

/* ------------------------------------------------------------ recibir (dentro del candado del mensaje) */
const MEDIA = { image: 'Imagen', audio: 'Audio', video: 'Video', document: 'Documento', sticker: 'Sticker' };
function leer(m) {
  const tipo = String(m.type || 'text').slice(0, 20); const media = MEDIA[tipo] && m[tipo] ? m[tipo] : null;
  const texto = String((m.text && m.text.body) || (m.button && (m.button.text || m.button.payload)) || (m.interactive && ((m.interactive.button_reply && m.interactive.button_reply.title) || (m.interactive.list_reply && m.interactive.list_reply.title)))
    || (media && media.caption) || (m.location && 'Mandó una ubicación') || '').trim().slice(0, 4096);
  return { tipo, texto, mediaId: media && media.id ? String(media.id).slice(0, 100) : null, mime: media && media.mime_type ? String(media.mime_type).slice(0, 100) : null, nombre: media && media.filename ? String(media.filename).slice(0, 200) : null };
}
/** Guarda un mensaje entrante. Devuelve null si ya se había procesado o no se sabe de qué clínica es. */
async function recibir(m, { numeroId, perfil }) {
  const tel = normalizarTelefonoPy(m.from); const id = typeof m.id === 'string' ? m.id.slice(0, 120) : null;
  if (!tel || !id || m.type === 'reaction') return null;
  if ((await query('SELECT 1 FROM wa_mensajes WHERE proveedor_id=$1', [id])).rowCount) return null;
  const clinicaId = await buscarClinica(tel, numeroId); if (!clinicaId) return { sinClinica: true };
  const x = leer(m); const vista = (x.texto || MEDIA[x.tipo] || 'Mensaje').slice(0, 200);
  let c = (await query('SELECT * FROM wa_conversaciones WHERE clinica_id=$1 AND telefono=$2 FOR UPDATE', [clinicaId, tel])).rows[0];
  const pacs = c && c.paciente_id ? [] : await pacientesCon(clinicaId, tel); const cat = clasificar(x.texto); const nuevaCharla = !c || c.estado === 'cerrada';
  if (!c) c = (await query('INSERT INTO wa_conversaciones (clinica_id, telefono) VALUES ($1,$2) ON CONFLICT (clinica_id, telefono) DO UPDATE SET telefono=EXCLUDED.telefono RETURNING *', [clinicaId, tel])).rows[0];
  // Una charla que se reabre se vuelve a clasificar; en una en curso, solo la urgencia pisa lo que había.
  const categoria = cat && (nuevaCharla || c.categoria === 'otro' || cat === 'urgencia') ? cat : nuevaCharla ? 'otro' : c.categoria;
  c = (await query(`UPDATE wa_conversaciones SET numero_id=COALESCE($2, numero_id), nombre_perfil=COALESCE($3, nombre_perfil), paciente_id=COALESCE(paciente_id, $4), estado=CASE WHEN estado='cerrada' THEN 'abierta' ELSE estado END, categoria=$5,
      no_leidos=no_leidos+1, ultimo_texto=$6, ultimo_en=now(), ultimo_entrante_en=now(), espera_desde=COALESCE(espera_desde, now()) WHERE id=$1 RETURNING *`,
  [c.id, numeroId || null, perfil ? String(perfil).slice(0, 120) : null, pacs.length === 1 ? pacs[0].id : null, categoria, vista])).rows[0];
  await query('INSERT INTO wa_mensajes (conversacion_id, clinica_id, direccion, tipo, texto, media_id, media_mime, media_nombre, proveedor_id, estado) VALUES ($1,$2,\'entrante\',$3,$4,$5,$6,$7,$8,\'recibido\')', [c.id, clinicaId, x.tipo, x.texto || null, x.mediaId, x.mime, x.nombre, id]);
  return { clinicaId, conversacion: c, tel, texto: x.texto, vista, primero: c.no_leidos === 1 };
}
// El mensaje ya se resolvió solo (por ejemplo, confirmó el turno con un «Sí»): nadie tiene que contestarlo.
const resuelta = (id) => query("UPDATE wa_conversaciones SET no_leidos=0, espera_desde=NULL, estado='cerrada' WHERE id=$1", [id]);

const quienes = async (clinicaId) => {
  const repo = require('../auth/auth.repository'); const us = await query('SELECT id, rol_id FROM usuarios WHERE clinica_id=$1 AND activo AND eliminado_en IS NULL', [clinicaId]); const l = [];
  for (const u of us.rows) if ((await repo.getPermisosEfectivos(u.id, u.rol_id)).includes('whatsapp.send')) l.push(u.id); return l;
};
async function avisar(clinicaId, c, titulo, mensaje) {
  const activo = c.asignado_a && (await query('SELECT 1 FROM usuarios WHERE id=$1 AND activo AND eliminado_en IS NULL', [c.asignado_a])).rowCount; const n = require('../notificaciones/notificaciones.service');
  for (const id of activo ? [c.asignado_a] : await quienes(clinicaId)) await n.notificar(clinicaId, id, { tipo: 'whatsapp', titulo: titulo.slice(0, 150), mensaje: mensaje.slice(0, 300), entidad: 'conversacion', entidadId: c.id, ruta: 'whatsapp' });
}
const nombreDe = async (c) => { if (c.paciente_id) { const p = (await query('SELECT nombre, apellido FROM pacientes WHERE id=$1', [c.paciente_id])).rows[0]; if (p) return `${p.nombre} ${p.apellido}`.trim(); } return c.nombre_perfil || `+${c.telefono}`; };

// Después de guardar (fuera de la transacción): aviso al equipo y respuesta automática fuera de horario.
async function despues(r) {
  const c = r.conversacion; const cfg = await configuracion(r.clinicaId);
  if (r.primero || c.categoria === 'urgencia') await avisar(r.clinicaId, c, `${await nombreDe(c)} ${c.categoria === 'urgencia' ? 'escribió por algo urgente' : 'escribió por WhatsApp'}`, `«${r.vista.slice(0, 200)}»`);
  if (!cfg.auto || !cfg.texto || await enHorario(r.clinicaId)) return;
  // Una sola por conversación cada 12 horas, aunque lleguen varios mensajes juntos.
  const t = await query("UPDATE wa_conversaciones SET auto_en=now() WHERE id=$1 AND (auto_en IS NULL OR auto_en < now() - interval '12 hours') RETURNING id", [c.id]);
  if (t.rowCount) await mandar(c, cfg.texto, { automatico: true }).catch((e) => console.error('[bandeja] respuesta automática:', e.message));
}
async function enHorario(clinicaId) {
  const cfg = await require('../web/web.service').obtenerConfig(clinicaId);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: process.env.DOVA_TZ || 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const dia = new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay(); const ahora = `${p.hour}:${p.minute}`;
  return ((cfg.horarios || {})[String(dia)] || []).some(([a, b]) => ahora >= a && ahora < b);
}

/* ------------------------------------------------------------ pantalla */
async function configuracion(clinicaId) {
  const f = (await query('SELECT wa_bandeja FROM clinicas WHERE id=$1', [clinicaId])).rows[0].wa_bandeja || {};
  return { avisarMin: Number(f.avisarMin) || 60, auto: f.auto === true, texto: String(f.texto || ''), conectado: whatsapp.configurado(clinicaId), recibe: !!whatsapp.cfg().appSecret };
}
async function guardarConfiguracion(clinicaId, d, u) {
  const avisarMin = Number(d.avisarMin); const texto = typeof d.texto === 'string' ? d.texto.trim() : '';
  if (!Number.isInteger(avisarMin) || avisarMin < 5 || avisarMin > 1440) throw new ApiError(400, 'El aviso va de 5 minutos a 24 horas');
  if (typeof d.auto !== 'boolean') throw new ApiError(400, 'Indicá si se responde solo fuera de horario');
  if (texto.length > 1000) throw new ApiError(400, 'La respuesta automática es demasiado larga'); if (d.auto && texto.length < 5) throw new ApiError(400, 'Escribí la respuesta automática');
  await query('UPDATE clinicas SET wa_bandeja=$2 WHERE id=$1', [clinicaId, JSON.stringify({ avisarMin, auto: d.auto, texto })]);
  await auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'config_bandeja_whatsapp', modulo: 'comunicacion', detalle: { avisarMin, auto: d.auto } }); return configuracion(clinicaId);
}
const COLS = `c.id, c.telefono, c.nombre_perfil AS perfil, c.paciente_id AS "pacienteId", p.nombre || ' ' || p.apellido AS paciente, c.asignado_a AS "asignadoA", u.nombre AS asignado, c.estado, c.categoria, c.no_leidos AS "noLeidos", c.ultimo_texto AS "ultimoTexto", c.ultimo_en AS "ultimoEn", c.espera_desde AS "esperaDesde",
  (c.ultimo_entrante_en > now() - interval '24 hours') AS "puedeEscribir", o.nombre AS "numeroDe"`;
const DESDE = `FROM wa_conversaciones c LEFT JOIN pacientes p ON p.id=c.paciente_id LEFT JOIN usuarios u ON u.id=c.asignado_a LEFT JOIN LATERAL (SELECT nombre FROM odontologos WHERE clinica_id=c.clinica_id AND whatsapp_phone_id=c.numero_id LIMIT 1) o ON true`;
async function listar(clinicaId, q, u) {
  const p = [clinicaId]; const cond = ['c.clinica_id=$1']; const vista = q.vista || 'abiertas';
  if (vista === 'sin_contestar') cond.push('c.espera_desde IS NOT NULL'); else if (vista === 'mias') { p.push(u.id); cond.push(`c.asignado_a=$${p.length} AND c.estado<>'cerrada'`); } else if (vista === 'cerradas') cond.push("c.estado='cerrada'"); else if (vista === 'pendientes') cond.push("c.estado='pendiente'"); else if (vista !== 'todas') cond.push("c.estado<>'cerrada'");
  if (q.categoria) { if (!CATEGORIAS.includes(q.categoria)) throw new ApiError(400, 'Clasificación inválida'); p.push(q.categoria); cond.push(`c.categoria=$${p.length}`); }
  if (typeof q.q === 'string' && q.q.trim()) { p.push(`%${q.q.trim().slice(0, 60).replace(/[\\%_]/g, (x) => `\\${x}`)}%`); const n = `$${p.length}`; p.push(require('../../utils/nombres').palabras(q.q)); cond.push(`(${require('../../utils/nombres').nombreDe('p')} LIKE ALL($${p.length}::text[]) OR c.nombre_perfil ILIKE ${n} OR c.telefono LIKE ${n})`); }
  const r = await query(`SELECT ${COLS} ${DESDE} WHERE ${cond.join(' AND ')} ORDER BY (c.categoria='urgencia' AND c.espera_desde IS NOT NULL) DESC, c.ultimo_en DESC LIMIT 200`, p);
  const t = (await query("SELECT count(*) FILTER (WHERE espera_desde IS NOT NULL)::int AS \"sinContestar\", count(*) FILTER (WHERE estado='pendiente')::int AS pendientes, count(*) FILTER (WHERE asignado_a=$2 AND estado<>'cerrada')::int AS mias FROM wa_conversaciones WHERE clinica_id=$1", [clinicaId, u.id])).rows[0];
  return { conversaciones: r.rows, totales: t };
}
async function cruda(clinicaId, id) { const c = (await query('SELECT * FROM wa_conversaciones WHERE id=$1 AND clinica_id=$2', [Number(id) || 0, clinicaId])).rows[0]; if (!c) throw new ApiError(404, 'Conversación no encontrada'); return c; }
async function abrir(clinicaId, id) {
  const base = await cruda(clinicaId, id);
  if (base.no_leidos) await query('UPDATE wa_conversaciones SET no_leidos=0 WHERE id=$1', [base.id]);
  const c = (await query(`SELECT ${COLS} ${DESDE} WHERE c.id=$1`, [base.id])).rows[0];
  // Lo que DOVA le mandó solo (recordatorios, cobros, avisos) también forma parte de la historia.
  const ms = (await query(`SELECT * FROM (SELECT m.id::text AS id, m.direccion, m.tipo, m.texto, (m.media_id IS NOT NULL) AS media, m.media_nombre AS "mediaNombre", m.estado, m.error, m.automatico, u.nombre AS usuario, m.creado_en AS fecha
        FROM wa_mensajes m LEFT JOIN usuarios u ON u.id=m.usuario_id WHERE m.conversacion_id=$1
      UNION ALL SELECT 'c' || k.id, 'saliente', 'aviso', k.contenido, false, NULL, 'enviado', NULL, k.usuario_id IS NULL, u.nombre, k.fecha FROM comunicaciones k LEFT JOIN usuarios u ON u.id=k.usuario_id
        WHERE k.paciente_id=$2 AND k.clinica_id=$3 AND k.canal='whatsapp' AND k.direccion='saliente' AND k.motivo<>'conversacion') x ORDER BY fecha DESC LIMIT 200`, [base.id, base.paciente_id || 0, clinicaId])).rows.reverse();
  return { ...c, mensajes: ms, candidatos: base.paciente_id ? [] : (await pacientesCon(clinicaId, base.telefono)).map((x) => ({ id: x.id, nombre: `${x.nombre} ${x.apellido}`, ci: x.ci })) };
}

async function mandar(c, texto, { usuario = null, automatico = false } = {}) {
  const m = (await query("INSERT INTO wa_mensajes (conversacion_id, clinica_id, direccion, texto, usuario_id, automatico, estado) VALUES ($1,$2,'saliente',$3,$4,$5,'enviando') RETURNING id", [c.id, c.clinica_id, texto, usuario ? usuario.id : null, automatico])).rows[0];
  try {
    const id = await whatsapp.enviarTexto(c.telefono, texto, { clinicaId: c.clinica_id, numeroId: c.numero_id });
    await query("UPDATE wa_mensajes SET estado='enviado', proveedor_id=$2 WHERE id=$1", [m.id, id]);
  } catch (e) { await query("UPDATE wa_mensajes SET estado='fallo', error=$2 WHERE id=$1", [m.id, String(e.message).slice(0, 300)]); throw new ApiError(502, e.message); }
  // Una respuesta automática no cuenta como contestar: el paciente sigue esperando a una persona.
  await query(`UPDATE wa_conversaciones SET ultimo_texto=$2, ultimo_en=now(), ultimo_saliente_en=now() ${automatico ? '' : ', espera_desde=NULL, avisada_en=NULL, no_leidos=0'} WHERE id=$1`, [c.id, texto.slice(0, 200)]);
}
async function responder(clinicaId, id, d, usuario) {
  const texto = typeof d.texto === 'string' ? d.texto.trim() : ''; if (!texto) throw new ApiError(400, 'Escribí el mensaje'); if (texto.length > 4000) throw new ApiError(400, 'El mensaje es demasiado largo');
  if (!whatsapp.configurado(clinicaId)) throw new ApiError(409, 'WhatsApp Business no está conectado en esta clínica');
  const c = await cruda(clinicaId, id);
  if (!c.ultimo_entrante_en || Date.now() - new Date(c.ultimo_entrante_en).getTime() > VENTANA_MS) throw new ApiError(409, 'Pasaron más de 24 horas desde su último mensaje: WhatsApp no permite escribirle hasta que responda. Podés llamarlo o escribirle desde tu WhatsApp.', { codigo: 'FUERA_DE_VENTANA' });
  // Si nadie la tiene, queda a nombre de quien contestó. El candado evita que dos personas respondan a la vez sin verse.
  await conCandado(`wa:conv:${c.id}`, async () => {
    if (d.ultimoId) { const n = await query("SELECT u.nombre FROM wa_mensajes m JOIN usuarios u ON u.id=m.usuario_id WHERE m.conversacion_id=$1 AND m.id > $2 AND m.direccion='saliente' AND m.usuario_id IS DISTINCT FROM $3 ORDER BY m.id DESC LIMIT 1", [c.id, Number(d.ultimoId) || 0, usuario.id]); if (n.rowCount && d.igual !== true) throw new ApiError(409, `${n.rows[0].nombre} acaba de contestarle. Revisá la conversación antes de mandar.`, { codigo: 'YA_CONTESTADA' }); }
    if (!usuario.soporte) await query('UPDATE wa_conversaciones SET asignado_a=COALESCE(asignado_a,$2) WHERE id=$1', [c.id, usuario.id]);
  });
  await mandar(c, texto, { usuario });
  if (c.paciente_id) await query("INSERT INTO comunicaciones (clinica_id, paciente_id, canal, direccion, motivo, resultado, contenido, referencia_tipo, referencia_id, usuario_id) VALUES ($1,$2,'whatsapp','saliente','conversacion','enviado',$3,'conversacion',$4,$5)", [clinicaId, c.paciente_id, texto.slice(0, 2000), c.id, usuario.id]);
  return abrir(clinicaId, id);
}
async function cambiar(clinicaId, id, d, usuario) {
  const c = await cruda(clinicaId, id); const s = {};
  if (d.estado !== undefined) { if (!ESTADOS.includes(d.estado)) throw new ApiError(400, 'Estado inválido'); s.estado = d.estado; if (d.estado === 'cerrada') { s.espera_desde = null; s.no_leidos = 0; } }
  if (d.categoria !== undefined) { if (!CATEGORIAS.includes(d.categoria)) throw new ApiError(400, 'Clasificación inválida'); s.categoria = d.categoria; }
  if (d.asignadoA !== undefined) { s.asignado_a = d.asignadoA ? Number(d.asignadoA) : null; if (s.asignado_a) { await verificarReferencia(clinicaId, 'usuarios', s.asignado_a, 'Persona'); if (!(await quienes(clinicaId)).includes(s.asignado_a)) throw new ApiError(400, 'Esa persona no tiene permiso para usar WhatsApp'); } }
  if (d.pacienteId !== undefined) { s.paciente_id = d.pacienteId ? Number(d.pacienteId) : null; if (s.paciente_id) await verificarReferencia(clinicaId, 'pacientes', s.paciente_id, 'Paciente'); }
  const cols = Object.keys(s); if (!cols.length) throw new ApiError(400, 'No hay nada para cambiar');
  await query(`UPDATE wa_conversaciones SET ${cols.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [c.id, ...cols.map((k) => s[k])]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'editar_conversacion', modulo: 'comunicacion', entidadId: c.id, detalle: s });
  if (s.asignado_a && Number(s.asignado_a) !== Number(usuario.id) && Number(s.asignado_a) !== Number(c.asignado_a)) await avisar(clinicaId, { ...c, asignado_a: s.asignado_a }, `${usuario.nombre} te asignó una conversación`, `${await nombreDe({ ...c, ...s })}: «${c.ultimo_texto || ''}»`);
  return abrir(clinicaId, id);
}
async function equipo(clinicaId) { const ids = await quienes(clinicaId); return (await query('SELECT id, nombre FROM usuarios WHERE id = ANY($1::int[]) ORDER BY nombre', [ids])).rows; }
async function media(clinicaId, id, mensajeId) {
  const c = await cruda(clinicaId, id); const m = (await query('SELECT media_id, media_mime, media_nombre FROM wa_mensajes WHERE id=$1 AND conversacion_id=$2 AND media_id IS NOT NULL', [Number(mensajeId) || 0, c.id])).rows[0];
  if (!m) throw new ApiError(404, 'Archivo no encontrado'); return { ...await whatsapp.descargar(m.media_id, { clinicaId }), nombre: m.media_nombre };
}

/* Automático: conversaciones que esperan respuesta hace más de lo configurado. Un aviso por espera. */
async function avisarSinContestar() {
  const r = await query(`SELECT c.* FROM wa_conversaciones c JOIN clinicas k ON k.id=c.clinica_id AND k.activa WHERE c.espera_desde < now() - make_interval(mins => COALESCE((k.wa_bandeja->>'avisarMin')::int, 60)) AND (c.avisada_en IS NULL OR c.avisada_en < c.espera_desde) ORDER BY c.espera_desde LIMIT 200`);
  let avisadas = 0;
  for (const c of r.rows) {
    if (!(await enHorario(c.clinica_id))) continue; // de noche no: se avisa al abrir
    const t = await query('UPDATE wa_conversaciones SET avisada_en=now() WHERE id=$1 AND espera_desde IS NOT NULL AND (avisada_en IS NULL OR avisada_en < espera_desde) RETURNING id', [c.id]); if (!t.rowCount) continue;
    await avisar(c.clinica_id, c, `${await nombreDe(c)} espera respuesta en WhatsApp`, `«${c.ultimo_texto || ''}»`); avisadas += 1;
  }
  return { avisadas };
}
async function estadoMeta(proveedorId, nuevo, err) {
  const ORDEN = { enviando: 0, enviado: 1, entregado: 2, leido: 3 }; const m = (await query("SELECT id, estado FROM wa_mensajes WHERE proveedor_id=$1 AND direccion='saliente'", [proveedorId])).rows[0]; if (!m) return false;
  if (nuevo === 'fallo' || (ORDEN[nuevo] || 0) > (ORDEN[m.estado] || 0)) await query('UPDATE wa_mensajes SET estado=$2, error=COALESCE($3,error) WHERE id=$1', [m.id, nuevo, err]); return true;
}
module.exports = { recibir, despues, resuelta, clinicaDeNumero, configuracion, guardarConfiguracion, listar, abrir, responder, cambiar, equipo, media, avisarSinContestar, estadoMeta, clasificar };
