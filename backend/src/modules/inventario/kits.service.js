/* Kits de insumos por tratamiento. Al registrar una sesión realizada de un plan cuyo tratamiento
   tiene kit, el stock se descuenta solo (cada insumo con su movimiento y auditoría, igual que una
   carga a mano). Si falta stock de algún insumo, la sesión se registra igual y se avisa qué no se
   pudo descontar. Nunca descuenta dos veces la misma sesión. */
const sede = require('../../utils/sede');
const { query, conCandado } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const inventario = require('./inventario.service');
const alertas = require('../../utils/alertas');

const MAX_ITEMS = 40;

async function exigirTratamiento(clinicaId, tratamientoId) {
  const id = Number(tratamientoId);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'Tratamiento inválido');
  const t = (await query('SELECT id, nombre FROM tratamientos WHERE id=$1 AND clinica_id=$2', [id, clinicaId])).rows[0];
  if (!t) throw new ApiError(404, 'Tratamiento no encontrado');
  return t;
}

async function itemsDe(clinicaId, tratamientoId) {
  return (await query(
    `SELECT k.insumo_id AS "insumoId", i.nombre AS insumo, k.cantidad::float AS cantidad, dova_stock(i.id, i.stock_actual, $3::int)::float AS "stockActual", i.stock_minimo::float AS "stockMinimo", i.activo
       FROM tratamiento_kits k JOIN insumos i ON i.id=k.insumo_id
      WHERE k.clinica_id=$1 AND k.tratamiento_id=$2 ORDER BY i.nombre`, [clinicaId, tratamientoId, sede.actual()])).rows;
}

/** Todos los tratamientos con la cantidad de insumos de su kit. */
async function resumen(clinicaId) {
  return (await query(
    `SELECT t.id, t.nombre, t.categoria, t.activo, count(k.id)::int AS insumos
       FROM tratamientos t LEFT JOIN tratamiento_kits k ON k.tratamiento_id=t.id AND k.clinica_id=t.clinica_id
      WHERE t.clinica_id=$1 GROUP BY t.id ORDER BY t.activo DESC, t.nombre`, [clinicaId])).rows;
}

async function obtener(clinicaId, tratamientoId) {
  const t = await exigirTratamiento(clinicaId, tratamientoId);
  return { tratamientoId: t.id, tratamiento: t.nombre, items: await itemsDe(clinicaId, t.id) };
}

/** Reemplaza el kit completo. items: [{ insumoId, cantidad }] (vacío = sin kit). */
async function guardar(clinicaId, tratamientoId, items, usuario) {
  const t = await exigirTratamiento(clinicaId, tratamientoId);
  if (!Array.isArray(items)) throw new ApiError(400, 'Mandá la lista de insumos del kit');
  if (items.length > MAX_ITEMS) throw new ApiError(400, `Un kit puede tener hasta ${MAX_ITEMS} insumos`);
  const limpios = items.map((x) => ({ insumoId: Number(x && x.insumoId), cantidad: Number(x && x.cantidad) }));
  for (const x of limpios) {
    if (!Number.isInteger(x.insumoId) || x.insumoId <= 0) throw new ApiError(400, 'Insumo inválido');
    if (!Number.isFinite(x.cantidad) || x.cantidad <= 0 || x.cantidad > 1e6) throw new ApiError(400, 'La cantidad de cada insumo debe ser mayor a cero');
  }
  if (new Set(limpios.map((x) => x.insumoId)).size !== limpios.length) throw new ApiError(400, 'Hay un insumo repetido en el kit');
  if (limpios.length) {
    const propios = (await query('SELECT id FROM insumos WHERE clinica_id=$1 AND id = ANY($2::int[])', [clinicaId, limpios.map((x) => x.insumoId)])).rows;
    if (propios.length !== limpios.length) throw new ApiError(400, 'Insumo no encontrado');
  }
  // Se cambia todo o nada: si algo falla, queda el kit anterior.
  await conCandado(`kit:${clinicaId}:${t.id}`, async () => {
    await query('DELETE FROM tratamiento_kits WHERE clinica_id=$1 AND tratamiento_id=$2', [clinicaId, t.id]);
    for (const x of limpios) {
      await query('INSERT INTO tratamiento_kits (clinica_id, tratamiento_id, insumo_id, cantidad) VALUES ($1,$2,$3,$4)', [clinicaId, t.id, x.insumoId, x.cantidad]);
    }
  });
  await require('../../utils/auditoria').registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'guardar_kit', modulo: 'inventario', entidadId: t.id, detalle: { items: limpios } });
  return obtener(clinicaId, t.id);
}

/** Descuenta el kit para una sesión. Devuelve { aplicado, descontados, faltantes }. Nunca lanza. */
// Los insumos salen (o vuelven) de la sucursal donde se atendió.
async function aplicarASesion(clinicaId, sesionId, tratamientoId, usuario) { const x = Number.isInteger(Number(sesionId)) ? (await query('SELECT dova_sede_dia(odontologo_id, fecha) s FROM sesiones_tratamiento WHERE id=$1', [Number(sesionId)])).rows[0] : null; return sede.en(x && x.s, () => aplicarASesionAhi(clinicaId, sesionId, tratamientoId, usuario)); }
async function aplicarASesionAhi(clinicaId, sesionId, tratamientoId, usuario) {
  const res = { aplicado: false, descontados: [], faltantes: [] };
  try {
    if (!tratamientoId) return res;
    const items = (await itemsDe(clinicaId, tratamientoId)).filter((x) => x.activo);
    if (!items.length) return res;
    // Se "reserva" la sesión antes de descontar: dos pedidos a la vez no descuentan dos veces.
    const tomada = await query('UPDATE sesiones_tratamiento SET kit_aplicado=true WHERE id=$1 AND NOT kit_aplicado RETURNING id', [sesionId]);
    if (!tomada.rowCount) return res;
    // Si ese mismo día ya se atendió un turno del paciente con este tratamiento y descontó su kit, no se repite.
    const yaTurno = await query(`SELECT 1 FROM sesiones_tratamiento s JOIN planes_tratamiento pt ON pt.id=s.plan_id
        JOIN turnos t ON t.paciente_id=pt.paciente_id AND t.tratamiento_id=pt.tratamiento_id AND t.fecha=s.fecha AND t.kit_aplicado
        JOIN consumos_turno ct ON ct.turno_id=t.id AND ct.origen='kit'
       WHERE s.id=$1 LIMIT 1`, [sesionId]);
    if (yaTurno.rowCount) return { ...res, omitido: 'ya se descontó con el turno' };
    res.aplicado = true;
    await conCandado(clavesInsumos(items), async () => { for (const x of items) {
      try {
        const r = await inventario.registrarConsumoProcedimiento(clinicaId, 'sesion', sesionId, { insumoId: x.insumoId, cantidad: x.cantidad }, usuario);
        res.descontados.push({ insumoId: x.insumoId, insumo: x.insumo, cantidad: x.cantidad, stockResultante: Number(r.stockResultante) });
        if (Number(r.stockResultante) <= x.stockMinimo) {
          await alertas.alertarAdmins(clinicaId, { clave: `stock-bajo-${x.insumoId}`, titulo: `Queda poco: ${x.insumo}`, mensaje: `Quedan ${Number(r.stockResultante)} (mínimo ${x.stockMinimo}). Se usó en una sesión de tratamiento.`, tipo: 'inventario' });
        }
      } catch (e) {
        res.faltantes.push({ insumoId: x.insumoId, insumo: x.insumo, cantidad: x.cantidad, motivo: e.status === 409 ? 'stock insuficiente' : 'no se pudo descontar' });
      }
    } });
    if (res.faltantes.length) {
      await alertas.alertarAdmins(clinicaId, { clave: `kit-faltante-${tratamientoId}`, titulo: 'Faltó stock para un kit', mensaje: `No se pudo descontar: ${res.faltantes.map((f) => f.insumo).join(', ')}. Revisá el inventario.`, tipo: 'inventario' });
    }
  } catch (e) { console.error('[kits] no se pudo aplicar', e.message); }
  return res;
}


/* ============================ Consumo al atender un turno ============================ */
const r2 = (n) => Math.round(Number(n) * 100) / 100;
// Varios insumos en una misma transacción: siempre se toman todos juntos (conCandado los ordena), igual que en una compra.
const clavesInsumos = (l) => l.map((x) => `insumo:${Number(x.insumoId)}`);

// Kit base de la clínica: [{ insumoId, insumo, cantidad, stockActual, stockMinimo, activo }].
async function itemsBase(clinicaId) {
  const c = (await query('SELECT kit_base FROM clinicas WHERE id=$1', [clinicaId])).rows[0];
  const lista = Array.isArray(c && c.kit_base) ? c.kit_base : [];
  if (!lista.length) return [];
  const ins = (await query(`SELECT id, nombre, dova_stock(id, stock_actual, $3::int)::float AS stock, stock_minimo::float AS minimo, activo FROM insumos WHERE clinica_id=$1 AND id = ANY($2::int[])`,
    [clinicaId, lista.map((x) => Number(x.insumoId)), sede.actual()])).rows;
  return lista.map((x) => { const i = ins.find((y) => y.id === Number(x.insumoId)); return i ? { insumoId: i.id, insumo: i.nombre, cantidad: Number(x.cantidad), stockActual: i.stock, stockMinimo: i.minimo, activo: i.activo } : null; }).filter(Boolean);
}
async function obtenerBase(clinicaId) { return { items: await itemsBase(clinicaId) }; }
async function guardarBase(clinicaId, items, usuario) {
  if (!Array.isArray(items)) throw new ApiError(400, 'Mandá la lista de insumos');
  if (items.length > MAX_ITEMS) throw new ApiError(400, `Hasta ${MAX_ITEMS} insumos`);
  const limpios = items.map((x) => ({ insumoId: Number(x && x.insumoId), cantidad: Number(x && x.cantidad) }));
  for (const x of limpios) {
    if (!Number.isInteger(x.insumoId) || x.insumoId <= 0) throw new ApiError(400, 'Insumo inválido');
    if (!Number.isFinite(x.cantidad) || x.cantidad <= 0 || x.cantidad > 1e6) throw new ApiError(400, 'La cantidad de cada insumo debe ser mayor a cero');
  }
  if (new Set(limpios.map((x) => x.insumoId)).size !== limpios.length) throw new ApiError(400, 'Hay un insumo repetido');
  if (limpios.length) {
    const propios = (await query('SELECT id FROM insumos WHERE clinica_id=$1 AND id = ANY($2::int[])', [clinicaId, limpios.map((x) => x.insumoId)])).rows;
    if (propios.length !== limpios.length) throw new ApiError(400, 'Insumo no encontrado');
  }
  await query('UPDATE clinicas SET kit_base=$2::jsonb WHERE id=$1', [clinicaId, JSON.stringify(limpios)]);
  await require('../../utils/auditoria').registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'guardar_kit_base', modulo: 'inventario', entidadId: clinicaId, detalle: { items: limpios } });
  return obtenerBase(clinicaId);
}

async function descontarLista(clinicaId, turnoId, items, origenConsumo, usuario, res, motivo) {
  for (const x of items) {
    try {
      const r = await inventario.registrarConsumoProcedimiento(clinicaId, 'turno', turnoId, { insumoId: x.insumoId, cantidad: x.cantidad, origenConsumo }, usuario);
      res.descontados.push({ insumoId: x.insumoId, insumo: x.insumo, cantidad: x.cantidad, stockResultante: Number(r.stockResultante) });
      if (Number(r.stockResultante) <= x.stockMinimo) {
        await alertas.alertarAdmins(clinicaId, { clave: `stock-bajo-${x.insumoId}`, titulo: `Queda poco: ${x.insumo}`, mensaje: `Quedan ${Number(r.stockResultante)} (mínimo ${x.stockMinimo}). ${motivo}`, tipo: 'inventario' });
      }
    } catch (e) {
      res.faltantes.push({ insumoId: x.insumoId, insumo: x.insumo, cantidad: x.cantidad, motivo: e.status === 409 ? 'stock insuficiente' : 'no se pudo descontar' });
    }
  }
}

/** Descuenta el kit del tratamiento del turno más el kit base. Una sola vez por turno. Nunca lanza. */
// Los insumos salen (o vuelven) de la sucursal donde se atendió.
async function aplicarATurno(clinicaId, turnoId, usuario) { const x = Number.isInteger(Number(turnoId)) ? (await query('SELECT sede_id s FROM turnos WHERE id=$1', [Number(turnoId)])).rows[0] : null; return sede.en(x && x.s, () => aplicarATurnoAhi(clinicaId, turnoId, usuario)); }
async function aplicarATurnoAhi(clinicaId, turnoId, usuario) {
  const res = { aplicado: false, descontados: [], faltantes: [] };
  try {
    const t = (await query('SELECT id, paciente_id, tratamiento_id, fecha FROM turnos WHERE id=$1 AND clinica_id=$2', [turnoId, clinicaId])).rows[0];
    if (!t) return res;
    // Si ese día ya se registró una sesión de un plan con este tratamiento y descontó su kit, el kit del tratamiento no se repite.
    const yaSesion = t.tratamiento_id ? (await query(`SELECT 1 FROM sesiones_tratamiento s JOIN planes_tratamiento pt ON pt.id=s.plan_id
        WHERE pt.clinica_id=$1 AND pt.paciente_id=$2 AND pt.tratamiento_id=$3 AND s.fecha=$4 AND s.kit_aplicado LIMIT 1`, [clinicaId, t.paciente_id, t.tratamiento_id, t.fecha])).rowCount > 0 : false;
    const kit = t.tratamiento_id && !yaSesion ? (await itemsDe(clinicaId, t.tratamiento_id)).filter((x) => x.activo) : [];
    const base = (await itemsBase(clinicaId)).filter((x) => x.activo);
    if (!kit.length && !base.length) return res;
    // Todo el descuento va junto y con los insumos tomados en orden (así dos atenciones no se esperan entre sí).
    // Solo si sigue atendido: si lo deshicieron en este mismo momento, no se descuenta nada.
    const hecho = await conCandado([`turno:kit:${Number(turnoId)}`, ...clavesInsumos([...kit, ...base])], async () => {
      const tomado = await query("UPDATE turnos SET kit_aplicado=true WHERE id=$1 AND clinica_id=$2 AND NOT kit_aplicado AND estado='atendido' RETURNING id", [turnoId, clinicaId]);
      if (!tomado.rowCount) return false;
      await descontarLista(clinicaId, turnoId, kit, 'kit', usuario, res, 'Se usó en una atención.');
      await descontarLista(clinicaId, turnoId, base, 'base', usuario, res, 'Se usó en una atención (kit base).');
      return true;
    });
    if (!hecho) return res;
    res.aplicado = true;
    if (res.faltantes.length) {
      await alertas.alertarAdmins(clinicaId, { clave: `faltante-${res.faltantes.map((f) => f.insumoId).sort((x, y) => x - y).join('-')}`, titulo: 'Faltó stock en una atención', mensaje: `No se pudo descontar: ${res.faltantes.map((f) => f.insumo).join(', ')}. Revisá el inventario.`, tipo: 'inventario' });
    }
  } catch (e) { console.error('[kits] no se pudo aplicar al turno', e.message); return { aplicado: false, descontados: [], faltantes: [] }; }
  return res;
}

// Lo que el turno tiene descontado hoy, por insumo (consumos − devoluciones).
async function netoTurno(clinicaId, turnoId) {
  return (await query(`SELECT ct.insumo_id AS "insumoId", i.nombre AS insumo,
      SUM(CASE WHEN ct.origen='devolucion' THEN -ct.cantidad ELSE ct.cantidad END)::float AS cantidad
     FROM consumos_turno ct JOIN insumos i ON i.id=ct.insumo_id
    WHERE ct.clinica_id=$1 AND ct.turno_id=$2 GROUP BY ct.insumo_id, i.nombre ORDER BY i.nombre`, [clinicaId, turnoId])).rows;
}

async function devolver(clinicaId, turnoId, insumoId, cantidad, usuario) {
  const { movimientoId } = await require('../../config/db').conCandado(`insumo:${insumoId}`, () =>
    require('./inventario.repository').registrarMovimiento(insumoId, 'entrada', cantidad, `Devolución del turno #${turnoId}`, usuario.id));
  await query("INSERT INTO consumos_turno (clinica_id, turno_id, insumo_id, cantidad, origen, movimiento_id, usuario_id) VALUES ($1,$2,$3,$4,'devolucion',$5,$6)", [clinicaId, turnoId, insumoId, cantidad, movimientoId, usuario.id]);
}

/** El turno dejó de estar atendido: vuelve todo al stock y queda libre para descontar de nuevo. Nunca lanza. */
// Los insumos salen (o vuelven) de la sucursal donde se atendió.
async function revertirTurno(clinicaId, turnoId, usuario) { const x = Number.isInteger(Number(turnoId)) ? (await query('SELECT sede_id s FROM turnos WHERE id=$1', [Number(turnoId)])).rows[0] : null; return sede.en(x && x.s, () => revertirTurnoAhi(clinicaId, turnoId, usuario)); }
async function revertirTurnoAhi(clinicaId, turnoId, usuario) {
  try {
    const n = await conCandado(`turno:kit:${Number(turnoId)}`, async () => {
      const libre = await query('UPDATE turnos SET kit_aplicado=false WHERE id=$1 AND clinica_id=$2 AND kit_aplicado RETURNING id', [turnoId, clinicaId]);
      if (!libre.rowCount) return 0;
      const usados = (await netoTurno(clinicaId, turnoId)).filter((x) => x.cantidad > 0);
      return conCandado(clavesInsumos(usados), async () => { for (const x of usados) await devolver(clinicaId, turnoId, x.insumoId, r2(x.cantidad), usuario); return usados.length; });
    });
    if (!n) return { devueltos: 0 };
    await require('../../utils/auditoria').registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'devolver_insumos_turno', modulo: 'inventario', entidadId: turnoId, detalle: { insumos: n } });
    return { devueltos: n };
  } catch (e) { console.error('[kits] no se pudo revertir el turno', e.message); return { devueltos: 0 }; }
}

async function exigirTurno(clinicaId, turnoId) {
  const id = Number(turnoId);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, 'Turno inválido');
  const t = (await query('SELECT id, estado, kit_aplicado FROM turnos WHERE id=$1 AND clinica_id=$2', [id, clinicaId])).rows[0];
  if (!t) throw new ApiError(404, 'Turno no encontrado');
  return t;
}

/** Insumos descontados en un turno, con su historial. */
async function consumosTurno(clinicaId, turnoId) {
  const t = await exigirTurno(clinicaId, turnoId);
  const historial = (await query(`SELECT ct.id, ct.insumo_id AS "insumoId", i.nombre AS insumo, ct.cantidad::float AS cantidad, ct.origen, ct.creado_en AS fecha, u.nombre AS usuario
      FROM consumos_turno ct JOIN insumos i ON i.id=ct.insumo_id LEFT JOIN usuarios u ON u.id=ct.usuario_id
     WHERE ct.clinica_id=$1 AND ct.turno_id=$2 ORDER BY ct.id`, [clinicaId, t.id])).rows;
  return { turnoId: t.id, estado: t.estado, aplicado: t.kit_aplicado, items: (await netoTurno(clinicaId, t.id)).filter((x) => x.cantidad > 0), historial };
}

/** Corrige lo usado en un turno atendido: items = [{ insumoId, cantidad }] con la cantidad real usada.
    La diferencia se descuenta o se devuelve con movimientos nuevos (nunca se borra nada). */
// Los insumos salen (o vuelven) de la sucursal donde se atendió.
async function corregirTurno(clinicaId, turnoId, items, usuario) { const x = Number.isInteger(Number(turnoId)) ? (await query('SELECT sede_id s FROM turnos WHERE id=$1', [Number(turnoId)])).rows[0] : null; return sede.en(x && x.s, () => corregirTurnoAhi(clinicaId, turnoId, items, usuario)); }
async function corregirTurnoAhi(clinicaId, turnoId, items, usuario) {
  const t = await exigirTurno(clinicaId, turnoId);
  if (t.estado !== 'atendido') throw new ApiError(409, 'Solo se corrigen los insumos de un turno atendido');
  if (!Array.isArray(items) || items.length > MAX_ITEMS) throw new ApiError(400, 'Mandá la lista de insumos usados');
  const limpios = items.map((x) => ({ insumoId: Number(x && x.insumoId), cantidad: Number(x && x.cantidad) }));
  for (const x of limpios) {
    if (!Number.isInteger(x.insumoId) || x.insumoId <= 0) throw new ApiError(400, 'Insumo inválido');
    if (!Number.isFinite(x.cantidad) || x.cantidad < 0 || x.cantidad > 1e6) throw new ApiError(400, 'Cantidad inválida');
  }
  if (new Set(limpios.map((x) => x.insumoId)).size !== limpios.length) throw new ApiError(400, 'Hay un insumo repetido');
  const ins = limpios.length ? (await query('SELECT id, nombre, stock_minimo::float AS minimo FROM insumos WHERE clinica_id=$1 AND id = ANY($2::int[])', [clinicaId, limpios.map((x) => x.insumoId)])).rows : [];
  if (ins.length !== limpios.length) throw new ApiError(400, 'Insumo no encontrado');
  const res = { descontados: [], faltantes: [], devueltos: [] };
  // Con el turno tomado: dos correcciones a la vez, o una corrección mientras se deshace la atención, no cuentan doble.
  await conCandado(`turno:kit:${t.id}`, async () => {
    if ((await exigirTurno(clinicaId, t.id)).estado !== 'atendido') throw new ApiError(409, 'Solo se corrigen los insumos de un turno atendido');
    const actual = await netoTurno(clinicaId, t.id);
    // Lo que no viene en la lista se considera no usado (cantidad 0).
    const todos = new Map(actual.map((x) => [x.insumoId, 0]));
    for (const x of limpios) todos.set(x.insumoId, x.cantidad);
    await conCandado(clavesInsumos([...todos.keys()].map((insumoId) => ({ insumoId }))), async () => { for (const [insumoId, nueva] of todos) {
      const antes = (actual.find((x) => x.insumoId === insumoId) || { cantidad: 0 }).cantidad;
      const dif = r2(nueva - antes);
      if (dif > 0) {
        const i = ins.find((y) => y.id === insumoId);
        await descontarLista(clinicaId, t.id, [{ insumoId, insumo: i.nombre, cantidad: dif, stockMinimo: i.minimo }], 'correccion', usuario, res, 'Corrección de una atención.');
      } else if (dif < 0) { await devolver(clinicaId, t.id, insumoId, -dif, usuario); res.devueltos.push({ insumoId, cantidad: -dif }); }
    } });
    await query('UPDATE turnos SET kit_aplicado=true WHERE id=$1', [t.id]);
  });
  await require('../../utils/auditoria').registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'corregir_insumos_turno', modulo: 'inventario', entidadId: t.id, detalle: { items: limpios } });
  if (res.faltantes.length) throw new ApiError(409, `No alcanza el stock de: ${res.faltantes.map((f) => f.insumo).join(', ')}. Lo demás se guardó.`);
  return consumosTurno(clinicaId, t.id);
}

/** Consumo por mes (atenciones, sesiones y salidas a mano) y para cuántos días alcanza el stock. */
async function consumo(clinicaId, meses = 6) {
  const m = Math.min(24, Math.max(1, Number(meses) || 6));
  const filas = (await query(`SELECT i.id, i.nombre, i.categoria, dova_stock(i.id, i.stock_actual, $3::int)::float AS stock, i.stock_minimo::float AS minimo,
        to_char(date_trunc('month', mv.creado_en AT TIME ZONE 'America/Asuncion'), 'YYYY-MM') AS mes,
        SUM(CASE WHEN mv.tipo IN ('salida','perdida','vencimiento') THEN mv.cantidad
                 WHEN mv.tipo='entrada' AND mv.motivo LIKE 'Devolución del turno%' THEN -mv.cantidad ELSE 0 END)::float AS usado
       FROM insumos i LEFT JOIN movimientos_inventario mv ON mv.insumo_id=i.id AND ($3::int IS NULL OR mv.sede_id=$3)
            AND mv.creado_en >= date_trunc('month', now() AT TIME ZONE 'America/Asuncion') - ($2 || ' months')::interval + interval '1 month'
      WHERE i.clinica_id=$1 AND i.activo GROUP BY i.id, mes ORDER BY i.nombre, mes`, [clinicaId, String(m), sede.actual()])).rows;
  const ult30 = Object.fromEntries((await query(`SELECT mv.insumo_id, SUM(CASE WHEN mv.tipo IN ('salida','perdida','vencimiento') THEN mv.cantidad
        WHEN mv.tipo='entrada' AND mv.motivo LIKE 'Devolución del turno%' THEN -mv.cantidad ELSE 0 END)::float AS u
      FROM movimientos_inventario mv JOIN insumos i ON i.id=mv.insumo_id WHERE i.clinica_id=$1 AND mv.creado_en >= now() - interval '30 days' AND ($2::int IS NULL OR mv.sede_id=$2) GROUP BY 1`, [clinicaId, sede.actual()])).rows.map((x) => [x.insumo_id, x.u]));
  const porInsumo = new Map();
  for (const f of filas) {
    const x = porInsumo.get(f.id) || { insumoId: f.id, insumo: f.nombre, categoria: f.categoria, stock: f.stock, minimo: f.minimo, meses: {} };
    if (f.mes) x.meses[f.mes] = r2(f.usado);
    porInsumo.set(f.id, x);
  }
  const lista = [...porInsumo.values()].map((x) => {
    const diario = (ult30[x.insumoId] || 0) / 30;
    return { ...x, ultimos30: r2(ult30[x.insumoId] || 0), diasDeStock: diario > 0 ? Math.floor(x.stock / diario) : null };
  }).sort((a, b) => (a.diasDeStock === null) - (b.diasDeStock === null) || (a.diasDeStock || 0) - (b.diasDeStock || 0));
  const [anioHoy, mesHoy] = require('../../utils/recurso').hoyIso().split('-').map(Number);
  const mesesLista = Array.from({ length: m }, (_, i) => { const d = new Date(Date.UTC(anioHoy, mesHoy - 1 - (m - 1 - i), 1)); return d.toISOString().slice(0, 7); });
  return { meses: mesesLista, insumos: lista };
}

/* ============================ Kits sugeridos ============================ */
// Insumos básicos (se crean con stock 0 si la clínica no tiene uno con ese nombre) y kits típicos por nombre de tratamiento.
const INSUMOS_SUGERIDOS = [
  ['Guantes de nitrilo (par)', 'Descartables', 50], ['Barbijo descartable', 'Descartables', 30], ['Babero descartable', 'Descartables', 30],
  ['Eyector de saliva', 'Descartables', 30], ['Anestesia (carpule)', 'Anestesia', 20], ['Aguja dental', 'Anestesia', 20],
  ['Resina compuesta (dosis)', 'Operatoria', 10], ['Adhesivo (dosis)', 'Operatoria', 10], ['Ácido grabador (dosis)', 'Operatoria', 10],
  ['Pasta profiláctica (dosis)', 'Prevención', 10], ['Flúor barniz (dosis)', 'Prevención', 10], ['Sellante (dosis)', 'Prevención', 10],
  ['Lima endodóntica', 'Endodoncia', 10], ['Cono de gutapercha', 'Endodoncia', 20], ['Gasa estéril', 'Cirugía', 30], ['Sutura', 'Cirugía', 10],
];
const BASE_SUGERIDA = [['Guantes de nitrilo (par)', 1], ['Barbijo descartable', 1], ['Babero descartable', 1], ['Eyector de saliva', 1]];
const KITS_SUGERIDOS = [
  [/limpieza|profilaxis|tartrectom/i, [['Pasta profiláctica (dosis)', 1]]],
  [/fl[uú]or/i, [['Flúor barniz (dosis)', 1]]],
  [/sellante/i, [['Sellante (dosis)', 1], ['Ácido grabador (dosis)', 1]]],
  [/resina|restauraci|obturaci|caries/i, [['Anestesia (carpule)', 1], ['Aguja dental', 1], ['Resina compuesta (dosis)', 1], ['Adhesivo (dosis)', 1], ['Ácido grabador (dosis)', 1]]],
  [/endodoncia|conducto/i, [['Anestesia (carpule)', 2], ['Aguja dental', 1], ['Lima endodóntica', 3], ['Cono de gutapercha', 4]]],
  [/extracci|exodoncia|muela de juicio|cirug/i, [['Anestesia (carpule)', 2], ['Aguja dental', 1], ['Gasa estéril', 2], ['Sutura', 1]]],
  [/implante/i, [['Anestesia (carpule)', 2], ['Aguja dental', 1], ['Gasa estéril', 2], ['Sutura', 1]]],
];

/** Crea los insumos básicos que falten (stock 0) y completa el kit base y los kits de los tratamientos SIN kit
    que coincidan por nombre. Nunca pisa un kit que la clínica ya armó. */
async function cargarSugeridos(clinicaId, usuario) {
  const existentes = (await query('SELECT id, nombre FROM insumos WHERE clinica_id=$1', [clinicaId])).rows;
  const id = {}; let insumosCreados = 0;
  const norm = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  for (const [nombre, categoria, minimo] of INSUMOS_SUGERIDOS) {
    const e = existentes.find((x) => norm(x.nombre) === norm(nombre));
    if (e) { id[nombre] = e.id; continue; }
    const r = await query('INSERT INTO insumos (clinica_id, nombre, categoria, stock_actual, stock_minimo, activo) VALUES ($1,$2,$3,0,$4,true) RETURNING id', [clinicaId, nombre, categoria, minimo]);
    id[nombre] = r.rows[0].id; insumosCreados++;
  }
  let base = false;
  const c = (await query('SELECT kit_base FROM clinicas WHERE id=$1', [clinicaId])).rows[0];
  if (!Array.isArray(c.kit_base) || !c.kit_base.length) {
    await query('UPDATE clinicas SET kit_base=$2::jsonb WHERE id=$1', [clinicaId, JSON.stringify(BASE_SUGERIDA.map(([n, q]) => ({ insumoId: id[n], cantidad: q })))]);
    base = true;
  }
  let kits = 0;
  const sinKit = (await query(`SELECT t.id, t.nombre FROM tratamientos t WHERE t.clinica_id=$1 AND t.activo
      AND NOT EXISTS (SELECT 1 FROM tratamiento_kits k WHERE k.tratamiento_id=t.id AND k.clinica_id=t.clinica_id)`, [clinicaId])).rows;
  for (const t of sinKit) {
    const m = KITS_SUGERIDOS.find(([re]) => re.test(t.nombre));
    if (!m) continue;
    for (const [n, q] of m[1]) await query('INSERT INTO tratamiento_kits (clinica_id, tratamiento_id, insumo_id, cantidad) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [clinicaId, t.id, id[n], q]);
    kits++;
  }
  await require('../../utils/auditoria').registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'cargar_kits_sugeridos', modulo: 'inventario', entidadId: clinicaId, detalle: { insumosCreados, kitBase: base, kits } });
  return { insumosCreados, kitBase: base, kits };
}

module.exports = { resumen, obtener, guardar, aplicarASesion, aplicarATurno, revertirTurno, consumosTurno, corregirTurno, obtenerBase, guardarBase, consumo, cargarSugeridos };
