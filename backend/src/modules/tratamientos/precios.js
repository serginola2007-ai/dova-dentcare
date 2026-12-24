/* Actualizar precios de a muchos.
   - Destino: la lista base de la clínica (tratamientos.precio) o una lista de precios (convenio).
   - Regla: porcentaje (+/-) o monto fijo (+/-) y redondeo al múltiplo elegido.
   - Vista previa → aplicar ahora o programar para una fecha (se aplica sola ese día).
   - Deshacer: vuelve al precio anterior solo donde nadie lo cambió después.
   Presupuestos, planes de cuotas y cargos ya hechos guardan su propio precio: no cambian. */
const express = require('express');
const { query, getClient } = require('../../config/db');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const { hoyIso } = require('../../utils/recurso');

const REDONDEOS = [0, 100, 500, 1000, 5000, 10000];
const MAX_TRAT = 2000;

function permisoDe(usuario, listaId) {
  const p = usuario.permisos || [];
  return listaId ? p.includes('listas_precios.manage') : p.includes('tratamientos.manage');
}

function leerRegla(d) {
  const tipo = d.tipo === 'monto' ? 'monto' : (d.tipo === 'porcentaje' ? 'porcentaje' : null);
  if (!tipo) throw new ApiError(400, 'Elegí si el ajuste es por porcentaje o por monto');
  const valor = Number(d.valor);
  if (!Number.isFinite(valor) || valor === 0) throw new ApiError(400, 'Escribí cuánto sube o baja (distinto de cero)');
  if (tipo === 'porcentaje' && (valor < -90 || valor > 300)) throw new ApiError(400, 'El porcentaje va de -90% a +300%');
  if (tipo === 'monto' && Math.abs(valor) > 100000000) throw new ApiError(400, 'El monto es demasiado grande');
  const redondeo = Number(d.redondeo || 0);
  if (!REDONDEOS.includes(redondeo)) throw new ApiError(400, 'Redondeo no válido');
  return { tipo, valor: Math.round(valor * 100) / 100, redondeo };
}

function nuevoPrecio(actual, { tipo, valor, redondeo }) {
  let n = tipo === 'porcentaje' ? actual * (1 + valor / 100) : actual + valor;
  if (redondeo) n = Math.round(n / redondeo) * redondeo;
  else n = Math.round(n);
  return Math.max(0, n);
}

async function validarLista(clinicaId, listaId, cliente = { query }) {
  if (!listaId) return null;
  const r = await cliente.query('SELECT id, nombre FROM listas_precios WHERE clinica_id=$1 AND id=$2', [clinicaId, listaId]);
  if (!r.rowCount) throw new ApiError(404, 'Lista de precios no encontrada');
  return r.rows[0];
}

// Precios actuales del destino. En una lista, solo los tratamientos que ya tienen precio en ella.
async function actuales(clinicaId, listaId, { categoria, ids } = {}, cliente = { query }) {
  const filtroIds = Array.isArray(ids) ? ids.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX_TRAT) : null;
  const params = [clinicaId]; let extra = '';
  if (categoria) { params.push(categoria); extra += ` AND COALESCE(t.categoria,'') = $${params.length}`; }
  if (filtroIds) { params.push(filtroIds); extra += ` AND t.id = ANY($${params.length}::int[])`; }
  if (listaId) {
    params.push(listaId);
    return (await cliente.query(`SELECT t.id, t.nombre, t.categoria, li.precio::float AS precio
      FROM lista_precio_items li JOIN tratamientos t ON t.id=li.tratamiento_id AND t.clinica_id=li.clinica_id
      WHERE li.clinica_id=$1 AND t.activo ${extra} AND li.lista_id=$${params.length} ORDER BY t.categoria NULLS LAST, t.nombre`, params)).rows;
  }
  return (await cliente.query(`SELECT t.id, t.nombre, t.categoria, t.precio::float AS precio FROM tratamientos t
    WHERE t.clinica_id=$1 AND t.activo ${extra} ORDER BY t.categoria NULLS LAST, t.nombre`, params)).rows;
}

async function vistaPrevia(clinicaId, d, usuario) {
  const listaId = d.listaId ? Number(d.listaId) : null;
  if (!permisoDe(usuario, listaId)) throw new ApiError(403, 'No tenés permiso para cambiar estos precios');
  await validarLista(clinicaId, listaId);
  const regla = leerRegla(d);
  const filas = (await actuales(clinicaId, listaId, { categoria: d.categoria || null })).map((t) => {
    const nuevo = nuevoPrecio(t.precio, regla);
    return { tratamientoId: t.id, nombre: t.nombre, categoria: t.categoria, actual: t.precio, nuevo, diferencia: nuevo - t.precio };
  });
  return { regla, filas, cambian: filas.filter((f) => f.diferencia !== 0).length };
}

// Aplica la regla a los tratamientos elegidos, dentro de una transacción. Devuelve los ítems cambiados.
async function aplicarRegla(cliente, clinicaId, ajuste) {
  const filas = await actuales(clinicaId, ajuste.lista_id, { ids: ajuste.tratamiento_ids }, cliente);
  const regla = { tipo: ajuste.tipo, valor: Number(ajuste.valor), redondeo: ajuste.redondeo };
  const items = [];
  for (const t of filas) {
    const nuevo = nuevoPrecio(t.precio, regla);
    if (nuevo === t.precio) continue;
    if (ajuste.lista_id) await cliente.query('UPDATE lista_precio_items SET precio=$1 WHERE clinica_id=$2 AND lista_id=$3 AND tratamiento_id=$4', [nuevo, clinicaId, ajuste.lista_id, t.id]);
    else await cliente.query('UPDATE tratamientos SET precio=$1 WHERE clinica_id=$2 AND id=$3', [nuevo, clinicaId, t.id]);
    await cliente.query('INSERT INTO ajustes_precios_items (ajuste_id, tratamiento_id, antes, despues) VALUES ($1,$2,$3,$4)', [ajuste.id, t.id, t.precio, nuevo]);
    items.push({ tratamientoId: t.id, nombre: t.nombre, antes: t.precio, despues: nuevo });
  }
  await cliente.query("UPDATE ajustes_precios SET estado='aplicado', aplicado_en=now() WHERE id=$1", [ajuste.id]);
  return items;
}

async function crear(clinicaId, d, usuario) {
  const listaId = d.listaId ? Number(d.listaId) : null;
  if (!permisoDe(usuario, listaId)) throw new ApiError(403, 'No tenés permiso para cambiar estos precios');
  const regla = leerRegla(d);
  const ids = [...new Set((Array.isArray(d.tratamientoIds) ? d.tratamientoIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, MAX_TRAT);
  if (!ids.length) throw new ApiError(400, 'Elegí al menos un tratamiento');
  const motivo = d.motivo ? String(d.motivo).slice(0, 200) : null;
  let aplicarEl = null;
  if (d.aplicarEl) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.aplicarEl))) throw new ApiError(400, 'La fecha no es válida');
    aplicarEl = String(d.aplicarEl);
    if (aplicarEl <= hoyIso()) aplicarEl = null; // hoy o antes = ahora
  }
  const cliente = await getClient();
  try {
    await cliente.query('BEGIN');
    await validarLista(clinicaId, listaId, cliente);
    const propios = (await cliente.query('SELECT count(*)::int n FROM tratamientos WHERE clinica_id=$1 AND id = ANY($2::int[])', [clinicaId, ids])).rows[0].n;
    if (propios !== ids.length) throw new ApiError(400, 'Hay tratamientos que no son de esta clínica');
    const a = (await cliente.query(`INSERT INTO ajustes_precios (clinica_id, lista_id, tipo, valor, redondeo, tratamiento_ids, estado, aplicar_el, motivo, creado_por, creado_por_nombre)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [clinicaId, listaId, regla.tipo, regla.valor, regla.redondeo, ids, aplicarEl ? 'programado' : 'aplicado', aplicarEl, motivo, usuario.id, usuario.nombre])).rows[0];
    const items = aplicarEl ? [] : await aplicarRegla(cliente, clinicaId, a);
    await cliente.query('COMMIT');
    await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: aplicarEl ? 'precios_programados' : 'precios_actualizados', modulo: 'tratamientos', entidadId: a.id, detalle: { listaId, ...regla, tratamientos: ids.length, cambiados: items.length, aplicarEl, motivo } });
    return { id: a.id, estado: a.estado, aplicarEl, cambiados: items.length, items };
  } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e; } finally { cliente.release(); }
}

async function deshacer(clinicaId, id, usuario) {
  const cliente = await getClient();
  try {
    await cliente.query('BEGIN');
    const a = (await cliente.query('SELECT * FROM ajustes_precios WHERE clinica_id=$1 AND id=$2 FOR UPDATE', [clinicaId, id])).rows[0];
    if (!a) throw new ApiError(404, 'Ajuste no encontrado');
    if (!permisoDe(usuario, a.lista_id)) throw new ApiError(403, 'No tenés permiso para cambiar estos precios');
    if (a.estado === 'programado') {
      await cliente.query("UPDATE ajustes_precios SET estado='cancelado', deshecho_en=now() WHERE id=$1", [id]);
      await cliente.query('COMMIT');
      await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'precios_programados_cancelados', modulo: 'tratamientos', entidadId: id });
      return { estado: 'cancelado', revertidos: 0, conservados: 0 };
    }
    if (a.estado !== 'aplicado') throw new ApiError(409, 'Este ajuste ya se deshizo');
    const items = (await cliente.query('SELECT * FROM ajustes_precios_items WHERE ajuste_id=$1', [id])).rows;
    let revertidos = 0; const conservados = [];
    for (const it of items) {
      // Solo donde el precio sigue siendo el que dejó este ajuste (si alguien lo cambió después, se respeta).
      const r = a.lista_id
        ? await cliente.query('UPDATE lista_precio_items SET precio=$1 WHERE clinica_id=$2 AND lista_id=$3 AND tratamiento_id=$4 AND precio=$5', [it.antes, clinicaId, a.lista_id, it.tratamiento_id, it.despues])
        : await cliente.query('UPDATE tratamientos SET precio=$1 WHERE clinica_id=$2 AND id=$3 AND precio=$4', [it.antes, clinicaId, it.tratamiento_id, it.despues]);
      if (r.rowCount) revertidos++; else conservados.push(it.tratamiento_id);
    }
    await cliente.query("UPDATE ajustes_precios SET estado='deshecho', deshecho_en=now() WHERE id=$1", [id]);
    await cliente.query('COMMIT');
    await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'precios_deshechos', modulo: 'tratamientos', entidadId: id, detalle: { revertidos, conservados: conservados.length } });
    return { estado: 'deshecho', revertidos, conservados: conservados.length };
  } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); throw e; } finally { cliente.release(); }
}

async function historial(clinicaId) {
  const r = await query(`SELECT a.id, a.lista_id, l.nombre AS lista, a.tipo, a.valor::float, a.redondeo, a.estado, a.aplicar_el::text, a.motivo,
      a.creado_por_nombre, a.creado_en, a.aplicado_en, a.deshecho_en, cardinality(a.tratamiento_ids) AS elegidos,
      (SELECT count(*)::int FROM ajustes_precios_items i WHERE i.ajuste_id=a.id) AS cambiados
    FROM ajustes_precios a LEFT JOIN listas_precios l ON l.id=a.lista_id WHERE a.clinica_id=$1 ORDER BY a.id DESC LIMIT 50`, [clinicaId]);
  return r.rows;
}

async function detalle(clinicaId, id) {
  const a = (await query('SELECT id FROM ajustes_precios WHERE clinica_id=$1 AND id=$2', [clinicaId, id])).rows[0];
  if (!a) throw new ApiError(404, 'Ajuste no encontrado');
  return (await query('SELECT i.tratamiento_id AS "tratamientoId", t.nombre, i.antes::float, i.despues::float FROM ajustes_precios_items i JOIN tratamientos t ON t.id=i.tratamiento_id WHERE i.ajuste_id=$1 ORDER BY t.nombre', [id])).rows;
}

/** Aplica los ajustes programados cuya fecha llegó (todas las clínicas o una). Idempotente. */
async function aplicarProgramados(clinicaId = null) {
  const hoy = hoyIso();
  const pend = (await query(`SELECT id, clinica_id FROM ajustes_precios WHERE estado='programado' AND aplicar_el <= $1::date ${clinicaId ? 'AND clinica_id=$2' : ''} ORDER BY aplicar_el, id`, clinicaId ? [hoy, clinicaId] : [hoy])).rows;
  let aplicados = 0;
  for (const p of pend) {
    const cliente = await getClient();
    try {
      await cliente.query('BEGIN');
      const a = (await cliente.query("SELECT * FROM ajustes_precios WHERE id=$1 AND estado='programado' FOR UPDATE SKIP LOCKED", [p.id])).rows[0];
      if (!a) { await cliente.query('ROLLBACK'); continue; }
      const items = await aplicarRegla(cliente, a.clinica_id, a);
      await cliente.query('COMMIT');
      aplicados++;
      await auditoria.registrar({ clinicaId: a.clinica_id, usuarioNombre: 'DOVA (programado)', accion: 'precios_actualizados', modulo: 'tratamientos', entidadId: a.id, detalle: { programado: a.aplicar_el, cambiados: items.length } });
    } catch (e) { await cliente.query('ROLLBACK').catch(() => {}); console.error('[precios]', e.message); } finally { cliente.release(); }
  }
  return { aplicados };
}

const h = (fn) => (req, res, next) => Promise.resolve(fn(req)).then((r) => res.json(r)).catch(next);
const puedeAlguno = requirePermiso('tratamientos.manage', 'listas_precios.manage');
const router = express.Router();
router.post('/precios/vista-previa', puedeAlguno, h((req) => vistaPrevia(req.clinicaId, req.body || {}, req.usuario)));
router.post('/precios/ajustes', puedeAlguno, h((req) => crear(req.clinicaId, req.body || {}, req.usuario)));
router.get('/precios/ajustes', puedeAlguno, h((req) => historial(req.clinicaId)));
router.get('/precios/ajustes/:id', puedeAlguno, h((req) => detalle(req.clinicaId, Number(req.params.id) || 0)));
router.post('/precios/ajustes/:id/deshacer', puedeAlguno, h((req) => deshacer(req.clinicaId, Number(req.params.id) || 0, req.usuario)));

module.exports = { router, aplicarProgramados, nuevoPrecio, _internos: { leerRegla } };
