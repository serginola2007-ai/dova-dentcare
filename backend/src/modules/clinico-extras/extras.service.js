const repo = require('./extras.repository');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const { query } = require('../../config/db');
const pacientesRepo = require('../pacientes/pacientes.repository');

async function verificarPaciente(clinicaId, pacienteId) {
  const paciente = await pacientesRepo.obtenerPorId(clinicaId, pacienteId);
  if (!paciente) throw new ApiError(404, 'Paciente no encontrado en esta clínica');
  return paciente;
}

// ---- Fotos clínicas ----
const { tipoReal } = require('../../utils/upload');
const { str } = require('../../utils/texto');
const { verificarReferencia } = require('../../utils/recurso');
const CATEGORIAS_FOTO = ['inicial', 'durante', 'final', 'intraoral', 'extraoral', 'frontal', 'lateral', 'oclusal', 'personalizada', 'antes', 'despues'];
const TIPOS_ESTUDIO = ['radiografia', 'panoramica', 'periapical', 'bitewing', 'tomografia', 'cefalometria', 'laboratorio', 'otro'];
const txt = (v, max) => (v === undefined || v === null || str(v).trim() === '' ? null : str(v).trim().slice(0, max));
const fechaOk = (v) => { const f = txt(v, 10); if (f && !/^\d{4}-\d{2}-\d{2}$/.test(f)) throw new ApiError(400, 'Fecha inválida'); return f; };
function piezaOk(v) {
  const p = txt(v, 10);
  if (p && !/^[1-8][1-8]$/.test(p)) throw new ApiError(400, 'Pieza inválida: usá la numeración FDI (p. ej. 36)');
  return p;
}
// La consulta y el tratamiento vinculados tienen que ser del MISMO paciente.
async function vinculos(clinicaId, pacienteId, d) {
  const out = { planId: null, historiaClinicaId: null, etapaId: null };
  if (d.etapaId) {
    const r = await query(`SELECT e.id, e.plan_id FROM etapas_tratamiento e JOIN planes_tratamiento p ON p.id=e.plan_id
                            WHERE p.clinica_id=$1 AND p.paciente_id=$2 AND e.id=$3`, [clinicaId, pacienteId, Number(d.etapaId)]);
    if (!r.rowCount) throw new ApiError(400, 'La etapa elegida no es de un tratamiento de este paciente');
    out.etapaId = r.rows[0].id; if (!d.planId) d = { ...d, planId: r.rows[0].plan_id };
  }
  if (d.planId) {
    const r = await query('SELECT id FROM planes_tratamiento WHERE clinica_id=$1 AND paciente_id=$2 AND id=$3', [clinicaId, pacienteId, Number(d.planId)]);
    if (!r.rowCount) throw new ApiError(400, 'El tratamiento elegido no es de este paciente');
    out.planId = r.rows[0].id;
  }
  if (d.historiaClinicaId) {
    const r = await query('SELECT id FROM historia_clinica WHERE clinica_id=$1 AND paciente_id=$2 AND id=$3', [clinicaId, pacienteId, Number(d.historiaClinicaId)]);
    if (!r.rowCount) throw new ApiError(400, 'La consulta elegida no es de este paciente');
    out.historiaClinicaId = r.rows[0].id;
  }
  return out;
}

async function listarFotos(clinicaId, pacienteId) {
  return repo.listarFotos(clinicaId, pacienteId);
}

async function crearFoto(clinicaId, datos, archivo, actor) {
  const pacienteId = Number(datos.pacienteId);
  if (!pacienteId) throw new ApiError(400, 'Falta el paciente');
  if (!archivo || !archivo.buffer || !archivo.buffer.length) throw new ApiError(400, 'Elegí la foto que querés subir');
  const mime = tipoReal(archivo.buffer);
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new ApiError(400, 'La foto tiene que ser JPG, PNG o WEBP');
  const categoria = CATEGORIAS_FOTO.includes(datos.categoria) ? datos.categoria : null;
  if (!categoria) throw new ApiError(400, 'Elegí una categoría para la foto');
  await verificarPaciente(clinicaId, pacienteId);
  const v = await vinculos(clinicaId, pacienteId, datos);
  const foto = await repo.crearFoto(clinicaId, {
    pacienteId, categoria, pieza: piezaOk(datos.pieza), observacion: txt(datos.observacion, 500), fecha: fechaOk(datos.fecha),
    archivo: archivo.buffer, mime, subidoPor: actor.id, ...v,
  });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_foto_clinica', modulo: 'pacientes', entidadId: foto.id, detalle: { pacienteId, categoria, pieza: foto.pieza, bytes: foto.tamano },
  });
  return foto;
}

async function actualizarFoto(clinicaId, id, datos, actor) {
  const antes = await repo.obtenerFoto(clinicaId, id);
  if (!antes) throw new ApiError(404, 'Foto no encontrada');
  if (datos.categoria && !CATEGORIAS_FOTO.includes(datos.categoria)) throw new ApiError(400, 'Categoría inválida');
  const v = await vinculos(clinicaId, antes.paciente_id, datos);
  const foto = await repo.actualizarFoto(clinicaId, id, { categoria: datos.categoria, pieza: piezaOk(datos.pieza), observacion: txt(datos.observacion, 500), fecha: fechaOk(datos.fecha), ...v });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre, accion: 'editar_foto_clinica', modulo: 'pacientes', entidadId: id,
    detalle: { antes: { categoria: antes.categoria, pieza: antes.pieza, observacion: antes.observacion }, despues: { categoria: foto.categoria, pieza: foto.pieza, observacion: foto.observacion } },
  });
  return foto;
}

async function eliminarFoto(clinicaId, id, actor) {
  const fs = require('fs');
  const foto = await repo.obtenerFoto(clinicaId, id);
  if (!foto) throw new ApiError(404, 'Foto no encontrada');
  await repo.eliminarFoto(clinicaId, id);
  const rutaF = require('../../utils/upload').rutaSegura(foto.storage_path);
  if (rutaF) { try { fs.unlinkSync(rutaF); } catch (_e) { /* archivo ya no existe, no es crítico */ } }
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'eliminar_foto_clinica', modulo: 'pacientes', entidadId: id, detalle: { pacienteId: foto.paciente_id, categoria: foto.categoria, fecha: foto.fecha },
  });
  return { ok: true };
}

// Archivo de una foto o estudio (de la base; los viejos, del disco si todavía existe).
async function archivo(clinicaId, tabla, id) {
  const a = await repo.archivo(clinicaId, tabla, id);
  if (!a) throw new ApiError(404, 'Archivo no encontrado');
  if (a.archivo) return { datos: a.archivo, mime: a.mime || tipoReal(a.archivo) || 'application/octet-stream', nombre: a.nombre };
  if (a.storage_path) {
    const ruta = require('../../utils/upload').rutaSegura(a.storage_path);
    if (ruta) try { const datos = require('fs').readFileSync(ruta); return { datos, mime: tipoReal(datos) || 'application/octet-stream', nombre: a.nombre }; } catch (_e) { /* el disco se borró */ }
  }
  throw new ApiError(404, 'El archivo ya no está disponible (se subió antes de guardar los archivos en la base). Volvé a subirlo.');
}

// ---- Estudios ----
async function listarEstudios(clinicaId, pacienteId) {
  return repo.listarEstudios(clinicaId, pacienteId);
}

async function crearEstudio(clinicaId, datos, archivo, actor) {
  const pacienteId = Number(datos.pacienteId);
  if (!pacienteId) throw new ApiError(400, 'Falta el paciente');
  const tipo = TIPOS_ESTUDIO.includes(datos.tipo) ? datos.tipo : null;
  if (!tipo) throw new ApiError(400, 'Elegí el tipo de estudio');
  let mime = null;
  if (archivo && archivo.buffer && archivo.buffer.length) {
    mime = tipoReal(archivo.buffer);
    if (!mime) throw new ApiError(400, 'El archivo tiene que ser una imagen (JPG, PNG, WEBP), un PDF o un DICOM');
  }
  await verificarPaciente(clinicaId, pacienteId);
  const v = await vinculos(clinicaId, pacienteId, datos);
  const odontologoId = Number(datos.odontologoId) || actor.odontologoId || null;
  const estudio = await repo.crearEstudio(clinicaId, {
    pacienteId, tipo, pieza: piezaOk(datos.pieza), descripcion: txt(datos.descripcion, 1000), observaciones: txt(datos.observaciones, 2000),
    odontologoId, fecha: fechaOk(datos.fecha), archivo: mime ? archivo.buffer : null, mime,
    nombreArchivo: archivo && archivo.originalname ? String(archivo.originalname).slice(0, 200) : null, ...v,
  });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_estudio', modulo: 'pacientes', entidadId: estudio.id, detalle: { pacienteId, tipo, conArchivo: !!mime },
  });
  return estudio;
}

async function actualizarEstudio(clinicaId, id, datos, actor) {
  const antes = await repo.obtenerEstudio(clinicaId, id);
  if (!antes) throw new ApiError(404, 'Estudio no encontrado');
  if (datos.tipo && !TIPOS_ESTUDIO.includes(datos.tipo)) throw new ApiError(400, 'Tipo de estudio inválido');
  const v = await vinculos(clinicaId, antes.paciente_id, datos);
  const e = await repo.actualizarEstudio(clinicaId, id, { tipo: datos.tipo, pieza: piezaOk(datos.pieza), descripcion: txt(datos.descripcion, 1000), observaciones: txt(datos.observaciones, 2000), fecha: fechaOk(datos.fecha), ...v });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre, accion: 'editar_estudio', modulo: 'pacientes', entidadId: id,
    detalle: { antes: { tipo: antes.tipo, descripcion: antes.descripcion, observaciones: antes.observaciones }, despues: { tipo: e.tipo, descripcion: e.descripcion, observaciones: e.observaciones } },
  });
  return e;
}

async function eliminarEstudio(clinicaId, id, actor) {
  const fs = require('fs');
  const estudio = await repo.obtenerEstudio(clinicaId, id);
  if (!estudio) throw new ApiError(404, 'Estudio no encontrado');
  await repo.eliminarEstudio(clinicaId, id);
  const rutaE = require('../../utils/upload').rutaSegura(estudio.storage_path);
  if (rutaE) { try { fs.unlinkSync(rutaE); } catch (_e) { /* no crítico */ } }
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'eliminar_estudio', modulo: 'pacientes', entidadId: id, detalle: { pacienteId: estudio.paciente_id, tipo: estudio.tipo, fecha: estudio.fecha },
  });
  return { ok: true };
}

// ---- Consentimientos ----
const PLANTILLAS_CONSENTIMIENTO = {
  extraccion: 'Autorizo la extracción de la pieza dental indicada, habiendo sido informado/a de los riesgos, beneficios y alternativas del procedimiento.',
  endodoncia: 'Autorizo el tratamiento de endodoncia (tratamiento de conducto) en la pieza indicada, habiendo comprendido el procedimiento, sus riesgos y posibles complicaciones.',
  implante: 'Autorizo la colocación de implante(s) dental(es), habiendo sido informado/a sobre el procedimiento quirúrgico, tiempos de cicatrización, riesgos y cuidados posteriores.',
  ortodoncia: 'Autorizo el inicio de tratamiento de ortodoncia, comprendiendo su duración estimada, cuidados necesarios y posibles molestias durante el proceso.',
  blanqueamiento: 'Autorizo el procedimiento de blanqueamiento dental, habiendo sido informado/a sobre sensibilidad esperada y cuidados posteriores.',
  general: 'Autorizo el procedimiento odontológico indicado, habiendo sido informado/a de manera clara sobre su naturaleza, riesgos, beneficios y alternativas disponibles.',
};

async function listarConsentimientos(clinicaId, pacienteId) {
  const filas = await repo.listarConsentimientos(clinicaId, pacienteId);
  // Las firmas (imágenes) no viajan en la lista: se ven en el PDF.
  return filas.map(({ firma_paciente, firma_odontologo, ...c }) => ({ ...c, tiene_firma: !!firma_paciente, verificado: verificarConsentimiento({ ...c, firma_paciente, firma_odontologo }) }));
}

async function plantillasConsentimiento() {
  return Object.entries(PLANTILLAS_CONSENTIMIENTO).map(([codigo, texto]) => ({ codigo, texto }));
}

async function crearConsentimiento(clinicaId, datos, actor) {
  if (!datos.pacienteId || !datos.procedimiento) throw new ApiError(400, 'pacienteId y procedimiento son requeridos');
  await verificarPaciente(clinicaId, datos.pacienteId);
  const texto = datos.texto || PLANTILLAS_CONSENTIMIENTO[datos.plantilla] || PLANTILLAS_CONSENTIMIENTO.general;
  const consentimiento = await repo.crearConsentimiento(clinicaId, { ...datos, texto });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_consentimiento', modulo: 'pacientes', entidadId: consentimiento.id, detalle: { pacienteId: datos.pacienteId },
  });
  return consentimiento;
}

/* Firma en tablet: el paciente (o su responsable) firma con el dedo.
   Queda quién firmó, cuándo, desde qué dispositivo, quién del personal
   estuvo presente y una huella SHA-256 de todo el documento firmado: si algo
   cambiara después, DOVA lo detecta. Un consentimiento firmado no se puede
   modificar ni borrar (disparador en la base), solo anular. */
const crypto = require('crypto');
function huellaConsentimiento(c) {
  const datos = [c.id, c.paciente_firma_id || c.paciente_id, // al unir fichas, vale la ficha con la que se firmó
     c.procedimiento, c.texto, c.firma_paciente || '', c.firma_odontologo || '', c.firmante_nombre || '', c.firmante_documento || '',
    c.firmante_relacion || '', c.firmado_en ? new Date(c.firmado_en).toISOString() : ''];
  return crypto.createHash('sha256').update(JSON.stringify(datos)).digest('hex');
}
function verificarConsentimiento(c) {
  if (c.estado !== 'firmado' && !(c.estado === 'anulado' && c.hash_documento)) return null;
  if (!c.hash_documento) return null; // firmado antes de que existiera la huella
  return huellaConsentimiento(c) === c.hash_documento;
}

async function firmarConsentimiento(clinicaId, id, datos, actor, ctx = {}) {
  const existente = await repo.obtenerConsentimiento(clinicaId, id);
  if (!existente) throw new ApiError(404, 'Consentimiento no encontrado');
  if (existente.estado === 'firmado') throw new ApiError(409, 'Este consentimiento ya fue firmado');
  if (existente.estado === 'anulado') throw new ApiError(409, 'Este consentimiento está anulado');
  if (!datos.firmaPaciente) throw new ApiError(400, 'Se requiere la firma del paciente');
  for (const f of [datos.firmaPaciente, datos.firmaOdontologo].filter(Boolean)) {
    if (typeof f !== 'string' || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(f) || f.length > 700000) throw new ApiError(400, 'La firma no es válida');
  }
  if (datos.acepta !== undefined && datos.acepta !== true) throw new ApiError(400, 'El paciente tiene que aceptar el texto antes de firmar');
  const relacion = datos.firmanteRelacion === undefined ? 'paciente' : datos.firmanteRelacion;
  if (!['paciente', 'responsable'].includes(relacion)) throw new ApiError(400, 'Indicá si firma el paciente o su responsable');
  const pac = (await query('SELECT nombre, apellido, ci FROM pacientes WHERE clinica_id=$1 AND id=$2', [clinicaId, existente.paciente_id])).rows[0] || {};
  const nombre = txt(datos.firmanteNombre, 150) || (relacion === 'paciente' ? `${pac.nombre || ''} ${pac.apellido || ''}`.trim() : null);
  if (!nombre) throw new ApiError(400, 'Escribí el nombre de quien firma');
  const documento = txt(datos.firmanteDocumento, 30) || (relacion === 'paciente' ? pac.ci || null : null);
  if (relacion === 'responsable' && !documento) throw new ApiError(400, 'Escribí el documento del responsable que firma');
  const firmadoEn = new Date();
  const c = { ...existente, firma_paciente: datos.firmaPaciente, firma_odontologo: datos.firmaOdontologo || null, firmante_nombre: nombre, firmante_documento: documento, firmante_relacion: relacion, firmado_en: firmadoEn };
  const hashDoc = huellaConsentimiento(c);
  const r = await query(`UPDATE consentimientos SET estado='firmado', firma_paciente=$3, firma_odontologo=$4, firmante_nombre=$5, firmante_documento=$6, firmante_relacion=$7,
      firmado_en=$8, firma_ip=$9, firma_dispositivo=$10, testigo_usuario_id=$11, hash_documento=$12
      WHERE clinica_id=$1 AND id=$2 AND estado='pendiente' RETURNING *`,
  [clinicaId, id, c.firma_paciente, c.firma_odontologo, nombre, documento, relacion, firmadoEn, ctx.ip ? String(ctx.ip).slice(0, 64) : null, ctx.agente ? String(ctx.agente).slice(0, 200) : null, actor.id, hashDoc]);
  if (!r.rowCount) throw new ApiError(409, 'Este consentimiento ya fue firmado');
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'firmar_consentimiento', modulo: 'pacientes', entidadId: id, detalle: { firmante: nombre, relacion, huella: hashDoc.slice(0, 16) },
  });
  return { ...r.rows[0], verificado: true };
}

async function anularConsentimiento(clinicaId, id, actor, datos = {}) {
  const existente = await repo.obtenerConsentimiento(clinicaId, id);
  if (!existente) throw new ApiError(404, 'Consentimiento no encontrado');
  if (existente.estado === 'anulado') throw new ApiError(409, 'El consentimiento ya está anulado');
  const motivo = txt(datos.motivo, 500);
  if (existente.estado === 'firmado' && (!motivo || motivo.length < 5)) throw new ApiError(400, 'Para anular un consentimiento firmado escribí el motivo');
  const r = await query("UPDATE consentimientos SET estado='anulado', anulado_en=now(), anulado_motivo=$3 WHERE clinica_id=$1 AND id=$2 RETURNING *", [clinicaId, id, motivo]);
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'anular_consentimiento', modulo: 'pacientes', entidadId: id, detalle: { estadoAnterior: existente.estado, motivo },
  });
  return r.rows[0];
}

// ---- Recetas ----
async function listarRecetas(clinicaId, pacienteId) {
  return repo.listarRecetas(clinicaId, pacienteId);
}

async function obtenerReceta(clinicaId, id) {
  const receta = await repo.obtenerReceta(clinicaId, id);
  if (!receta) throw new ApiError(404, 'Receta no encontrada');
  return receta;
}

async function crearReceta(clinicaId, datos, actor) {
  const pacienteId = Number(datos.pacienteId);
  if (datos.items !== undefined && !Array.isArray(datos.items)) throw new ApiError(400, 'Indicá el paciente y al menos un medicamento');
  const items = (datos.items || []).filter((it) => it && typeof it === 'object').map((it) => ({
    medicamento: txt(it.medicamento, 200), concentracion: txt(it.concentracion, 60), presentacion: txt(it.presentacion, 100),
    dosis: txt(it.dosis, 100), frecuencia: txt(it.frecuencia, 100), duracion: txt(it.duracion, 100), via: txt(it.via, 60), indicaciones: txt(it.indicaciones, 500),
  })).filter((it) => it.medicamento);
  if (!pacienteId || !items.length) throw new ApiError(400, 'Indicá el paciente y al menos un medicamento');
  if (items.length > 20) throw new ApiError(400, 'Demasiados medicamentos en una receta');
  await verificarPaciente(clinicaId, pacienteId);
  const v = await vinculos(clinicaId, pacienteId, datos);
  const odontologoId = Number(datos.odontologoId) || actor.odontologoId || null;
  const receta = await repo.crearReceta(clinicaId, {
    pacienteId, odontologoId, fecha: fechaOk(datos.fecha), indicaciones: txt(datos.indicaciones, 2000), items,
    historiaClinicaId: v.historiaClinicaId, creadoPor: actor.id,
  });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_receta', modulo: 'pacientes', entidadId: receta.id, detalle: { pacienteId, items: items.map((i) => i.medicamento) },
  });
  return receta;
}

// Una receta emitida no se borra ni se edita: se anula con motivo.
async function anularReceta(clinicaId, id, { motivo }, actor) {
  const m = txt(motivo, 500);
  if (!m || m.length < 3) throw new ApiError(400, 'Escribí el motivo de la anulación');
  const r = await repo.obtenerReceta(clinicaId, id);
  if (!r) throw new ApiError(404, 'Receta no encontrada');
  if (r.estado === 'anulada') throw new ApiError(409, 'La receta ya está anulada');
  await query("UPDATE recetas SET estado='anulada', anulada_motivo=$3, anulada_por=$4, anulada_en=now() WHERE clinica_id=$1 AND id=$2", [clinicaId, id, m, actor.id]);
  await auditoria.registrar({ clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre, accion: 'anular_receta', modulo: 'pacientes', entidadId: id, detalle: { pacienteId: r.paciente_id, motivo: m } });
  return repo.obtenerReceta(clinicaId, id);
}

// ---- Lista de espera ----
async function listarListaEspera(clinicaId, filtros) {
  return repo.listarListaEspera(clinicaId, filtros);
}

async function crearListaEspera(clinicaId, datos, actor) {
  if (!datos.pacienteId) throw new ApiError(400, 'pacienteId es requerido');
  await verificarPaciente(clinicaId, datos.pacienteId);
  const d = { pacienteId: datos.pacienteId, tratamientoId: datos.tratamientoId || null, odontologoId: datos.odontologoId || null, prioridad: datos.prioridad || 'media', preferenciaDia: str(datos.preferenciaDia).trim() || null, preferenciaHorario: str(datos.preferenciaHorario).trim() || null, observaciones: str(datos.observaciones).trim().slice(0, 1000) || null };
  if (!require('../mensajes/espera').PRIORIDADES.includes(d.prioridad)) throw new ApiError(400, 'Prioridad inválida');
  if ((d.preferenciaDia || '').length > 40 || (d.preferenciaHorario || '').length > 40) throw new ApiError(400, 'La preferencia de día y la de horario admiten hasta 40 letras cada una');
  if (d.tratamientoId) await verificarReferencia(clinicaId, 'tratamientos', d.tratamientoId, 'Tratamiento');
  if (d.odontologoId) await verificarReferencia(clinicaId, 'odontologos', d.odontologoId, 'Odontólogo');
  const ya = await query("SELECT 1 FROM lista_espera WHERE clinica_id=$1 AND paciente_id=$2 AND estado IN ('esperando','contactado') AND tratamiento_id IS NOT DISTINCT FROM $3", [clinicaId, d.pacienteId, d.tratamientoId]);
  if (ya.rowCount) throw new ApiError(409, 'Ese paciente ya está en la lista de espera para lo mismo');
  const item = await repo.crearListaEspera(clinicaId, d);
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_lista_espera', modulo: 'agenda', entidadId: item.id,
  });
  return item;
}

async function actualizarEstadoListaEspera(clinicaId, id, estado, actor) {
  const ESTADOS_VALIDOS = ['esperando', 'contactado', 'asignado', 'cancelado'];
  if (!ESTADOS_VALIDOS.includes(estado)) throw new ApiError(400, `Estado inválido. Debe ser uno de: ${ESTADOS_VALIDOS.join(', ')}`);
  const existente = await repo.obtenerListaEsperaItem(clinicaId, id);
  if (!existente) throw new ApiError(404, 'Registro de lista de espera no encontrado');
  const item = await repo.actualizarEstadoListaEspera(clinicaId, id, estado);
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'actualizar_estado_lista_espera', modulo: 'agenda', entidadId: id, detalle: { estado },
  });
  return item;
}

// ---- Laboratorio ----
const ESTADOS_LABORATORIO = ['solicitado', 'enviado', 'en_proceso', 'recibido', 'controlado', 'instalado', 'rehacer', 'entregado', 'cancelado'];

async function listarLaboratorio(clinicaId, filtros) {
  return repo.listarLaboratorio(clinicaId, filtros);
}

async function crearLaboratorio(clinicaId, datos, actor) {
  if (!datos.pacienteId) throw new ApiError(400, 'pacienteId es requerido');
  await verificarPaciente(clinicaId, datos.pacienteId);
  const item = await repo.crearLaboratorio(clinicaId, datos);
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'crear_orden_laboratorio', modulo: 'clinica_ops', entidadId: item.id,
  });
  return item;
}

async function actualizarLaboratorio(clinicaId, id, datos, actor) {
  const existente = await repo.obtenerLaboratorioItem(clinicaId, id);
  if (!existente) throw new ApiError(404, 'Orden de laboratorio no encontrada');
  const campos = {};
  if (datos.estado !== undefined) {
    if (!ESTADOS_LABORATORIO.includes(datos.estado)) {
      throw new ApiError(400, `Estado inválido. Debe ser uno de: ${ESTADOS_LABORATORIO.join(', ')}`);
    }
    campos.estado = datos.estado;
    if (datos.estado === 'recibido' && !existente.fecha_recepcion) campos.fecha_recepcion = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.DOVA_TZ || 'America/Asuncion' }).format(new Date()); // día de Paraguay, no UTC
  }
  if (datos.fechaEstimada !== undefined) campos.fecha_estimada = datos.fechaEstimada;
  if (datos.costo !== undefined) campos.costo = datos.costo;
  if (datos.observaciones !== undefined) campos.observaciones = datos.observaciones;
  if (Object.keys(campos).length === 0) return existente;
  const item = await repo.actualizarLaboratorio(clinicaId, id, campos);
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'actualizar_orden_laboratorio', modulo: 'clinica_ops', entidadId: id, detalle: campos,
  });
  return item;
}

// ---- WhatsApp: SOLO prepara el mensaje y la URL wa.me. NUNCA envía nada
// automáticamente — no hay integración con la API de WhatsApp Business.
// El usuario hace clic y su propio WhatsApp (web o app) abre con el texto
// precargado; el envío real lo hace la persona, no el sistema. ----
const PLANTILLAS_WHATSAPP = {
  recordatorio_turno: (d) => `Hola ${d.pacienteNombre}! Te recordamos tu turno en ${d.clinicaNombre} el ${d.fecha} a las ${d.hora}. Ante cualquier duda o si necesitás reprogramar, respondé este mensaje. ¡Te esperamos!`,
  confirmacion_turno: (d) => `Hola ${d.pacienteNombre}, confirmamos tu turno en ${d.clinicaNombre} para el ${d.fecha} a las ${d.hora}. ¡Nos vemos pronto!`,
  seguimiento_post_tratamiento: (d) => `Hola ${d.pacienteNombre}! Queríamos saber cómo te sentís después de tu último tratamiento en ${d.clinicaNombre}. Si tenés alguna molestia o consulta, no dudes en escribirnos.`,
  presupuesto_pendiente: (d) => `Hola ${d.pacienteNombre}, te recordamos que tenés un presupuesto pendiente de aprobación en ${d.clinicaNombre}. Cualquier consulta, estamos a disposición.`,
  cuota_vencida: (d) => `Hola ${d.pacienteNombre}, te recordamos que tenés una cuota pendiente de pago en ${d.clinicaNombre}. Cualquier consulta sobre tu plan de pagos, escribinos.`,
  lista_espera_disponible: (d) => `Hola ${d.pacienteNombre}! Se liberó un turno que puede interesarte en ${d.clinicaNombre}. ¿Te gustaría que te lo reservemos?`,
};

async function listarPlantillasWhatsapp() {
  return Object.keys(PLANTILLAS_WHATSAPP);
}

async function prepararMensajeWhatsapp(clinicaId, datos, actor) {
  const { pacienteId, plantilla, telefono, ...extra } = datos;
  if (!telefono) throw new ApiError(400, 'telefono es requerido para preparar el mensaje');
  if (!PLANTILLAS_WHATSAPP[plantilla]) throw new ApiError(400, 'Plantilla de mensaje no reconocida');

  let pacienteNombre = extra.pacienteNombre;
  if (pacienteId && !pacienteNombre) {
    const r = await query('SELECT nombre FROM pacientes WHERE clinica_id=$1 AND id=$2', [clinicaId, pacienteId]);
    pacienteNombre = r.rows[0]?.nombre || 'paciente';
  }
  const clinicaRow = await query('SELECT nombre FROM clinicas WHERE id=$1', [clinicaId]);
  const clinicaNombre = clinicaRow.rows[0]?.nombre || 'la clínica';

  const texto = PLANTILLAS_WHATSAPP[plantilla]({ pacienteNombre, clinicaNombre, ...extra });
  const telefonoLimpio = require('../../utils/mensajes').normalizarTelefonoPy(telefono);
  if (!telefonoLimpio) throw new ApiError(400, 'El paciente no tiene un celular válido cargado');
  const urlWhatsapp = `https://wa.me/${telefonoLimpio}?text=${encodeURIComponent(texto)}`;

  await repo.registrarWhatsapp(clinicaId, { pacienteId, tipoMensaje: plantilla, usuarioId: actor.id });
  await auditoria.registrar({
    clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre,
    accion: 'preparar_mensaje_whatsapp', modulo: 'comunicacion', entidadId: pacienteId, detalle: { plantilla },
  });

  // IMPORTANTE: esto NO envía el mensaje. Solo devuelve el texto sugerido y
  // la URL de wa.me para que el usuario la abra y lo envíe él mismo.
  return { texto, urlWhatsapp, enviadoAutomaticamente: false };
}

async function listarHistorialWhatsapp(clinicaId, filtros) {
  return repo.listarWhatsapp(clinicaId, filtros);
}

module.exports = {
  huellaConsentimiento, verificarConsentimiento,
  listarFotos, crearFoto, eliminarFoto, actualizarFoto, archivo,
  listarEstudios, crearEstudio, eliminarEstudio, actualizarEstudio,
  listarConsentimientos, plantillasConsentimiento, crearConsentimiento, firmarConsentimiento, anularConsentimiento,
  listarRecetas, obtenerReceta, crearReceta, anularReceta,
  listarListaEspera, crearListaEspera, actualizarEstadoListaEspera,
  listarLaboratorio, crearLaboratorio, actualizarLaboratorio,
  listarPlantillasWhatsapp, prepararMensajeWhatsapp, listarHistorialWhatsapp,
};
