// Simulación: cientos de operaciones al azar, de a varias a la vez (cobrar, anular, financiar, atender, deshacer, facturar,
// sesiones, stock, caja) y al final se comprueba que todas las cuentas cierren entre sí.
// Requiere DATABASE_URL, DOVA_URL y la clínica de ejemplo (SLUG, PREFIJO, CLAVE). PASOS (600) y SEMILLA son opcionales:
// si algo falla, se imprime la semilla para repetir la misma secuencia.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const PASOS = Number(process.env.PASOS) || 600; const SEMILLA = Number(process.env.SEMILLA) || Date.now() % 1e6;
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 700)); };
let sem = SEMILLA; const azar = () => { sem = (sem + 0x6D2B79F5) | 0; let t = Math.imul(sem ^ (sem >>> 15), 1 | sem); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const uno = (l) => l[Math.floor(azar() * l.length)]; const ent = (a, b) => a + Math.floor(azar() * (b - a + 1));
const filas = async (s, p) => (await db.query(s, p)).rows;

(async () => {
  const errores5 = []; const cuenta = {}; let pacs = [];
  try {
    await db.query('DELETE FROM login_intentos');
    const cid = (await filas('SELECT id FROM clinicas WHERE slug=$1', [SLUG]))[0].id;
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: `${process.env.PREFIJO || 'm_'}admin`, password: process.env.CLAVE || 'admin', clinicaSlug: SLUG }) })).json()).accessToken;
    const req = async (m, u, b) => {
      const r = await fetch(B + u, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); const j = await r.json().catch(() => null);
      if (r.status >= 500) errores5.push([m, u, b, j]); return { s: r.status, j };
    };
    pacs = (await filas(`INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) SELECT $1,'Cierra','C'||i, ($2::int*10+i)::text, true FROM generate_series(1,8) i RETURNING id`, [cid, 900000 + (Date.now() % 90000)])).map((x) => x.id);
    const ods = (await filas('SELECT id FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY id', [cid])).map((x) => x.id);
    const trs = (await filas('SELECT t.id FROM tratamientos t WHERE clinica_id=$1 AND activo AND precio>0 ORDER BY (EXISTS (SELECT 1 FROM tratamiento_kits k WHERE k.tratamiento_id=t.id)) DESC, id LIMIT 6', [cid])).map((x) => x.id);
    const insumo = (await req('POST', '/inventario/insumos', { nombre: `Insumo simulado ${SEMILLA}`, stockActual: 100, stockMinimo: 0 })).j.id;
    const hoy = (await filas("SELECT to_char(now() AT TIME ZONE 'America/Asuncion','YYYY-MM-DD') h"))[0].h;
    await req('POST', '/caja/abrir', { montoInicial: 100000 });
    const cual = async (sql) => { const l = await filas(sql, [pacs]); return l.length ? uno(l) : null; };

    const ops = {
      presupuesto: async () => { const r = await req('POST', '/presupuestos', { pacienteId: uno(pacs), items: [{ tratamientoId: uno(trs), descripcion: 'Trabajo', cantidad: ent(1, 3), precioUnitario: ent(1, 40) * 25000 }], descuento: uno([0, 0, 10]) }); if (r.s === 201 && azar() < 0.9) await req('PATCH', `/presupuestos/${r.j.id}/estado`, { estado: 'aceptado' }); return r; },
      cancelarPresupuesto: async () => { const x = await cual("SELECT id FROM presupuestos WHERE paciente_id = ANY($1) AND estado='aceptado' ORDER BY id"); return x && req('PATCH', `/presupuestos/${x.id}/estado`, { estado: 'cancelado' }); },
      financiar: async () => { const x = await cual("SELECT id, paciente_id p, total FROM presupuestos WHERE paciente_id = ANY($1) AND estado='aceptado' ORDER BY id"); return x && req('POST', '/planes-pago', { pacienteId: x.p, presupuestoId: x.id, total: Number(x.total), entrega: uno([0, 0, 50000]), cantidadCuotas: ent(1, 6), fechaInicio: uno([hoy, '2026-09-10']) }); },
      anularPlan: async () => { const x = await cual("SELECT id FROM planes_pago WHERE paciente_id = ANY($1) ORDER BY id"); return x && req('POST', `/planes-pago/${x.id}/anular`, { motivo: 'Simulación' }); },
      cobrarCuota: async () => { const x = await cual('SELECT c.id, c.monto, pp.paciente_id p FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE pp.paciente_id = ANY($1) ORDER BY c.id'); return x && req('POST', '/pagos', { pacienteId: x.p, cuotaId: x.id, monto: Number(x.monto), metodo: uno(['efectivo', 'transferencia']) }); },
      cobrarPresupuesto: async () => { const x = await cual("SELECT id, paciente_id p FROM presupuestos WHERE paciente_id = ANY($1) AND estado='aceptado' ORDER BY id"); return x && req('POST', '/pagos', { pacienteId: x.p, presupuestoId: x.id, monto: ent(1, 10) * 10000, metodo: 'efectivo' }); },
      cobrarSuelto: () => req('POST', '/pagos', { pacienteId: uno(pacs), monto: ent(1, 20) * 10000, metodo: uno(['efectivo', 'qr']) }),
      anularPago: async () => { const x = await cual('SELECT id FROM pagos WHERE paciente_id = ANY($1) ORDER BY id'); return x && req('POST', `/pagos/${x.id}/anular`, { motivo: 'Simulación' }); },
      ajuste: () => req('POST', '/finanzas/ajustes', { pacienteId: uno(pacs), tipo: uno(['descuento', 'recargo', 'bonificacion']), monto: ent(1, 5) * 10000, motivo: 'Simulación' }),
      turno: async () => { const f = ent(1, 60); return db.query("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES ($1,$2,$3,current_date-$4::int,'08:00',$5,'confirmado')", [cid, uno(pacs), uno(ods), f, uno(trs)]).then(() => ({ s: 201 })); },
      atender: async () => { const x = await cual("SELECT id FROM turnos WHERE paciente_id = ANY($1) AND estado='confirmado' ORDER BY id"); return x && req('PATCH', `/agenda/${x.id}/estado`, { estado: 'atendido' }); },
      deshacerAtencion: async () => { const x = await cual("SELECT id FROM turnos WHERE paciente_id = ANY($1) AND estado='atendido' ORDER BY id"); return x && req('PATCH', `/agenda/${x.id}/estado`, { estado: uno(['confirmado', 'cancelado', 'no_asistio']) }); },
      facturarCobro: async () => { const x = await cual("SELECT id FROM pagos WHERE paciente_id = ANY($1) AND estado='pagado' ORDER BY id"); return x && req('POST', `/facturacion/cobro/${x.id}`, {}); },
      facturaCredito: () => req('POST', '/facturacion', { pacienteId: uno(pacs), condicion: 'credito', items: [{ descripcion: 'Trabajo', cantidad: 1, precioUnitario: ent(1, 20) * 10000, iva: 10 }] }),
      asociarPago: async () => { const f = await cual("SELECT id, paciente_id p FROM facturas WHERE paciente_id = ANY($1) AND estado='pendiente' ORDER BY id"); if (!f) return null; const libres = azar() < 0.6 ? "AND estado='pagado' AND NOT EXISTS (SELECT 1 FROM factura_pagos fp WHERE fp.pago_id=pagos.id AND fp.activo)" : ''; const p = uno([...await filas(`SELECT id FROM pagos WHERE paciente_id=$1 ${libres} ORDER BY id`, [f.p]), { id: 1 }]); return req('POST', `/facturacion/${f.id}/pagos`, { pagoId: p.id }); },
      notaCredito: async () => { const f = await cual('SELECT id FROM facturas WHERE paciente_id = ANY($1) ORDER BY id'); return f && req('POST', `/facturacion/${f.id}/notas-credito`, { monto: ent(1, 8) * 5000, motivo: 'Simulación' }); },
      anularFactura: async () => { const f = await cual('SELECT id FROM facturas WHERE paciente_id = ANY($1) ORDER BY id'); return f && req('POST', `/facturacion/${f.id}/anular`, { motivo: 'Simulación' }); },
      planTratamiento: async () => { const x = await cual("SELECT id FROM presupuestos WHERE paciente_id = ANY($1) AND estado='aceptado' ORDER BY id"); return x && req('POST', `/presupuestos/${x.id}/planes`); },
      sesion: async () => { const x = await cual("SELECT id FROM planes_tratamiento WHERE paciente_id = ANY($1) ORDER BY id"); return x && req('POST', `/planes-tratamiento/${x.id}/sesiones`, { fecha: hoy, procedimiento: 'Paso' }); },
      stock: () => req('POST', `/inventario/insumos/${insumo}/movimiento`, uno([{ tipo: 'entrada', cantidad: ent(1, 20) }, { tipo: 'salida', cantidad: ent(1, 40) }, { tipo: 'ajuste', cantidad: ent(0, 90), motivo: 'Conteo' }, { tipo: 'perdida', cantidad: ent(1, 10), motivo: 'Rotura' }])),
      movimientoCaja: () => req('POST', '/caja/movimiento', { tipo: uno(['ingreso', 'egreso', 'devolucion']), concepto: 'Simulación', monto: ent(1, 5) * 5000, metodo: 'efectivo' }),
      caja: async () => { const c = (await filas("SELECT id FROM caja_aperturas WHERE clinica_id=$1 AND estado='abierta'", [cid]))[0]; return c ? req('POST', `/caja/${c.id}/cerrar`, { montoContado: ent(0, 500) * 1000, motivoDiferencia: 'Simulación' }) : req('POST', '/caja/abrir', { montoInicial: 50000 }); },
      unirFichas: async () => { const l = await filas('SELECT id FROM pacientes WHERE id = ANY($1) AND activo ORDER BY id', [pacs]); if (l.length < 6) return null; const a = uno(l).id; const b = uno(l.filter((x) => x.id !== a)).id; return req('POST', `/pacientes/${a}/unir`, { otroId: b, cedulasDistintas: true }); },
      separarFichas: async () => { const x = await cual('SELECT id FROM pacientes_uniones WHERE unida_id = ANY($1) AND deshecha_en IS NULL ORDER BY id'); return x && req('POST', `/pacientes/uniones/${x.id}/deshacer`, {}); },
    };
    const peso = { unirFichas: 1, caja: 1, cancelarPresupuesto: 1, anularPlan: 2, movimientoCaja: 1 };
    const bolsa = Object.keys(ops).flatMap((k) => Array(peso[k] || 3).fill(k));
    for (let i = 0; i < PASOS; i += 5) {
      const tanda = Array.from({ length: 5 }, () => uno(bolsa));
      const rs = await Promise.all(tanda.map((k) => ops[k]()));
      rs.forEach((r, j) => { if (r) { const c = (cuenta[tanda[j]] = cuenta[tanda[j]] || { ok: 0, no: 0 }); if (r.s < 300) c.ok += 1; else c.no += 1; } });
    }
    console.log(`Semilla ${SEMILLA}, ${PASOS} operaciones: ${Object.entries(cuenta).map(([k, v]) => `${k} ${v.ok}/${v.ok + v.no}`).join(', ')}`);
    P('Todas las operaciones se probaron con éxito al menos una vez', Object.keys(ops).every((k) => cuenta[k] && cuenta[k].ok), Object.keys(ops).filter((k) => !cuenta[k] || !cuenta[k].ok));
    P('Ninguna operación dio error interno', !errores5.length, errores5.slice(0, 3));

    const vacio = async (n, sql, p = [pacs]) => { const l = await filas(sql, p); P(n, !l.length, l.slice(0, 3)); };
    // Se separa todo lo unido (de la última a la primera): cada cobro tiene que quedar con lo que pagó.
    for (const u of await filas('SELECT id FROM pacientes_uniones WHERE unida_id = ANY($1) AND deshecha_en IS NULL ORDER BY id DESC', [pacs])) await req('POST', `/pacientes/uniones/${u.id}/deshacer`, {});
    await vacio('Después de unir y separar fichas no queda ninguna unida', 'SELECT id FROM pacientes WHERE id = ANY($1) AND (NOT activo OR unida_a IS NOT NULL)');
    await vacio('Cada cobro, cuota, cargo y factura es del mismo paciente que aquello a lo que corresponde', `SELECT 'cobro-presupuesto' q, p.id FROM pagos p JOIN presupuestos r ON r.id=p.presupuesto_id WHERE p.paciente_id = ANY($1) AND r.paciente_id<>p.paciente_id
      UNION ALL SELECT 'cobro-cuota', p.id FROM pagos p JOIN cuotas c ON c.id=p.cuota_id JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE p.paciente_id = ANY($1) AND pp.paciente_id<>p.paciente_id
      UNION ALL SELECT 'plan-presupuesto', pp.id FROM planes_pago pp JOIN presupuestos r ON r.id=pp.presupuesto_id WHERE pp.paciente_id = ANY($1) AND r.paciente_id<>pp.paciente_id
      UNION ALL SELECT 'cargo-turno', a.id FROM ajustes_cuenta a JOIN turnos t ON t.id=a.turno_id WHERE a.paciente_id = ANY($1) AND t.paciente_id<>a.paciente_id
      UNION ALL SELECT 'tratamiento-presupuesto', x.id FROM planes_tratamiento x JOIN presupuestos r ON r.id=x.presupuesto_id WHERE x.paciente_id = ANY($1) AND r.paciente_id<>x.paciente_id`);
    await vacio('Cuota pagada = un cobro vigente, y al revés', `SELECT c.id, c.estado, (SELECT count(*) FROM pagos p WHERE p.cuota_id=c.id AND p.estado='pagado') n FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id
      WHERE pp.paciente_id = ANY($1) AND (c.estado='pagada') <> ((SELECT count(*) FROM pagos p WHERE p.cuota_id=c.id AND p.estado='pagado') = 1)`);
    await vacio('Plan finalizado = sin cuotas pendientes; plan anulado = sin cuotas pendientes', `SELECT pp.id, pp.estado, array_agg(c.estado) FROM planes_pago pp JOIN cuotas c ON c.plan_pago_id=pp.id WHERE pp.paciente_id = ANY($1) GROUP BY pp.id
      HAVING (pp.estado='activo') <> bool_or(c.estado='pendiente')`);
    await vacio('Un solo plan vigente por presupuesto, y ninguno en un presupuesto cancelado', `SELECT pr.id, pr.estado, count(*) FROM planes_pago pp JOIN presupuestos pr ON pr.id=pp.presupuesto_id WHERE pp.paciente_id = ANY($1) AND pp.estado<>'cancelado' GROUP BY pr.id HAVING count(*)>1 OR pr.estado='cancelado'`);
    await vacio('Un presupuesto cancelado no tiene cobros vigentes', `SELECT pr.id FROM presupuestos pr JOIN pagos p ON p.presupuesto_id=pr.id AND p.estado='pagado' WHERE pr.paciente_id = ANY($1) AND pr.estado='cancelado'`);
    await vacio('Atendido = un cargo o un motivo para no cargar; sin atender = sin cargo', `SELECT t.id, t.estado FROM turnos t WHERE t.paciente_id = ANY($1) AND t.estado<>'atendido' AND EXISTS (SELECT 1 FROM ajustes_cuenta a WHERE a.turno_id=t.id AND a.tipo='atencion' AND NOT a.anulado)`);
    await vacio('Turno sin atender: los insumos usados se devolvieron', `SELECT t.id, k.insumo_id, sum(k.cantidad) s FROM turnos t JOIN consumos_turno k ON k.turno_id=t.id WHERE t.paciente_id = ANY($1) AND t.estado<>'atendido' GROUP BY 1,2 HAVING sum(k.cantidad)<>0`);
    await vacio('Stock = suma de los lotes, nunca negativo', `SELECT i.id, i.stock_actual, (SELECT COALESCE(sum(cantidad_actual),0) FROM insumo_lotes l WHERE l.insumo_id=i.id) lotes FROM insumos i WHERE i.clinica_id=$1
      AND (i.stock_actual<0 OR EXISTS (SELECT 1 FROM insumo_lotes l WHERE l.insumo_id=i.id AND l.cantidad_actual<0) OR (EXISTS (SELECT 1 FROM insumo_lotes l WHERE l.insumo_id=i.id) AND i.stock_actual<>(SELECT COALESCE(sum(cantidad_actual),0) FROM insumo_lotes l WHERE l.insumo_id=i.id)))`, [cid]);
    const movs = await filas('SELECT tipo, cantidad FROM movimientos_inventario WHERE insumo_id=$1 ORDER BY id', [insumo]);
    const teor = movs.reduce((s, m) => (m.tipo === 'ajuste' ? Number(m.cantidad) : s + (m.tipo === 'entrada' ? 1 : -1) * Number(m.cantidad)), 0); const real = Number((await filas('SELECT stock_actual s FROM insumos WHERE id=$1', [insumo]))[0].s);
    P('El historial de movimientos explica el stock', teor === real, { teor, real });
    await vacio('Cada cobro entra como mucho una vez a la caja y por su monto', `SELECT p.id FROM pagos p JOIN caja_movimientos m ON m.pago_id=p.id WHERE p.paciente_id = ANY($1) GROUP BY p.id HAVING count(*)>1 OR sum(m.monto)<>max(p.monto)`);
    await vacio('Todo cobro vigente hecho con la caja abierta está en una caja', `SELECT p.id FROM pagos p WHERE p.paciente_id = ANY($1) AND p.estado='pagado' AND NOT EXISTS (SELECT 1 FROM caja_movimientos m WHERE m.pago_id=p.id)
      AND EXISTS (SELECT 1 FROM caja_aperturas a WHERE a.clinica_id=p.clinica_id AND a.abierta_en < p.fecha AND (a.cerrada_en IS NULL OR a.cerrada_en > p.fecha + interval '1 second'))`);
    await vacio('Ningún movimiento entró en una caja ya cerrada', `SELECT m.id FROM caja_movimientos m JOIN caja_aperturas a ON a.id=m.caja_apertura_id WHERE a.clinica_id=$1 AND a.cerrada_en IS NOT NULL AND m.creado_en > a.cerrada_en`, [cid]);
    await vacio('Cierre de caja: lo esperado coincide con los movimientos en efectivo', `SELECT a.id, a.monto_esperado, a.monto_inicial + COALESCE(sum(CASE WHEN m.tipo='ingreso' THEN m.monto ELSE -m.monto END) FILTER (WHERE m.metodo='efectivo'),0) calc FROM caja_aperturas a LEFT JOIN caja_movimientos m ON m.caja_apertura_id=a.id
      WHERE a.clinica_id=$1 AND a.estado='cerrada' AND a.cerrada_en > now() - interval '30 minutes' GROUP BY a.id HAVING a.monto_esperado <> a.monto_inicial + COALESCE(sum(CASE WHEN m.tipo='ingreso' THEN m.monto ELSE -m.monto END) FILTER (WHERE m.metodo='efectivo'),0)`, [cid]);
    await vacio('Factura pagada = cobros vigentes + notas de crédito cubren el total', `SELECT f.id, f.estado, f.total, c.s, n.s nc FROM facturas f, LATERAL (SELECT COALESCE(sum(fp.monto),0) s FROM factura_pagos fp JOIN pagos p ON p.id=fp.pago_id WHERE fp.factura_id=f.id AND fp.activo AND p.estado='pagado') c, LATERAL (SELECT COALESCE(sum(monto),0) s FROM notas_credito WHERE factura_id=f.id AND estado='emitida') n
      WHERE f.paciente_id = ANY($1) AND f.estado<>'anulada' AND ((f.estado='pagada') <> (c.s+n.s >= f.total) OR n.s > f.total OR c.s > f.total)`);
    await vacio('Un cobro está en una sola factura vigente', `SELECT fp.pago_id FROM factura_pagos fp JOIN facturas f ON f.id=fp.factura_id AND f.estado<>'anulada' WHERE f.paciente_id = ANY($1) AND fp.activo GROUP BY 1 HAVING count(*)>1`);
    await vacio('Sesiones realizadas del plan = sesiones registradas', `SELECT pt.id, pt.sesiones_realizadas, count(s.id) FROM planes_tratamiento pt LEFT JOIN sesiones_tratamiento s ON s.plan_id=pt.id AND s.estado='realizada' WHERE pt.paciente_id = ANY($1) GROUP BY pt.id HAVING pt.sesiones_realizadas<>count(s.id)`);

    // Las distintas pantallas dicen lo mismo de cada paciente.
    const deuda = new Map((await req('GET', '/finanzas/antiguedad-deuda')).j.filas.map((f) => [f.paciente.id, f])); const dif = [];
    for (const id of pacs) {
      const [cc, rs] = [(await req('GET', `/finanzas/cuenta-corriente/${id}`)).j, (await req('GET', `/pagos/paciente/${id}/resumen`)).j]; const d = deuda.get(id);
      const sql = Number((await filas(`SELECT COALESCE((SELECT sum(total) FROM presupuestos WHERE paciente_id=$1 AND estado='aceptado'),0) - COALESCE((SELECT sum(monto) FROM pagos WHERE paciente_id=$1 AND estado='pagado'),0)
        + COALESCE((SELECT sum(CASE WHEN tipo IN ('recargo','atencion') THEN monto ELSE -monto END) FROM ajustes_cuenta WHERE paciente_id=$1 AND NOT anulado),0) s`, [id]))[0].s);
      const suma = Math.round((cc.vencido + cc.aVencer - cc.saldoAFavor) * 100) / 100;
      if (cc.saldo !== sql || suma !== sql || (sql > 0 ? !d || d.saldo !== sql || d.vencido !== cc.vencido : !!d) || rs.saldoVencido !== cc.vencido || rs.saldoAVencer !== cc.aVencer) dif.push({ id, sql, cc: cc.saldo, suma, deuda: d && d.saldo, resumen: rs });
    }
    P('Cuenta corriente, resumen de la ficha y «Quién debe» coinciden en todos los pacientes', !dif.length, dif.slice(0, 2));
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    if (pacs.length) await db.query('UPDATE pacientes SET activo=false WHERE id = ANY($1)', [pacs]);
    await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}${res.every(Boolean) ? '' : ` (SEMILLA=${SEMILLA})`}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
