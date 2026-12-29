/* Centro de privacidad: pedidos de las personas sobre sus datos, quién abrió cada ficha, copia legible y borrado.
   Lo clínico y lo contable NO se borra: la clínica tiene que conservarlo. Por eso el borrado definitivo solo se permite cuando el
   paciente no tiene nada de eso (por ejemplo, se registró en la página y nunca vino); si lo tiene, se explica por qué y se deja de contactar. */
const ExcelJS = require('exceljs');
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');
const { str } = require('../../utils/texto');
const auditoria = require('../../utils/auditoria');
const { COLUMNA_SECRETA, EXCLUIR } = require('../clinica/exportar-todo');

const PLAZO = 30; // días: el que promete el aviso de privacidad de la página (web/privacidad.html)
const TIPOS = { copia: 'Una copia de sus datos', correccion: 'Corregir un dato', eliminacion: 'Eliminar sus datos', mensajes: 'No recibir mensajes', otro: 'Otra cosa' };
const txt = (v, n) => str(v).replace(/\s+/g, ' ').trim().slice(0, n) || null;
const ent = (v, que) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, `${que} inválido`); return n; };
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const avisar = (cid, a) => require('../mensajes/mensajes.service').avisar(cid, ['privacidad.manage'], { ruta: 'privacidad', entidad: 'privacidad', ...a });

/* ------------------------------------------------------------ quién abrió la ficha */
// No frena ni rompe la apertura de la ficha.
function anotarAcceso(req, pacienteId) {
  const u = req.usuario; const soporte = !!u.soporte;
  query(`INSERT INTO ficha_accesos (clinica_id, paciente_id, usuario_id, dia, soporte) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (paciente_id, usuario_id, dia, soporte) DO UPDATE SET veces=ficha_accesos.veces+1, ultimo=now()`, [req.clinicaId, pacienteId, u.id, hoyIso(), soporte]).catch((e) => console.error('[privacidad] acceso:', e.message));
}
async function accesos(cid, q = {}) {
  const p = [cid]; const c = ['a.clinica_id=$1']; const dias = [7, 30, 90, 365].includes(Number(q.dias)) ? Number(q.dias) : 30; p.push(sumar(hoyIso(), 1 - dias)); c.push('a.dia >= $2');
  for (const [k, col] of [['pacienteId', 'a.paciente_id'], ['usuarioId', 'a.usuario_id']]) if (q[k]) { p.push(ent(q[k], 'Filtro')); c.push(`${col}=$${p.length}`); }
  const [items, total] = await Promise.all([
    query(`SELECT a.dia::text AS dia, a.veces, a.ultimo, a.soporte, a.usuario_id AS "usuarioId", CASE WHEN a.soporte THEN 'Soporte de DOVA' ELSE u.nombre END AS usuario, r.nombre AS rol, a.paciente_id AS "pacienteId", p.nombre || ' ' || p.apellido AS paciente
       FROM ficha_accesos a JOIN usuarios u ON u.id=a.usuario_id LEFT JOIN roles r ON r.id=u.rol_id JOIN pacientes p ON p.id=a.paciente_id WHERE ${c.join(' AND ')} ORDER BY a.dia DESC, a.ultimo DESC LIMIT 500`, p),
    query(`SELECT count(*)::int AS n FROM ficha_accesos a WHERE ${c.join(' AND ')}`, p)]);
  return { dias, total: total.rows[0].n, items: items.rows };
}

/* ------------------------------------------------------------ pedidos */
const COLS = `s.id, s.paciente_id AS "pacienteId", s.nombre, s.contacto, s.tipo, s.detalle, s.origen, s.estado, s.vence::text AS vence, s.respuesta, s.creado_en AS "creadoEn", s.resuelta_en AS "resueltaEn", u.nombre AS "resueltaPor"`;
async function listar(cid, q = {}) {
  const items = (await query(`SELECT ${COLS} FROM privacidad_solicitudes s LEFT JOIN usuarios u ON u.id=s.resuelta_por WHERE s.clinica_id=$1 AND ${q.ver === 'cerradas' ? "s.estado<>'pendiente' ORDER BY s.resuelta_en DESC LIMIT 500" : "s.estado='pendiente' ORDER BY s.vence, s.id"}`, [cid])).rows;
  const hoy = hoyIso(); const c = (await query('SELECT interesados_borrar_meses AS m FROM clinicas WHERE id=$1', [cid])).rows[0];
  return { plazo: PLAZO, tipos: TIPOS, interesadosMeses: c.m, items: items.map((x) => ({ ...x, vencida: x.estado === 'pendiente' && x.vence < hoy })) };
}
async function insertar(cid, d, origen, u) {
  if (!TIPOS[d.tipo]) throw new ApiError(400, 'Elegí qué pide');
  let nombre = txt(d.nombre, 200); let contacto = txt(d.contacto, 150); let pid = null;
  if (d.pacienteId) { pid = ent(d.pacienteId, 'Paciente'); const p = (await query("SELECT nombre || ' ' || apellido AS n, COALESCE(telefono, email) AS c FROM pacientes WHERE clinica_id=$1 AND id=$2", [cid, pid])).rows[0]; if (!p) throw new ApiError(400, 'El paciente no es de esta clínica'); nombre = p.n; contacto = contacto || p.c; }
  if (!nombre) throw new ApiError(400, 'Escribí quién lo pide'); const detalle = txt(d.detalle, 1000); if (['correccion', 'otro'].includes(d.tipo) && !detalle) throw new ApiError(400, 'Contá qué hay que corregir o qué se pide');
  return conCandado(`privacidad:${cid}:${pid || nombre}`, async () => {
    if (pid) { const y = await query("SELECT id FROM privacidad_solicitudes WHERE clinica_id=$1 AND paciente_id=$2 AND tipo=$3 AND estado='pendiente' AND COALESCE(detalle,'')=COALESCE($4,'')", [cid, pid, d.tipo, detalle]); if (y.rowCount) throw new ApiError(409, 'Ese pedido ya está registrado y pendiente'); }
    const r = await query('INSERT INTO privacidad_solicitudes (clinica_id, paciente_id, nombre, contacto, tipo, detalle, origen, vence, creado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, vence::text AS vence', [cid, pid, nombre, contacto, d.tipo, detalle, origen, sumar(hoyIso(), PLAZO), u ? u.id : null]);
    await auditoria.registrar({ clinicaId: cid, usuarioId: u ? u.id : null, usuarioNombre: u ? u.nombre : 'Paciente (cuenta web)', accion: 'pedido_privacidad', modulo: 'privacidad', entidadId: r.rows[0].id, detalle: { tipo: d.tipo, pacienteId: pid } }); return { ...r.rows[0], nombre };
  });
}
const crear = (cid, d, u) => insertar(cid, d, 'clinica', u);
async function desdePortal(pt, d) {
  const r = await insertar(pt.clinicaId, { tipo: d.tipo, detalle: d.detalle, pacienteId: pt.pacienteId }, 'portal', null);
  await avisar(pt.clinicaId, { titulo: 'Pedido sobre datos personales', mensaje: `${r.nombre} pide: ${TIPOS[d.tipo].toLowerCase()}. Hay que responder antes del ${r.vence.split('-').reverse().join('/')}.`, entidadId: r.id }); return { vence: r.vence };
}
async function resolver(cid, id, d, u) {
  if (!['resuelta', 'rechazada'].includes(d.estado)) throw new ApiError(400, 'Elegí si se resolvió o no corresponde'); const respuesta = txt(d.respuesta, 1000); if (!respuesta || respuesta.length < 5) throw new ApiError(400, 'Escribí qué se hizo o por qué no corresponde');
  return conCandado(null, async () => {
    const r = await query("UPDATE privacidad_solicitudes SET estado=$3, respuesta=$4, resuelta_por=$5, resuelta_en=now() WHERE clinica_id=$1 AND id=$2 AND estado='pendiente' RETURNING id, tipo, paciente_id", [cid, ent(id, 'Pedido'), d.estado, respuesta, u.id]); if (!r.rowCount) throw new ApiError(409, 'Ese pedido ya no está pendiente');
    // «No recibir mensajes» se cumple en el mismo paso.
    if (r.rows[0].tipo === 'mensajes' && d.estado === 'resuelta' && r.rows[0].paciente_id) await query('UPDATE pacientes SET acepta_whatsapp=false, acepta_recordatorios=false WHERE clinica_id=$1 AND id=$2', [cid, r.rows[0].paciente_id]);
    await auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'resolver_privacidad', modulo: 'privacidad', entidadId: Number(id), detalle: { estado: d.estado, tipo: r.rows[0].tipo, pacienteId: r.rows[0].paciente_id } }); return { ok: true };
  });
}
async function guardarAjustes(cid, d, u) {
  const m = d.interesadosMeses === null || d.interesadosMeses === '' || d.interesadosMeses === undefined ? null : Number(d.interesadosMeses); if (m !== null && (!Number.isInteger(m) || m < 1 || m > 60)) throw new ApiError(400, 'Los meses van de 1 a 60');
  await query('UPDATE clinicas SET interesados_borrar_meses=$2 WHERE id=$1', [cid, m]); await auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'config_privacidad', modulo: 'privacidad', detalle: { interesadosMeses: m } }); return { interesadosMeses: m };
}

/* ------------------------------------------------------------ datos de una persona */
async function tablasDePaciente() {
  const r = await query(`SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables x ON x.table_name=c.table_name AND x.table_schema='public' AND x.table_type='BASE TABLE'
     WHERE c.table_schema='public' AND c.column_name='paciente_id' AND EXISTS (SELECT 1 FROM information_schema.columns k WHERE k.table_schema='public' AND k.table_name=c.table_name AND k.column_name='clinica_id') ORDER BY 1`);
  return r.rows.map((x) => x.t).filter((t) => /^[a-z0-9_]+$/.test(t) && !EXCLUIR.has(t) && !['web_cuentas', 'ficha_accesos'].includes(t));
}
const HOJA = { turnos: 'Turnos', historia_clinica: 'Historia clínica', presupuestos: 'Presupuestos', pagos: 'Pagos', planes_tratamiento: 'Tratamientos', planes_pago: 'Planes de pago', facturas: 'Comprobantes', recetas: 'Recetas', estudios: 'Estudios', consentimientos: 'Consentimientos', comunicaciones: 'Mensajes y llamadas', paciente_alergias: 'Alergias', paciente_medicacion: 'Medicación', paciente_condiciones: 'Condiciones', odontograma_piezas: 'Odontograma', ajustes_cuenta: 'Cargos y ajustes', signos_vitales: 'Signos vitales', anamnesis: 'Anamnesis', postratamientos: 'Después del tratamiento' };
// Notas internas del equipo y trabajo administrativo: no son datos que la persona aportó ni parte de su historia.
const INTERNAS = new Set(['automatizacion_ejecuciones', 'paciente_notas', 'pacientes_revision', 'tareas', 'seguimiento_casos', 'compromisos_pago', 'cobranza_envios', 'recordatorios_envios', 'avisos_envios', 'privacidad_solicitudes', 'ofertas_turno', 'whatsapp_historial']);
const titulo = (c) => c.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
function celda(v) {
  if (v === null || v === undefined) return null; if (v instanceof Date) return v; if (Buffer.isBuffer(v)) return `[archivo de ${v.length} bytes: pedilo a la clínica]`;
  let t = typeof v === 'object' ? JSON.stringify(v) : v; if (typeof t === 'string') { if (/^data:|^[A-Za-z0-9+/=]{2000,}$/.test(t)) return '[imagen: pedila a la clínica]'; if (t.length > 32000) t = `${t.slice(0, 32000)}…`; if (/^[=+\-@]/.test(t)) t = `'${t}`; } return t;
}
async function copia(cid, pid, u) {
  const id = ent(pid, 'Paciente'); const p = (await query('SELECT * FROM pacientes WHERE clinica_id=$1 AND id=$2', [cid, id])).rows[0]; if (!p) throw new ApiError(404, 'Paciente no encontrado');
  const c = (await query('SELECT nombre FROM clinicas WHERE id=$1', [cid])).rows[0]; const wb = new ExcelJS.Workbook(); wb.creator = c.nombre;
  const h = wb.addWorksheet('Datos personales'); h.columns = [{ width: 32 }, { width: 70 }]; h.addRow([`Datos de ${p.nombre} ${p.apellido} en ${c.nombre}`]).font = { bold: true, size: 14 }; h.addRow(['Fecha de la copia', hoyIso()]); h.addRow([]);
  for (const [k, v] of Object.entries(p)) if (!/^(id|clinica_id|activo|web_verificado|.*_id|observaciones)$/.test(k) && v !== null && v !== '') h.addRow([titulo(k), typeof v === 'boolean' ? (v ? 'Sí' : 'No') : celda(v)]);
  const hechas = [];
  for (const t of (await tablasDePaciente()).filter((x) => !INTERNAS.has(x))) {
    const r = (await query(`SELECT * FROM ${t} WHERE clinica_id=$1 AND paciente_id=$2 ORDER BY id`, [cid, id])).rows; if (!r.length) continue;
    const cols = Object.keys(r[0]).filter((k) => !/^(id|clinica_id|paciente_id|.*_id|.*_por|actualizado_en)$/.test(k) && !COLUMNA_SECRETA.test(k) && r.some((x) => x[k] !== null && x[k] !== '')); if (!cols.length) continue;
    const s = wb.addWorksheet((HOJA[t] || titulo(t)).slice(0, 31)); s.columns = cols.map((k) => ({ header: titulo(k), width: Math.min(50, Math.max(14, titulo(k).length + 2)) })); s.getRow(1).font = { bold: true }; for (const x of r) s.addRow(cols.map((k) => celda(x[k]))); hechas.push(t);
  }
  await auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'copia_datos_paciente', modulo: 'privacidad', entidadId: id, detalle: { pacienteId: id, partes: hechas } }); return { wb, nombre: `datos-${`${p.nombre}-${p.apellido}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}.xlsx` };
}
// Lo que obliga a conservar. Se cuenta también lo anulado: es parte del registro contable.
const CONSERVAR = [['turnos atendidos', "SELECT count(*)::int n FROM turnos WHERE clinica_id=$1 AND paciente_id=$2 AND estado='atendido'"], ...[['historia clínica', 'historia_clinica'], ['evaluaciones', 'evaluaciones_clinicas'], ['tratamientos', 'planes_tratamiento'], ['consentimientos', 'consentimientos'], ['recetas', 'recetas'], ['estudios', 'estudios'], ['fotos clínicas', 'fotos_clinicas'], ['odontograma', 'odontograma_piezas'], ['cobros', 'pagos'], ['comprobantes', 'facturas'], ['cargos en su cuenta', 'ajustes_cuenta'], ['planes de pago', 'planes_pago'], ['cobros online', 'cobros_online']].map(([n, t]) => [n, `SELECT count(*)::int n FROM ${t} WHERE clinica_id=$1 AND paciente_id=$2`])];
async function sePuedeBorrar(cid, pid) {
  const id = ent(pid, 'Paciente'); const p = (await query("SELECT nombre || ' ' || apellido AS nombre FROM pacientes WHERE clinica_id=$1 AND id=$2", [cid, id])).rows[0]; if (!p) throw new ApiError(404, 'Paciente no encontrado');
  const r = await Promise.all(CONSERVAR.map(async ([n, sql]) => ({ que: n, n: (await query(sql, [cid, id])).rows[0].n }))); const hay = r.filter((x) => x.n);
  const futuros = (await query("SELECT count(*)::int n FROM turnos WHERE clinica_id=$1 AND paciente_id=$2 AND estado IN ('reservado','confirmado') AND fecha >= $3", [cid, id, hoyIso()])).rows[0].n;
  return { pacienteId: id, nombre: p.nombre, puede: !hay.length && !futuros, conservar: hay, turnosPendientes: futuros };
}
async function borrar(cid, pid, d, u) {
  const id = ent(pid, 'Paciente');
  return conCandado(`paciente:borrar:${id}`, async () => {
    await query('SELECT id FROM pacientes WHERE clinica_id=$1 AND id=$2 FOR UPDATE', [cid, id]); const e = await sePuedeBorrar(cid, id);
    if (!e.puede) throw new ApiError(409, e.conservar.length ? `No se puede eliminar: hay que conservar ${e.conservar.map((x) => x.que).join(', ')}.` : 'Tiene turnos por delante. Cancelalos primero.');
    if (str(d.confirmar).trim().toLowerCase() !== e.nombre.trim().toLowerCase()) throw new ApiError(400, 'Escribí el nombre completo del paciente para confirmar');
    await query("SELECT set_config('dova.borrando_paciente','on',true)");
    // Donde al borrar la ficha quedaría su nombre o su teléfono suelto, se borra antes.
    for (const t of ['interesados', 'wa_conversaciones', 'web_solicitudes']) await query(`DELETE FROM ${t} WHERE clinica_id=$1 AND paciente_id=$2`, [cid, id]);
    await query("UPDATE privacidad_solicitudes SET nombre='Persona eliminada', contacto=NULL, detalle=NULL WHERE clinica_id=$1 AND paciente_id=$2", [cid, id]);
    await query('DELETE FROM pacientes WHERE clinica_id=$1 AND unida_a=$2', [cid, id]); // las fichas repetidas que se le unieron
    await query('DELETE FROM pacientes WHERE clinica_id=$1 AND id=$2', [cid, id]);
    await auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'eliminar_datos_paciente', modulo: 'privacidad', entidadId: id, detalle: { definitivo: true } }); return { ok: true };
  });
}
async function noContactar(cid, pid, u) {
  const r = await query('UPDATE pacientes SET acepta_whatsapp=false, acepta_recordatorios=false WHERE clinica_id=$1 AND id=$2 RETURNING id', [cid, ent(pid, 'Paciente')]); if (!r.rowCount) throw new ApiError(404, 'Paciente no encontrado');
  await auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion: 'no_contactar_paciente', modulo: 'privacidad', entidadId: r.rows[0].id, detalle: { pacienteId: r.rows[0].id } }); return { ok: true };
}

/* ------------------------------------------------------------ cuenta del paciente */
async function preferencias(pt) {
  const p = (await query('SELECT acepta_whatsapp AS mensajes, acepta_recordatorios AS recordatorios FROM pacientes WHERE id=$1', [pt.pacienteId])).rows[0];
  const s = (await query(`SELECT tipo, estado, vence::text AS vence, creado_en AS "creadoEn", respuesta FROM privacidad_solicitudes WHERE paciente_id=$1 AND clinica_id=$2 ORDER BY id DESC LIMIT 10`, [pt.pacienteId, pt.clinicaId])).rows; return { ...p, tipos: TIPOS, plazo: PLAZO, pedidos: s };
}
async function guardarPreferencias(pt, d) {
  if (typeof d.mensajes !== 'boolean' || typeof d.recordatorios !== 'boolean') throw new ApiError(400, 'Datos inválidos');
  await query('UPDATE pacientes SET acepta_whatsapp=$2, acepta_recordatorios=$3 WHERE id=$1', [pt.pacienteId, d.mensajes, d.recordatorios]);
  await auditoria.registrar({ clinicaId: pt.clinicaId, usuarioId: null, usuarioNombre: 'Paciente (cuenta web)', accion: 'preferencias_mensajes', modulo: 'privacidad', entidadId: pt.pacienteId, detalle: { pacienteId: pt.pacienteId, mensajes: d.mensajes, recordatorios: d.recordatorios } }); return preferencias(pt);
}

/* ------------------------------------------------------------ automático, una vez por día */
async function vigilar() {
  let avisados = 0;
  const v = (await query("SELECT s.id, s.clinica_id, s.nombre, s.vence::text AS vence FROM privacidad_solicitudes s JOIN clinicas c ON c.id=s.clinica_id AND c.activa WHERE s.estado='pendiente' AND s.avisada_en IS NULL AND s.vence <= $1::date + 5", [hoyIso()])).rows;
  for (const x of v) { if (!(await query('UPDATE privacidad_solicitudes SET avisada_en=now() WHERE id=$1 AND avisada_en IS NULL', [x.id])).rowCount) continue; await avisar(x.clinica_id, { titulo: 'Está por vencer un pedido sobre datos personales', mensaje: `El de ${x.nombre} vence el ${x.vence.split('-').reverse().join('/')}.`, entidadId: x.id }); avisados += 1; }
  const b = (await query("DELETE FROM interesados i USING clinicas c WHERE c.id=i.clinica_id AND c.interesados_borrar_meses IS NOT NULL AND i.etapa='perdido' AND i.etapa_en < now() - (c.interesados_borrar_meses || ' months')::interval RETURNING i.clinica_id")).rows;
  const por = b.reduce((m, x) => m.set(x.clinica_id, (m.get(x.clinica_id) || 0) + 1), new Map()); for (const [cid, n] of por) await auditoria.registrar({ clinicaId: cid, usuarioId: null, usuarioNombre: 'DOVA', accion: 'borrar_interesados_viejos', modulo: 'privacidad', detalle: { cantidad: n } });
  return { avisados, borrados: b.length };
}
module.exports = { anotarAcceso, accesos, listar, crear, desdePortal, resolver, guardarAjustes, copia, sePuedeBorrar, borrar, noContactar, preferencias, guardarPreferencias, vigilar };
