/* Sucursales de la clínica. La primera vez se crean dos: la actual (principal, que se queda con todo lo que ya existe) y la nueva.
   No se borran: se desactivan, y solo si no quedan turnos por delante, caja abierta ni stock. */
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria'); const sede = require('../../utils/sede'); const { hoyIso } = require('../../utils/recurso');

const mal = (m) => new ApiError(400, m);
const txt = (v, que, max, req) => { if (v === undefined || v === null || v === '') { if (req) throw mal(`Falta ${que}`); return null; } if (typeof v !== 'string') throw mal(`${que}: dato no válido`); const t = v.trim(); if (!t && req) throw mal(`Falta ${que}`); if (t.length > max) throw mal(`${que}: hasta ${max} caracteres`); return t || null; };
const ent = (v, que) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647 || typeof v === 'object') throw mal(`${que} no válido`); return n; };
const auditar = (cid, u, accion, id, detalle) => auditoria.registrar({ clinicaId: cid, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo: 'sucursales', entidadId: id, detalle });
const leer = (d) => ({ nombre: txt(d.nombre, 'el nombre', 80, true), direccion: txt(d.direccion, 'La dirección', 200), telefono: txt(d.telefono, 'El teléfono', 40) });

async function mias(cid, u) { const { lista, limitada } = await sede.permitidas(cid, u); return { sedes: lista.map(({ id, nombre }) => ({ id, nombre })), limitada, actual: sede.actual() }; }
async function listar(cid) {
  const { sedes, porUsuario } = await sede.deClinica(cid); const [sil, od, us] = await Promise.all([query('SELECT sede_id, count(*)::int n FROM sillones WHERE clinica_id=$1 AND activo GROUP BY 1', [cid]), query('SELECT id, nombre, sede_id AS "sedeId", sedes_dias AS dias FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY nombre', [cid]), query('SELECT u.id, u.nombre, r.nombre AS rol FROM usuarios u LEFT JOIN roles r ON r.id=u.rol_id WHERE u.clinica_id=$1 AND u.activo AND u.eliminado_en IS NULL ORDER BY u.nombre', [cid])]);
  return { sedes: sedes.map((s) => ({ ...s, sillones: (sil.rows.find((x) => x.sede_id === s.id) || { n: 0 }).n })), odontologos: od.rows, usuarios: us.rows.map((u) => ({ ...u, sedes: porUsuario.get(u.id) || [] })) };
}
async function insertar(cid, d, principal) { try { return (await query('INSERT INTO sedes (clinica_id, nombre, direccion, telefono, principal) VALUES ($1,$2,$3,$4,$5) RETURNING id', [cid, d.nombre, d.direccion, d.telefono, principal])).rows[0].id; } catch (e) { if (e.code === '23505') throw new ApiError(409, 'Ya hay una sucursal con ese nombre'); throw e; } }
// d.actual (solo la primera vez): nombre y datos del local que ya funciona.
async function crear(cid, d, u) {
  const nueva = leer(d); const id = await conCandado([`sedes:${cid}`, `caja:${cid}`], async () => {
    const hay = (await query('SELECT count(*)::int n FROM sedes WHERE clinica_id=$1', [cid])).rows[0].n; if (hay >= 30) throw new ApiError(409, 'Hasta 30 sucursales por clínica');
    if (!hay) {
      const base = leer(d.actual || {}); if (base.nombre.toLowerCase() === nueva.nombre.toLowerCase()) throw mal('Las dos sucursales tienen que tener nombres distintos'); const p = await insertar(cid, base, true);
      // Todo lo que existe hasta hoy es de la sucursal que ya funcionaba. Lo que no estaba en lotes pasa a un lote, para que el stock de cada una sume.
      await query(`INSERT INTO insumo_lotes (insumo_id, cantidad_inicial, cantidad_actual) SELECT i.id, i.stock_actual - x.s, i.stock_actual - x.s FROM insumos i CROSS JOIN LATERAL (SELECT COALESCE(sum(l.cantidad_actual),0) s FROM insumo_lotes l WHERE l.insumo_id=i.id) x WHERE i.clinica_id=$1 AND i.stock_actual > x.s`, [cid]);
      for (const t of ['sillones', 'odontologos', 'turnos', 'caja_aperturas', 'pagos', 'ordenes_compra']) await query(`UPDATE ${t} SET sede_id=$2 WHERE clinica_id=$1 AND sede_id IS NULL`, [cid, p]);
      for (const t of ['insumo_lotes', 'movimientos_inventario']) await query(`UPDATE ${t} x SET sede_id=$2 FROM insumos i WHERE i.id=x.insumo_id AND i.clinica_id=$1 AND x.sede_id IS NULL`, [cid, p]);
    }
    return insertar(cid, nueva, false);
  });
  await sede.cambio(cid); await auditar(cid, u, 'crear_sucursal', id, nueva); return { id };
}
async function buscar(cid, id) { const s = (await query('SELECT * FROM sedes WHERE id=$1 AND clinica_id=$2', [ent(id, 'La sucursal'), cid])).rows[0]; if (!s) throw new ApiError(404, 'Sucursal no encontrada'); return s; }
async function actualizar(cid, id, d, u) {
  const s = await buscar(cid, id); const v = leer(d); const activa = d.activa === undefined ? s.activa : d.activa === true;
  await conCandado([`sedes:${cid}`, `caja:${cid}`], async () => {
    if (s.activa && !activa) {
      if (s.principal) throw new ApiError(409, 'La principal no se desactiva'); const n = async (sql, p) => (await query(sql, p)).rows[0].n; const falta = [];
      const t = await n("SELECT count(*)::int n FROM turnos WHERE sede_id=$1 AND fecha >= $2 AND estado IN ('reservado','confirmado')", [s.id, hoyIso()]); if (t) falta.push(`${t} turno${t === 1 ? '' : 's'} por delante`);
      if (await n("SELECT count(*)::int n FROM caja_aperturas WHERE sede_id=$1 AND estado='abierta'", [s.id])) falta.push('la caja abierta'); const k = await n('SELECT count(DISTINCT insumo_id)::int n FROM insumo_lotes WHERE sede_id=$1 AND cantidad_actual > 0', [s.id]); if (k) falta.push(`${k} insumo${k === 1 ? '' : 's'} con stock`);
      if (falta.length) throw new ApiError(409, `Antes de desactivarla hay que resolver: ${falta.join(', ')}`, { codigo: 'SEDE_EN_USO' });
      await query('UPDATE sillones SET activo=false WHERE sede_id=$1', [s.id]);
    }
    try { await query('UPDATE sedes SET nombre=$2, direccion=$3, telefono=$4, activa=$5 WHERE id=$1', [s.id, v.nombre, v.direccion, v.telefono, activa]); } catch (e) { if (e.code === '23505') throw new ApiError(409, 'Ya hay una sucursal con ese nombre'); throw e; }
  });
  await sede.cambio(cid); await auditar(cid, u, 'editar_sucursal', s.id, { antes: { nombre: s.nombre, activa: s.activa }, despues: { ...v, activa } }); return { ok: true };
}
async function deUsuario(cid, id, d, u) {
  const uid = ent(id, 'El usuario'); if (!(await query('SELECT 1 FROM usuarios WHERE id=$1 AND clinica_id=$2 AND eliminado_en IS NULL', [uid, cid])).rowCount) throw new ApiError(404, 'Usuario no encontrado'); const { sedes } = await sede.deClinica(cid); if (!Array.isArray(d.sedes) || d.sedes.some((x) => !sedes.some((s) => s.id === x && s.activa))) throw mal('Elegí sucursales de la lista');
  if (uid === Number(u.id) && d.sedes.length) throw new ApiError(409, 'No podés limitarte a vos: pedile a otro administrador'); const l = [...new Set(d.sedes)];
  await conCandado(`sedes:usuario:${uid}`, async () => { await query('DELETE FROM usuario_sedes WHERE usuario_id=$1', [uid]); for (const s of l) await query('INSERT INTO usuario_sedes (usuario_id, sede_id) VALUES ($1,$2)', [uid, s]); }); await sede.cambio(cid); await auditar(cid, u, 'sucursales_de_usuario', uid, { sedes: l }); return { ok: true };
}
/* Dónde atiende cada profesional: una sucursal habitual y, si hace falta, otra para algunos días de la semana (0 = domingo).
   Los turnos ya dados no se mueven solos: se avisa cuántos quedan en otra sucursal. */
async function deOdontologo(cid, id, d, u) {
  const oid = ent(id, 'El profesional'); if (!(await query('SELECT 1 FROM odontologos WHERE id=$1 AND clinica_id=$2', [oid, cid])).rowCount) throw new ApiError(404, 'Profesional no encontrado'); const { sedes } = await sede.deClinica(cid); const ok = (x) => sedes.some((s) => s.id === x && s.activa); if (!ok(d.sedeId)) throw mal('Elegí la sucursal habitual');
  const dias = {}; if (d.dias !== undefined && (d.dias === null || typeof d.dias !== 'object' || Array.isArray(d.dias))) throw mal('Días no válidos'); for (const [k, v] of Object.entries(d.dias || {})) { if (!/^[0-6]$/.test(k) || !ok(v)) throw mal('Hay un día con una sucursal no válida'); if (v !== d.sedeId) dias[k] = v; }
  await query('UPDATE odontologos SET sede_id=$2, sedes_dias=$3 WHERE id=$1', [oid, d.sedeId, JSON.stringify(dias)]); await auditar(cid, u, 'sucursal_de_profesional', oid, { sedeId: d.sedeId, dias });
  const n = (await query("SELECT count(*)::int n FROM turnos WHERE odontologo_id=$1 AND fecha >= $2 AND estado IN ('reservado','confirmado') AND sede_id IS DISTINCT FROM dova_sede_dia(odontologo_id, fecha)", [oid, hoyIso()])).rows[0].n; return { ok: true, turnosEnOtra: n };
}
// Traslado: mueve lotes enteros o en parte (primero lo que vence antes), con su vencimiento. No cuenta como consumo ni como compra.
async function trasladar(cid, d, u) {
  const iid = ent(d.insumoId, 'El insumo'); const a = await buscar(cid, d.desde); const b = await buscar(cid, d.hasta); if (a.id === b.id) throw mal('Elegí dos sucursales distintas'); if (!b.activa) throw mal('La sucursal de destino no está activa'); const cant = Number(d.cantidad); if (!Number.isFinite(cant) || cant <= 0 || cant > 1e9 || typeof d.cantidad === 'object') throw mal('La cantidad tiene que ser mayor a cero');
  const nombre = await conCandado(`insumo:${iid}`, async () => {
    const i = (await query('SELECT nombre, dova_stock(id, stock_actual, $3::int)::float AS stock FROM insumos WHERE id=$1 AND clinica_id=$2', [iid, cid, a.id])).rows[0]; if (!i) throw new ApiError(404, 'Insumo no encontrado'); if (cant > i.stock) throw new ApiError(409, `En ${a.nombre} hay ${i.stock}`); let falta = cant;
    for (const l of (await query('SELECT * FROM insumo_lotes WHERE insumo_id=$1 AND sede_id=$2 AND cantidad_actual > 0 ORDER BY vencimiento ASC NULLS LAST, id', [iid, a.id])).rows) {
      if (falta <= 0) break; const x = Math.min(falta, Number(l.cantidad_actual)); falta -= x; await query('UPDATE insumo_lotes SET cantidad_actual=cantidad_actual-$2 WHERE id=$1', [l.id, x]);
      const y = (await query('SELECT id FROM insumo_lotes WHERE insumo_id=$1 AND sede_id=$2 AND lote IS NOT DISTINCT FROM $3 AND vencimiento IS NOT DISTINCT FROM $4 LIMIT 1', [iid, b.id, l.lote, l.vencimiento])).rows[0]; const dest = y ? (await query('UPDATE insumo_lotes SET cantidad_actual=cantidad_actual+$2, cantidad_inicial=cantidad_inicial+$2 WHERE id=$1 RETURNING id', [y.id, x])).rows[0].id : (await query('INSERT INTO insumo_lotes (insumo_id, lote, vencimiento, cantidad_inicial, cantidad_actual, sede_id) VALUES ($1,$2,$3,$4,$4,$5) RETURNING id', [iid, l.lote, l.vencimiento, x, b.id])).rows[0].id;
      for (const [s, lote, m] of [[a.id, l.id, `Traslado a ${b.nombre}`], [b.id, dest, `Traslado desde ${a.nombre}`]]) await query("INSERT INTO movimientos_inventario (insumo_id, tipo, cantidad, motivo, usuario_id, lote_id, sede_id) VALUES ($1,'traslado',$2,$3,$4,$5,$6)", [iid, x, m, u.id, lote, s]);
    }
    return i.nombre;
  });
  await auditar(cid, u, 'trasladar_insumo', iid, { insumo: nombre, cantidad: cant, desde: a.nombre, hasta: b.nombre }); return { ok: true };
}
// Comparación entre sucursales y total de la clínica. El total se calcula aparte, no sumando: así se nota si algo quedó sin sucursal.
async function comparar(cid, q) {
  const f = (v, def) => { if (v === undefined || v === '') return def; const d = new Date(`${v}T12:00:00Z`); if (typeof v !== 'string' || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw mal('Fecha no válida'); return v; }; const hasta = f(q.hasta, hoyIso()); const desde = f(q.desde, `${hasta.slice(0, 8)}01`); if (desde > hasta) throw mal('El período empieza después de terminar'); const tz = process.env.DOVA_TZ || 'America/Asuncion';
  const [t, p, k, c, m] = await Promise.all([
    query("SELECT sede_id s, grouping(sede_id) g, count(*) FILTER (WHERE estado='atendido')::int atendidos, count(*) FILTER (WHERE estado='no_asistio')::int faltas, count(*) FILTER (WHERE estado='cancelado')::int cancelados, count(DISTINCT paciente_id) FILTER (WHERE estado='atendido')::int pacientes, sum(duracion_minutos) FILTER (WHERE estado='atendido')::int minutos FROM turnos WHERE clinica_id=$1 AND fecha BETWEEN $2 AND $3 GROUP BY GROUPING SETS ((sede_id), ())", [cid, desde, hasta]),
    query("SELECT sede_id s, grouping(sede_id) g, sum(monto)::float8 cobrado, count(*)::int cobros FROM pagos WHERE clinica_id=$1 AND estado='pagado' AND (fecha AT TIME ZONE $4)::date BETWEEN $2 AND $3 GROUP BY GROUPING SETS ((sede_id), ())", [cid, desde, hasta, tz]),
    query('SELECT l.sede_id s, grouping(l.sede_id) g, sum(l.cantidad_actual * COALESCE(i.precio_compra,0))::float8 stock FROM insumo_lotes l JOIN insumos i ON i.id=l.insumo_id WHERE i.clinica_id=$1 AND i.activo GROUP BY GROUPING SETS ((l.sede_id), ())', [cid]),
    query("SELECT sede_id s, count(*)::int n FROM caja_aperturas WHERE clinica_id=$1 AND estado='abierta' GROUP BY 1", [cid]),
    query("SELECT m.sede_id s, grouping(m.sede_id) g, sum(m.cantidad * COALESCE(i.precio_compra,0))::float8 usado FROM movimientos_inventario m JOIN insumos i ON i.id=m.insumo_id WHERE i.clinica_id=$1 AND m.tipo='salida' AND (m.creado_en AT TIME ZONE $4)::date BETWEEN $2 AND $3 GROUP BY GROUPING SETS ((m.sede_id), ())", [cid, desde, hasta, tz])]);
  const armar = (s, filas) => { const x = filas.map((r) => r.rows.find((y) => (s === null ? y.g === 1 : y.g === 0 && y.s === s)) || {}); const at = x[0].atendidos || 0; const fa = x[0].faltas || 0; return { atendidos: at, faltas: fa, faltasPct: at + fa ? Math.round((fa / (at + fa)) * 1000) / 10 : null, cancelados: x[0].cancelados || 0, pacientes: x[0].pacientes || 0, horas: Math.round((x[0].minutos || 0) / 6) / 10, cobrado: x[1].cobrado || 0, cobros: x[1].cobros || 0, insumosUsados: x[3].usado || 0, stock: x[2].stock || 0 }; };
  const { sedes } = await sede.deClinica(cid); const orden = [t, p, k, m]; const por = sedes.map((s) => ({ id: s.id, nombre: s.nombre, activa: s.activa, cajaAbierta: c.rows.some((x) => x.s === s.id), ...armar(s.id, orden) })); return { desde, hasta, sedes: por, total: armar(null, orden) };
}
module.exports = { mias, listar, crear, actualizar, deUsuario, deOdontologo, trasladar, comparar };
