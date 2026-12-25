/* Presupuesto interactivo: versiones, alternativas y respuesta del paciente ítem por ítem.
   Al aceptar una parte, el presupuesto queda SOLO con lo aceptado (así cuotas, facturas, planes y deuda usan el
   importe acordado, como siempre) y la propuesta completa, con lo que no aceptó, queda en presupuesto_versiones.
   Todo corre con el candado de la cuenta del presupuesto: no se cruza con un cobro, una cancelación u otra respuesta. */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const repo = require('./presupuestos.repository');

const candado = (id, fn) => conCandado(`presupuesto:cuenta:${Number(id)}`, fn);
const redondo = (n) => Math.max(0, Math.round(n * 100) / 100);
const limpio = (t, max) => (typeof t === 'string' ? t.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, max) : ''); // eslint-disable-line no-control-regex
const subtotal = (i) => Number(i.cantidad) * Number(i.precio_unitario);

function foto(p, aceptados = null) {
  return {
    total: Number(p.total), descuento: Number(p.descuento), vencimiento: p.vencimiento, observaciones: p.observaciones || null,
    items: p.items.map((i) => ({ id: i.id, tratamientoId: i.tratamiento_id, descripcion: i.descripcion, pieza: i.pieza, cantidad: Number(i.cantidad), precio: Number(i.precio_unitario), alternativa: i.alternativa || null, ...(aceptados ? { aceptado: aceptados.has(i.id) } : {}) })),
  };
}
async function guardarVersion(p, version, motivo, contenido, { quien, porPaciente = false, ip = null }) {
  await query('INSERT INTO presupuesto_versiones (presupuesto_id, version, motivo, contenido, quien, por_paciente, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [p.id, version, motivo, JSON.stringify(contenido), String(quien).slice(0, 150), porPaciente, ip ? String(ip).slice(0, 64) : null]);
}
// Presupuestos de antes de esta función: su foto original se guarda la primera vez que cambian.
async function asegurarPrimera(p) {
  const hay = await query('SELECT 1 FROM presupuesto_versiones WHERE presupuesto_id=$1 LIMIT 1', [p.id]);
  if (!hay.rowCount) await guardarVersion(p, p.version, 'creado', foto(p), { quien: 'Registro inicial' });
}
async function versiones(clinicaId, id) {
  if (!(await repo.obtenerPorId(clinicaId, id))) throw new ApiError(404, 'Presupuesto no encontrado');
  return (await query('SELECT version, motivo, contenido, quien, por_paciente AS "porPaciente", creado_en AS fecha FROM presupuesto_versiones WHERE presupuesto_id=$1 ORDER BY version DESC', [Number(id)])).rows;
}

// Qué ítems quedan si se acepta esta selección: existe, no está vacía y hay como mucho uno por grupo de alternativas.
function validarSeleccion(items, ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new ApiError(400, 'Elegí al menos un tratamiento');
  const sel = new Set(ids.map(Number)); const porId = new Map(items.map((i) => [i.id, i]));
  const grupos = new Set();
  for (const id of sel) {
    const i = porId.get(id);
    if (!i) throw new ApiError(409, 'El presupuesto cambió. Actualizá la página y revisalo de nuevo.');
    if (i.alternativa) { if (grupos.has(i.alternativa)) throw new ApiError(400, 'De las opciones alternativas se puede elegir una sola'); grupos.add(i.alternativa); }
  }
  return sel;
}
const hayAlternativas = (items) => { const v = items.map((i) => i.alternativa).filter(Boolean); return new Set(v).size < v.length; };

/* Acepta los ítems elegidos. Dentro del candado. */
async function aceptar(p, ids, autor) {
  const sel = validarSeleccion(p.items, ids);
  const fuera = p.items.filter((i) => !sel.has(i.id));
  const total = redondo(p.items.filter((i) => sel.has(i.id)).reduce((s, i) => s + subtotal(i), 0) * (1 - Number(p.descuento || 0) / 100));
  if (fuera.length) {
    const cobrado = Number((await query("SELECT COALESCE(sum(monto),0) s FROM pagos WHERE presupuesto_id=$1 AND estado='pagado'", [p.id])).rows[0].s);
    if (cobrado > total) throw new ApiError(409, 'Este presupuesto ya tiene cobros por más que lo elegido. Resolvelo con la clínica.');
    const usado = await query(`SELECT 1 FROM factura_items WHERE presupuesto_item_id = ANY($1::int[]) UNION ALL SELECT 1 FROM planes_tratamiento WHERE presupuesto_item_id = ANY($1::int[])
      UNION ALL SELECT 1 FROM planes_pago WHERE presupuesto_id=$2 AND estado='activo' UNION ALL SELECT 1 FROM facturas WHERE presupuesto_id=$2 AND estado<>'anulada' LIMIT 1`, [fuera.map((i) => i.id), p.id]);
    if (usado.rowCount) throw new ApiError(409, 'Este presupuesto ya tiene cuotas, facturas o tratamientos en curso: no se puede aceptar en parte.');
  }
  await asegurarPrimera(p);
  await query('DELETE FROM presupuesto_items WHERE presupuesto_id=$1 AND NOT (id = ANY($2::int[]))', [p.id, [...sel]]);
  await query("UPDATE presupuestos SET estado='aceptado', total=$2, version=version+1, actualizado_en=now() WHERE id=$1", [p.id, total]);
  await guardarVersion(p, p.version + 1, 'aceptado', { ...foto(p, sel), totalAceptado: total, ...(autor.extra || {}) }, autor);
  return { total, aceptados: sel.size, noAceptados: fuera.length };
}

// Desde DOVA: aceptar una parte (o elegir la alternativa) por lo que dijo el paciente.
async function aceptarDesdeClinica(clinicaId, id, ids, usuario) {
  return candado(id, async () => {
    const p = await repo.obtenerPorId(clinicaId, Number(id));
    if (!p) throw new ApiError(404, 'Presupuesto no encontrado');
    if (!['borrador', 'enviado'].includes(p.estado)) throw new ApiError(409, 'Solo se acepta un presupuesto en borrador o enviado');
    const r = await aceptar(p, ids, { quien: usuario.nombre });
    await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'cambiar_estado', modulo: 'presupuestos', entidadId: p.id, detalle: { antes: p.estado, despues: 'aceptado', ...r } });
    return repo.obtenerPorId(clinicaId, p.id);
  });
}

// Editar: solo mientras no fue respondido y sin plata ni facturas encima. Deja la versión anterior guardada.
async function editar(clinicaId, id, datos, usuario) {
  return candado(id, async () => {
    const p = await repo.obtenerPorId(clinicaId, Number(id));
    if (!p) throw new ApiError(404, 'Presupuesto no encontrado');
    if (!['borrador', 'enviado', 'vencido'].includes(p.estado)) throw new ApiError(409, 'Un presupuesto ya respondido no se modifica: hacé uno nuevo.');
    if (datos.version !== undefined && Number(datos.version) !== p.version) throw new ApiError(409, 'Alguien más cambió este presupuesto (o el paciente ya lo respondió). Actualizalo y revisá los cambios.');
    const usado = await query(`SELECT 1 FROM pagos WHERE presupuesto_id=$1 AND estado='pagado' UNION ALL SELECT 1 FROM facturas WHERE presupuesto_id=$1 AND estado<>'anulada'
      UNION ALL SELECT 1 FROM planes_pago WHERE presupuesto_id=$1 AND estado='activo' UNION ALL SELECT 1 FROM planes_tratamiento WHERE presupuesto_id=$1 LIMIT 1`, [p.id]);
    if (usado.rowCount) throw new ApiError(409, 'Este presupuesto ya tiene cobros, facturas o tratamientos: no se modifica. Hacé uno nuevo.');
    await asegurarPrimera(p);
    const total = repo.calcularTotal(datos.items, datos.descuento);
    await query('DELETE FROM presupuesto_items WHERE presupuesto_id=$1', [p.id]);
    await repo.insertarItems(p.id, datos.items);
    await query(`UPDATE presupuestos SET total=$2, descuento=$3, vencimiento=$4, observaciones=$5, odontologo_id=$6, imagenes=$7, version=version+1,
        estado=CASE WHEN estado='vencido' THEN 'borrador' ELSE estado END, actualizado_en=now() WHERE id=$1`,
    [p.id, total, datos.descuento || 0, datos.vencimiento || null, datos.observaciones || null, datos.odontologoId || null, JSON.stringify(datos.imagenes === undefined ? p.imagenes : datos.imagenes)]);
    const nuevo = await repo.obtenerPorId(clinicaId, p.id);
    await guardarVersion(nuevo, nuevo.version, 'editado', foto(nuevo), { quien: usuario.nombre });
    await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'editar', modulo: 'presupuestos', entidadId: p.id, detalle: { version: nuevo.version, antes: Number(p.total), despues: total } });
    return nuevo;
  });
}

// Fotos y estudios de la ficha de ESTE paciente que se le muestran en la propuesta.
async function validarImagenes(clinicaId, pacienteId, lista) {
  if (lista === undefined) return undefined;
  if (!Array.isArray(lista) || lista.length > 8) throw new ApiError(400, 'Se pueden mostrar hasta 8 imágenes');
  const out = [];
  for (const x of lista) {
    const tipo = x && x.tipo; const id = Number(x && x.id);
    if (!['foto', 'estudio'].includes(tipo) || !Number.isInteger(id)) throw new ApiError(400, 'Imagen inválida');
    const r = await query(`SELECT 1 FROM ${tipo === 'foto' ? 'fotos_clinicas' : 'estudios'} WHERE id=$1 AND clinica_id=$2 AND paciente_id=$3`, [id, clinicaId, pacienteId]);
    if (!r.rowCount) throw new ApiError(404, 'Esa imagen no es de este paciente');
    out.push({ tipo, id });
  }
  return out;
}

/* ------------------------------------------------------------ financiación (simulación para el paciente) */
const leerFinanciacion = (f) => ({ activa: !!(f && f.activa), cuotas: Array.isArray(f && f.cuotas) ? f.cuotas : [], entrega: Number(f && f.entrega) || 0 });
async function financiacion(clinicaId) { return leerFinanciacion((await query('SELECT financiacion FROM clinicas WHERE id=$1', [clinicaId])).rows[0].financiacion); }
async function guardarFinanciacion(clinicaId, d, usuario) {
  if (typeof d.activa !== 'boolean') throw new ApiError(400, 'Indicá si se muestran las cuotas');
  const cuotas = [...new Set((Array.isArray(d.cuotas) ? d.cuotas : []).map(Number))].sort((a, b) => a - b);
  if (cuotas.some((n) => !Number.isInteger(n) || n < 2 || n > 60) || cuotas.length > 8 || (d.activa && !cuotas.length)) throw new ApiError(400, 'Las cuotas van de 2 a 60 (hasta 8 opciones)');
  const entrega = Number(d.entrega || 0);
  if (!(entrega >= 0 && entrega <= 90)) throw new ApiError(400, 'La entrega va de 0 a 90 %');
  await query('UPDATE clinicas SET financiacion=$2 WHERE id=$1', [clinicaId, JSON.stringify({ activa: d.activa, cuotas, entrega })]);
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'config_financiacion', modulo: 'presupuestos', detalle: { activa: d.activa, cuotas, entrega } });
  return financiacion(clinicaId);
}

/* ------------------------------------------------------------ paciente (enlace privado de Mi pago) */
async function paraPaciente(clinicaId, pacienteId) {
  const ps = (await query(`SELECT p.id, p.fecha::text AS fecha, p.vencimiento::text AS vencimiento, p.total, p.descuento, p.version, p.imagenes, p.observaciones, o.nombre AS odontologo
      FROM presupuestos p LEFT JOIN odontologos o ON o.id=p.odontologo_id
     WHERE p.clinica_id=$1 AND p.paciente_id=$2 AND p.estado='enviado' AND (p.vencimiento IS NULL OR p.vencimiento >= current_date) ORDER BY p.fecha DESC, p.id DESC LIMIT 10`, [clinicaId, pacienteId])).rows;
  if (!ps.length) return { presupuestos: [], financiacion: null };
  const its = (await query('SELECT id, presupuesto_id, descripcion, pieza, cantidad, precio_unitario, alternativa FROM presupuesto_items WHERE presupuesto_id = ANY($1::int[]) ORDER BY id', [ps.map((p) => p.id)])).rows;
  const f = await financiacion(clinicaId);
  return {
    financiacion: f.activa ? { cuotas: f.cuotas, entrega: f.entrega } : null,
    presupuestos: ps.map((p) => ({
      id: p.id, fecha: p.fecha, vencimiento: p.vencimiento, total: Number(p.total), descuento: Number(p.descuento), version: p.version, odontologo: p.odontologo, imagenes: (p.imagenes || []).length,
      items: its.filter((i) => i.presupuesto_id === p.id).map((i) => ({ id: i.id, descripcion: i.descripcion, pieza: i.pieza, cantidad: Number(i.cantidad), subtotal: subtotal(i), alternativa: i.alternativa || null })),
    })),
  };
}
async function delPaciente(clinicaId, pacienteId, id) {
  const p = await repo.obtenerPorId(clinicaId, Number(id) || 0);
  if (!p || Number(p.paciente_id) !== Number(pacienteId)) throw new ApiError(404, 'Presupuesto no encontrado');
  return p;
}
/* d: { respuesta: 'aceptar'|'rechazar', items, version, nombre, acepta, cuotas, nota } */
async function responderPaciente({ clinicaId, pacienteId, ip }, id, d) {
  const nombre = limpio(d.nombre, 120); const nota = limpio(d.nota, 500);
  if (nombre.length < 5 || !nombre.includes(' ')) throw new ApiError(400, 'Escribí tu nombre y apellido');
  if (d.respuesta === 'aceptar' && d.acepta !== true) throw new ApiError(400, 'Marcá que estás de acuerdo para confirmar');
  let cuotas = null;
  if (d.cuotas !== undefined && d.cuotas !== null && d.cuotas !== '') {
    const f = await financiacion(clinicaId); cuotas = Number(d.cuotas);
    if (!f.activa || !f.cuotas.includes(cuotas)) throw new ApiError(400, 'Esa cantidad de cuotas no está disponible');
  }
  return candado(id, async () => {
    const p = await delPaciente(clinicaId, pacienteId, id);
    if (p.estado !== 'enviado') throw new ApiError(409, 'Este presupuesto ya no está esperando respuesta');
    if (Number(d.version) !== p.version) throw new ApiError(409, 'La clínica actualizó este presupuesto. Actualizá la página y revisalo de nuevo.');
    const vencido = (await query('SELECT vencimiento < current_date AS v FROM presupuestos WHERE id=$1', [p.id])).rows[0].v;
    if (vencido) throw new ApiError(409, 'Este presupuesto venció. Pedile a la clínica que lo actualice.');
    const autor = { quien: nombre, porPaciente: true, ip, extra: { cuotas, nota: nota || null } };
    let r;
    if (d.respuesta === 'rechazar') {
      const cobrado = await query("SELECT 1 FROM pagos WHERE presupuesto_id=$1 AND estado='pagado' LIMIT 1", [p.id]);
      if (cobrado.rowCount) throw new ApiError(409, 'Este presupuesto ya tiene pagos. Escribile a la clínica.');
      await asegurarPrimera(p);
      await query("UPDATE presupuestos SET estado='rechazado', version=version+1, actualizado_en=now() WHERE id=$1", [p.id]);
      await guardarVersion(p, p.version + 1, 'rechazado', { ...foto(p, new Set()), ...autor.extra }, autor);
      r = { total: 0, aceptados: 0, noAceptados: p.items.length };
    } else r = await aceptar(p, d.items, autor);
    await auditoria.registrar({ clinicaId, usuarioId: null, usuarioNombre: 'Paciente (enlace privado)', accion: d.respuesta === 'rechazar' ? 'rechazar_presupuesto_web' : 'aceptar_presupuesto_web', modulo: 'presupuestos', entidadId: p.id, detalle: { ...r, cuotas, firmo: nombre } });
    return { ...r, cuotas, nota, paciente: `${p.paciente_nombre} ${p.paciente_apellido}`.trim() };
  });
}
async function imagen(clinicaId, pacienteId, id, n) {
  const p = await delPaciente(clinicaId, pacienteId, id);
  const x = p.estado === 'enviado' && (p.imagenes || [])[Number(n)];
  if (!x) throw new ApiError(404, 'Imagen no encontrada');
  return require('../clinico-extras/extras.service').archivo(clinicaId, x.tipo === 'foto' ? 'fotos' : 'estudios', x.id);
}

module.exports = { foto, guardarVersion, versiones, hayAlternativas, aceptarDesdeClinica, editar, validarImagenes, financiacion, guardarFinanciacion, paraPaciente, responderPaciente, imagen };
