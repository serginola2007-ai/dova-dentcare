/* Órdenes de compra: solicitud → aprobación → recepción (una o varias) → stock.
   - Pide cualquiera que vea el inventario; aprueba, rechaza y cancela quien tiene `compras.aprobar`; recibe quien maneja stock.
   - Recibir usa la compra de siempre (inventario.crearCompra): entra al stock con lote y vencimiento y queda en Compras.
     Todo o nada, con candado de la orden: dos personas recibiendo a la vez no cargan dos veces.
   - Diferencias: lo que faltó queda pendiente (recibida en parte) o se cierra; lo que vino mal se anota y no entra al stock.
   Qué comprar (pronostico): consumo real, lo que vence antes de usarse, lo que ya está pedido y lo que tarda en llegar. */
const sede = require('../../utils/sede');
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');
const auditoria = require('../../utils/auditoria');
const inventario = require('./inventario.service');

const texto = (v, max) => { const t = typeof v === 'string' ? v.trim() : ''; return t ? t.slice(0, max) : null; };
const num2 = (n) => Math.round(Number(n) * 100) / 100;
const auditar = (clinicaId, u, accion, id, detalle) => auditoria.registrar({ clinicaId, usuarioId: u.id, usuarioNombre: u.nombre, accion, modulo: 'inventario', entidadId: id, detalle });

const CAB = `SELECT o.id, o.numero, o.estado, o.nota, o.motivo, o.proveedor_id AS "proveedorId", pr.nombre AS proveedor, pr.whatsapp AS "proveedorWhatsapp", pr.telefono AS "proveedorTelefono", o.solicitada_en AS "solicitadaEn", us.nombre AS "solicitadaPor",
    o.resuelta_en AS "resueltaEn", ur.nombre AS "resueltaPor", o.entrega_prevista::text AS "entregaPrevista", o.cerrada_en AS "cerradaEn",
    (SELECT COALESCE(sum(i.cantidad*i.precio_unitario),0)::float FROM orden_compra_items i WHERE i.orden_id=o.id) AS total, (SELECT count(*)::int FROM orden_compra_items i WHERE i.orden_id=o.id) AS cantidad
  FROM ordenes_compra o LEFT JOIN proveedores pr ON pr.id=o.proveedor_id LEFT JOIN usuarios us ON us.id=o.solicitada_por LEFT JOIN usuarios ur ON ur.id=o.resuelta_por`;
async function listar(clinicaId, q = {}) {
  const abiertas = q.abiertas === '1';
  return (await query(`${CAB} WHERE o.clinica_id=$1 ${abiertas ? "AND o.estado IN ('solicitada','aprobada','recibida_parcial')" : ''} ORDER BY o.numero DESC LIMIT 300`, [clinicaId])).rows;
}
async function obtener(clinicaId, id) {
  const o = (await query(`${CAB} WHERE o.clinica_id=$1 AND o.id=$2`, [clinicaId, Number(id) || 0])).rows[0];
  if (!o) throw new ApiError(404, 'Orden de compra no encontrada');
  o.items = (await query(`SELECT i.id, i.insumo_id AS "insumoId", n.nombre AS insumo, n.stock_actual::float AS stock, i.cantidad::float AS cantidad, i.precio_unitario::float AS precio, i.recibido::float AS recibido, n.precio_compra::float AS "precioAnterior"
      FROM orden_compra_items i JOIN insumos n ON n.id=i.insumo_id WHERE i.orden_id=$1 ORDER BY n.nombre`, [o.id])).rows;
  o.recepciones = (await query('SELECT r.id, r.compra_id AS "compraId", r.items, r.nota, r.creado_en AS fecha, u.nombre AS usuario FROM orden_recepciones r LEFT JOIN usuarios u ON u.id=r.usuario_id WHERE r.orden_id=$1 ORDER BY r.id', [o.id])).rows;
  return o;
}

async function leerItems(clinicaId, items) {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, 'Agregá al menos un insumo');
  if (items.length > 200) throw new ApiError(400, 'La orden tiene demasiados insumos');
  const vistos = new Set();
  const lista = items.map((x) => {
    const it = { insumoId: Number(x && x.insumoId), cantidad: num2(x && x.cantidad), precio: num2((x && x.precio) || 0) };
    if (!Number.isInteger(it.insumoId) || it.insumoId <= 0) throw new ApiError(400, 'Elegí el insumo de cada fila');
    if (vistos.has(it.insumoId)) throw new ApiError(400, 'Hay un insumo repetido: poné la cantidad total en una sola fila');
    vistos.add(it.insumoId);
    if (!(it.cantidad > 0) || it.cantidad > 1e6) throw new ApiError(400, 'Cada insumo necesita una cantidad mayor a cero');
    if (!(it.precio >= 0) || it.precio > 1e10) throw new ApiError(400, 'Hay un precio inválido');
    return it;
  });
  const ok = await query('SELECT id FROM insumos WHERE clinica_id=$1 AND id = ANY($2::int[]) AND activo', [clinicaId, [...vistos]]);
  if (ok.rowCount !== vistos.size) throw new ApiError(400, 'Hay un insumo que no es de esta clínica o está inactivo');
  return lista;
}
async function validarProveedor(clinicaId, id) {
  if (id === undefined || id === null || id === '') return null;
  const n = Number(id); const r = Number.isInteger(n) ? await query('SELECT 1 FROM proveedores WHERE clinica_id=$1 AND id=$2', [clinicaId, n]) : { rowCount: 0 };
  if (!r.rowCount) throw new ApiError(400, 'Proveedor no encontrado');
  return n;
}
const escribirItems = async (ordenId, items) => { for (const i of items) await query('INSERT INTO orden_compra_items (orden_id, insumo_id, cantidad, precio_unitario) VALUES ($1,$2,$3,$4)', [ordenId, i.insumoId, i.cantidad, i.precio]); };
const conPermiso = async (clinicaId, codigo) => {
  const repo = require('../auth/auth.repository'); const us = await query('SELECT id, rol_id FROM usuarios WHERE clinica_id=$1 AND activo AND eliminado_en IS NULL', [clinicaId]); const l = [];
  for (const u of us.rows) if ((await repo.getPermisosEfectivos(u.id, u.rol_id)).includes(codigo)) l.push(u.id);
  return l;
};
async function avisar(clinicaId, ids, titulo, mensaje, ordenId) {
  const n = require('../notificaciones/notificaciones.service');
  for (const id of ids) await n.notificar(clinicaId, id, { tipo: 'inventario', titulo, mensaje, entidad: 'orden_compra', entidadId: ordenId, ruta: 'inventario' }).catch((e) => console.error('[órdenes]', e.message));
}

async function crear(clinicaId, d, usuario) {
  const sid = await sede.elegida(clinicaId); const items = await leerItems(clinicaId, d.items); const prov = await validarProveedor(clinicaId, d.proveedorId);
  const id = await conCandado(`ordenes:${clinicaId}`, async () => {
    const r = await query('INSERT INTO ordenes_compra (clinica_id, numero, proveedor_id, nota, solicitada_por, sede_id) VALUES ($1,(SELECT COALESCE(max(numero),0)+1 FROM ordenes_compra WHERE clinica_id=$1),$2,$3,$4,$5) RETURNING id', [clinicaId, prov, texto(d.nota, 500), usuario.id, sid]);
    await escribirItems(r.rows[0].id, items); return r.rows[0].id;
  });
  const o = await obtener(clinicaId, id);
  await auditar(clinicaId, usuario, 'solicitar_compra', id, { numero: o.numero, items: items.length, total: o.total });
  if (!(usuario.permisos || []).includes('compras.aprobar')) await avisar(clinicaId, await conPermiso(clinicaId, 'compras.aprobar'), `${usuario.nombre} pide comprar ${o.cantidad} insumo${o.cantidad === 1 ? '' : 's'}`.slice(0, 150), `Orden N.º ${o.numero}. Revisala en Inventario → Órdenes de compra.`, id);
  return o;
}
const bloqueada = (id, fn) => conCandado(`orden:${Number(id)}`, fn);
async function editar(clinicaId, id, d, usuario) {
  return bloqueada(id, async () => {
    const o = await obtener(clinicaId, id);
    if (o.estado !== 'solicitada') throw new ApiError(409, 'Solo se modifica una orden que todavía no fue aprobada');
    const items = await leerItems(clinicaId, d.items); const prov = await validarProveedor(clinicaId, d.proveedorId);
    await query('DELETE FROM orden_compra_items WHERE orden_id=$1', [o.id]); await escribirItems(o.id, items);
    await query('UPDATE ordenes_compra SET proveedor_id=$2, nota=$3 WHERE id=$1', [o.id, prov, texto(d.nota, 500)]);
    const n = await obtener(clinicaId, id); await auditar(clinicaId, usuario, 'editar_orden_compra', o.id, { antes: o.total, despues: n.total }); return n;
  });
}
async function resolver(clinicaId, id, d, usuario) {
  const accion = d.accion;
  if (!['aprobar', 'rechazar', 'cancelar', 'cerrar'].includes(accion)) throw new ApiError(400, 'Acción inválida');
  const r = await bloqueada(id, async () => {
    const o = await obtener(clinicaId, id); const motivo = texto(d.motivo, 300);
    const desde = { aprobar: ['solicitada'], rechazar: ['solicitada'], cancelar: ['aprobada'], cerrar: ['recibida_parcial'] }[accion];
    if (!desde.includes(o.estado)) throw new ApiError(409, 'La orden cambió de estado. Actualizala para ver cómo está.');
    if (accion !== 'aprobar' && (!motivo || motivo.length < 3)) throw new ApiError(400, 'Escribí el motivo');
    if (accion === 'aprobar' && !o.proveedorId) throw new ApiError(400, 'Elegí el proveedor antes de aprobar');
    let entrega = null;
    if (accion === 'aprobar' && d.entregaPrevista) { if (!/^\d{4}-\d{2}-\d{2}$/.test(d.entregaPrevista) || d.entregaPrevista < hoyIso()) throw new ApiError(400, 'La fecha de entrega es inválida'); entrega = d.entregaPrevista; }
    const estado = { aprobar: 'aprobada', rechazar: 'rechazada', cancelar: 'cancelada', cerrar: 'recibida' }[accion];
    await query(`UPDATE ordenes_compra SET estado=$2::varchar, motivo=COALESCE($3::varchar, motivo), entrega_prevista=COALESCE($4::date, entrega_prevista), resuelta_por=CASE WHEN $5::boolean THEN $6::int ELSE resuelta_por END, resuelta_en=CASE WHEN $5::boolean THEN now() ELSE resuelta_en END,
        cerrada_en=CASE WHEN $2::varchar='aprobada' THEN NULL ELSE now() END WHERE id=$1`, [o.id, estado, motivo, entrega, ['aprobar', 'rechazar'].includes(accion), usuario.id]);
    await auditar(clinicaId, usuario, `${accion}_orden_compra`, o.id, { numero: o.numero, total: o.total, motivo }); return obtener(clinicaId, id);
  });
  if (['aprobar', 'rechazar'].includes(accion)) {
    const s = (await query('SELECT solicitada_por AS id FROM ordenes_compra WHERE id=$1', [r.id])).rows[0].id;
    if (s && Number(s) !== Number(usuario.id)) await avisar(clinicaId, [s], `Orden de compra N.º ${r.numero}: ${accion === 'aprobar' ? 'aprobada' : 'rechazada'}`, r.motivo && accion === 'rechazar' ? `Motivo: ${r.motivo}` : 'Ya se puede pedir al proveedor.', r.id);
  }
  return r;
}
/* d.items: [{ itemId, recibido, precio?, lote?, vencimiento?, rechazado?, motivo? }] · d.cerrar: lo que falta no va a llegar */
async function recibir(clinicaId, id, d, usuario) {
  return bloqueada(id, async () => {
    const o = await obtener(clinicaId, id);
    if (!['aprobada', 'recibida_parcial'].includes(o.estado)) throw new ApiError(409, 'Solo se recibe una orden aprobada y pendiente');
    if (!Array.isArray(d.items) || !d.items.length) throw new ApiError(400, 'Indicá qué llegó');
    const entran = []; const detalle = []; const vistos = new Set();
    for (const x of d.items) {
      const it = o.items.find((i) => i.id === Number(x && x.itemId)); if (!it || vistos.has(it.id)) throw new ApiError(400, 'Hay un renglón que no es de esta orden'); vistos.add(it.id);
      const rec = num2(x.recibido || 0); const mal = num2(x.rechazado || 0); const precio = x.precio === undefined || x.precio === null || x.precio === '' ? it.precio : num2(x.precio);
      if (!(rec >= 0) || !(mal >= 0) || !(precio >= 0) || rec > 1e6 || mal > 1e6 || precio > 1e10) throw new ApiError(400, `Revisá las cantidades de ${it.insumo}`);
      const pend = num2(it.cantidad - it.recibido);
      if (rec > pend) throw new ApiError(409, `De ${it.insumo} faltaban ${pend}: no se pueden recibir ${rec}. Si mandaron de más, cargá la diferencia en «Registrar compra».`);
      if (x.vencimiento && !/^\d{4}-\d{2}-\d{2}$/.test(x.vencimiento)) throw new ApiError(400, 'Vencimiento inválido');
      if (mal > 0 && !texto(x.motivo, 200)) throw new ApiError(400, `Escribí qué pasó con ${it.insumo} (${mal} con problemas)`);
      if (!rec && !mal) continue;
      if (rec) entran.push({ insumoId: it.insumoId, cantidad: rec, precioUnitario: precio, lote: texto(x.lote, 60) || undefined, vencimiento: x.vencimiento || undefined, itemId: it.id });
      detalle.push({ insumo: it.insumo, recibido: rec, pendienteAntes: pend, precioPedido: it.precio, precio, rechazado: mal, motivo: texto(x.motivo, 200), lote: texto(x.lote, 60), vencimiento: x.vencimiento || null });
    }
    if (!detalle.length) throw new ApiError(400, 'Indicá qué llegó');
    let compraId = null;
    if (entran.length) {
      const destino = (await query('SELECT sede_id s FROM ordenes_compra WHERE id=$1', [o.id])).rows[0].s; sede.exigir(destino, 'Esa orden'); // entra al stock de la sucursal que la pidió
      compraId = (await sede.en(destino, () => inventario.crearCompra(clinicaId, { proveedorId: o.proveedorId, items: entran }, usuario))).compraId;
      for (const e of entran) {
        await query('UPDATE orden_compra_items SET recibido=recibido+$2 WHERE id=$1', [e.itemId, e.cantidad]);
        if (e.precioUnitario > 0) await query('UPDATE insumos SET precio_compra=$2 WHERE id=$1', [e.insumoId, e.precioUnitario]);
      }
    }
    await query('INSERT INTO orden_recepciones (orden_id, compra_id, items, nota, usuario_id) VALUES ($1,$2,$3,$4,$5)', [o.id, compraId, JSON.stringify(detalle), texto(d.nota, 500), usuario.id]);
    const falta = (await query('SELECT 1 FROM orden_compra_items WHERE orden_id=$1 AND recibido < cantidad LIMIT 1', [o.id])).rowCount > 0;
    const estado = falta && d.cerrar !== true ? 'recibida_parcial' : 'recibida';
    await query("UPDATE ordenes_compra SET estado=$2::varchar, cerrada_en=CASE WHEN $2::varchar='recibida' THEN now() ELSE NULL END, motivo=CASE WHEN $3::boolean THEN 'Se cerró con faltantes' ELSE motivo END WHERE id=$1", [o.id, estado, falta && d.cerrar === true]);
    await auditar(clinicaId, usuario, 'recibir_orden_compra', o.id, { numero: o.numero, compraId, estado, items: detalle });
    return obtener(clinicaId, id);
  });
}

/* Qué comprar. Consumo diario = salidas de los últimos 90 días (o desde el primer movimiento, si es más nuevo; mínimo 14).
   No cuenta bajas por vencimiento, pérdidas ni ajustes. Resta de lo que hay lo que va a vencer sin llegar a usarse. */
async function pronostico(clinicaId, q = {}) {
  const cobertura = Math.min(180, Math.max(7, Number(q.cobertura) || 30)); const hoy = hoyIso();
  const r = await query(`SELECT i.id, i.nombre, i.categoria, dova_stock(i.id, i.stock_actual, $2::int)::float AS stock, i.stock_minimo::float AS minimo, i.dias_reposicion AS repo, i.precio_compra::float AS precio, i.proveedor_id AS prov, p.nombre AS proveedor,
      COALESCE(m.usado,0)::float AS usado, m.desde, COALESCE(m.reciente,0)::float AS reciente,
      COALESCE((SELECT json_agg(json_build_object('v', l.vencimiento, 'c', l.cantidad_actual::float) ORDER BY l.vencimiento NULLS LAST) FROM insumo_lotes l WHERE l.insumo_id=i.id AND l.cantidad_actual > 0 AND ($2::int IS NULL OR l.sede_id=$2)),'[]'::json) AS lotes,
      COALESCE((SELECT sum(oi.cantidad-oi.recibido) FROM orden_compra_items oi JOIN ordenes_compra o ON o.id=oi.orden_id AND o.estado IN ('solicitada','aprobada','recibida_parcial') WHERE oi.insumo_id=i.id AND ($2::int IS NULL OR o.sede_id=$2)),0)::float AS pedido
    FROM insumos i LEFT JOIN proveedores p ON p.id=i.proveedor_id
    LEFT JOIN LATERAL (SELECT sum(m.cantidad) FILTER (WHERE m.tipo='salida' AND m.creado_en > now() - interval '90 days') - COALESCE(sum(m.cantidad) FILTER (WHERE m.tipo='entrada' AND m.motivo LIKE 'Devolución del turno%' AND m.creado_en > now() - interval '90 days'),0) AS usado,
        sum(m.cantidad) FILTER (WHERE m.tipo='salida' AND m.creado_en > now() - interval '30 days') AS reciente, min(m.creado_en) AS desde FROM movimientos_inventario m WHERE m.insumo_id=i.id AND ($2::int IS NULL OR m.sede_id=$2)) m ON true
    WHERE i.clinica_id=$1 AND i.activo ORDER BY i.nombre`, [clinicaId, sede.actual()]);
  // Turnos ya agendados: lo que van a usar según el kit de su tratamiento más el kit base.
  const ag = await query(`SELECT k.insumo_id AS id, sum(k.cantidad)::float AS c FROM turnos t JOIN tratamiento_kits k ON k.tratamiento_id=t.tratamiento_id WHERE t.clinica_id=$1 AND t.fecha BETWEEN $2::date AND $2::date + $3::int AND t.estado IN ('reservado','confirmado') AND ($4::int IS NULL OR t.sede_id=$4) GROUP BY 1
    UNION ALL SELECT (b->>'insumoId')::int, sum((b->>'cantidad')::numeric)::float FROM turnos t JOIN clinicas c ON c.id=t.clinica_id CROSS JOIN LATERAL jsonb_array_elements(COALESCE(c.kit_base::jsonb,'[]')) b WHERE t.clinica_id=$1 AND t.fecha BETWEEN $2::date AND $2::date + $3::int AND t.estado IN ('reservado','confirmado') AND ($4::int IS NULL OR t.sede_id=$4) GROUP BY 1`, [clinicaId, hoy, cobertura, sede.actual()]);
  const agendado = new Map(); for (const x of ag.rows) agendado.set(x.id, (agendado.get(x.id) || 0) + x.c);
  const sumar = (n) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const items = r.rows.map((i) => {
    const dias = Math.min(90, Math.max(14, i.desde ? Math.ceil((Date.now() - new Date(i.desde).getTime()) / 86400000) : 90));
    const diario = Math.max(0, i.usado) / dias; const demanda = Math.max(diario * cobertura, agendado.get(i.id) || 0);
    // Se usa primero lo que vence antes: de cada lote alcanza a usarse lo que se consume hasta su vencimiento.
    let usable = 0; let porVencer = 0; let enLotes = 0;
    for (const l of i.lotes) { enLotes += l.c; if (!l.v) { usable += l.c; continue; } const faltan = Math.floor((Date.parse(l.v) - Date.parse(hoy)) / 86400000); const ok = faltan < 0 ? 0 : diario > 0 ? Math.min(l.c, Math.max(0, diario * faltan - usable)) : l.c; usable += ok; porVencer += l.c - ok; }
    usable += Math.max(0, i.stock - enLotes); // stock sin lote cargado
    const alcanza = diario > 0 ? Math.floor(usable / diario) : null;
    const cantidad = Math.max(0, Math.ceil(num2(diario * i.repo + demanda + i.minimo - usable - i.pedido)));
    const necesita = (alcanza !== null && alcanza <= i.repo + 7) || usable <= i.minimo;
    const motivo = i.stock <= 0 ? 'Sin stock' : alcanza !== null && alcanza <= i.repo ? `Se acaba en ${alcanza} día${alcanza === 1 ? '' : 's'} y tarda ${i.repo} en llegar` : usable <= i.minimo ? 'En el mínimo o por debajo' : alcanza !== null && necesita ? `Alcanza para ${alcanza} días` : null;
    return { insumoId: i.id, insumo: i.nombre, categoria: i.categoria, stock: i.stock, minimo: i.minimo, consumoDiario: num2(diario), consumoMes: num2(diario * 30), agendado: num2(agendado.get(i.id) || 0), alcanza, porVencer: num2(porVencer), pedido: i.pedido, reposicion: i.repo,
      cantidad: necesita ? cantidad : 0, pedirAntesDe: alcanza === null ? null : sumar(Math.max(0, alcanza - i.repo)), urgente: necesita && cantidad > 0 && (i.stock <= 0 || (alcanza !== null && alcanza <= i.repo)), motivo, proveedorId: i.prov, proveedor: i.proveedor, precio: i.precio, diasConDatos: i.usado > 0 ? dias : 0 };
  });
  return { cobertura, items: items.sort((a, b) => (b.urgente - a.urgente) || ((b.cantidad > 0) - (a.cantidad > 0)) || a.insumo.localeCompare(b.insumo)) };
}

module.exports = { listar, obtener, crear, editar, resolver, recibir, pronostico };
