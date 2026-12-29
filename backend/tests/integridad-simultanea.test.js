// Plata y stock: todo o nada, y dos personas a la vez no se pisan (compras, anulación de cobros, cierre contable,
// coberturas, kits, tareas automáticas y operación única). Requiere DATABASE_URL, DOVA_URL y la clínica de ejemplo.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const U = `${process.env.PREFIJO || 'm_'}admin`; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0]; const n = async (s, p) => Number((await q1(s, p)).n); const espera = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Hace fallar una tabla a propósito (solo para lo que cumpla la condición) mientras corre fn.
async function conFalla(tabla, cuando, cond, fn) {
  await db.query(`CREATE OR REPLACE FUNCTION prueba_corte() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF ${cond} THEN RAISE EXCEPTION 'corte de prueba'; END IF; RETURN NEW; END $f$`);
  await db.query(`CREATE TRIGGER prueba_corte BEFORE ${cuando} ON ${tabla} FOR EACH ROW EXECUTE FUNCTION prueba_corte()`);
  try { return await fn(); } finally { await db.query(`DROP TRIGGER prueba_corte ON ${tabla}`); await db.query('DROP FUNCTION prueba_corte()'); }
}

(async () => {
  let cid; let bloqueo;
  try {
    await db.query('DELETE FROM login_intentos');
    const c = await q1('SELECT id, fecha_bloqueo_contable::text b FROM clinicas WHERE slug=$1', [SLUG]); cid = c.id; bloqueo = c.b;
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: U, password: CLAVE, clinicaSlug: SLUG }) })).json()).accessToken;
    const req = async (m, u, b) => { const r = await fetch(B + u, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
    const marca = String(Date.now()).slice(-7);
    const insumo = async (k) => (await req('POST', '/inventario/insumos', { nombre: `Insumo ${k} ${marca}`, stockActual: 10 })).j.id;
    const stock = async (id) => Number((await q1('SELECT stock_actual s FROM insumos WHERE id=$1', [id])).s);
    const compras = () => n('SELECT count(*) n FROM compras WHERE clinica_id=$1', [cid]);

    // ---------- compras ----------
    const a = await insumo('A'); const b = await insumo('B'); const antes = await compras();
    const malos = [];
    for (const p of [-500, 'NaN', 'Infinity', '1e400', {}]) malos.push((await req('POST', '/inventario/compras', { items: [{ insumoId: a, cantidad: 1, precioUnitario: p }] })).s);
    P('Una compra con precio negativo o que no es un número se rechaza', malos.every((s) => s === 400) && await compras() === antes && await stock(a) === 10, malos);
    const pm = [(await req('PUT', `/inventario/insumos/${a}`, { nombre: `Insumo A ${marca}`, precioCompra: -1 })).s, (await req('POST', '/inventario/insumos', { nombre: `X ${marca}`, precioCompra: 'NaN' })).s];
    P('Tampoco se guarda un insumo con precio negativo o inválido', pm.every((s) => s === 400), pm);
    const corte = await conFalla('movimientos_inventario', 'INSERT', `NEW.insumo_id=${Number(b)}`, () => req('POST', '/inventario/compras', { items: [{ insumoId: a, cantidad: 5, precioUnitario: 100 }, { insumoId: b, cantidad: 5, precioUnitario: 100 }] }));
    P('Si una compra se corta a la mitad no queda ni la compra ni el stock', corte.s === 500 && await compras() === antes && await stock(a) === 10 && await stock(b) === 10, { s: corte.s, a: await stock(a) });
    const cruz = await Promise.all(Array.from({ length: 8 }, (_, i) => req('POST', '/inventario/compras', { items: (i % 2 ? [a, b] : [b, a]).map((x) => ({ insumoId: x, cantidad: 1, precioUnitario: 100 })) })));
    P('Ocho compras a la vez con los insumos en distinto orden entran todas', cruz.every((x) => x.s === 201) && await stock(a) === 18 && await stock(b) === 18, cruz.map((x) => x.s));

    // ---------- anular un cobro ----------
    const pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES ($1,'Todo','Onada',$2,true) RETURNING id", [cid, marca])).id;
    const est = await req('GET', '/caja/estado'); if (!(est.j && (est.j.abierta || est.j.caja || est.j.id))) await req('POST', '/caja/abrir', { montoInicial: 0 });
    const cobro = async (monto) => (await req('POST', '/pagos', { pacienteId: pac, monto, metodo: 'efectivo', concepto: 'Prueba' })).j;
    const p1 = await cobro(40000);
    const f1 = await conFalla('caja_movimientos', 'INSERT', `NEW.tipo='egreso' AND NEW.concepto LIKE '%#${Number(p1.id)} %'`, () => req('POST', `/pagos/${p1.id}/anular`, { motivo: 'Prueba de corte' }));
    const e1 = (await q1('SELECT estado FROM pagos WHERE id=$1', [p1.id])).estado;
    P('Si la devolución no entra en la caja, el cobro no se anula', p1.cajaReflejada && f1.s === 500 && e1 === 'pagado', { p1, s: f1.s, e1 });
    const f2 = await req('POST', `/pagos/${p1.id}/anular`, { motivo: 'Prueba de corte' });
    P('Al repetirlo se anula y la devolución queda en la caja una sola vez', f2.s < 300 && f2.j.devolucionEnCaja === true && await n("SELECT count(*) n FROM caja_movimientos WHERE tipo='egreso' AND concepto LIKE $1", [`%#${p1.id} %`]) === 1, f2);

    // ---------- cierre contable en el mismo momento ----------
    const hoy = (await q1("SELECT (now() AT TIME ZONE 'America/Asuncion')::date::text h")).h; const p2 = await cobro(30000); const lento = await db.connect();
    try { // un cierre que todavía no terminó de guardarse: la anulación lo tiene que esperar y respetar
      await lento.query('BEGIN'); await lento.query('UPDATE clinicas SET fecha_bloqueo_contable=$2 WHERE id=$1', [cid, hoy]);
      const van = req('POST', `/pagos/${p2.id}/anular`, { motivo: 'Justo al cerrar el mes' }); await espera(700); await lento.query('COMMIT'); const r = await van;
      P('No se anula un cobro de un período que se está cerrando', r.s === 409 && (await q1('SELECT estado FROM pagos WHERE id=$1', [p2.id])).estado === 'pagado', r);
    } finally { lento.release(); await db.query('UPDATE clinicas SET fecha_bloqueo_contable=$2 WHERE id=$1', [cid, bloqueo]); }

    // ---------- cobertura principal ----------
    const as = (await q1("INSERT INTO aseguradoras (clinica_id, nombre, tipo) VALUES ($1,$2,'seguro') RETURNING id", [cid, `Seguro ${marca}`])).id;
    const planId = (await q1("INSERT INTO aseguradora_planes (clinica_id, aseguradora_id, nombre) VALUES ($1,$2,'Plan') RETURNING id", [cid, as])).id; let mal = 0; const vueltas = [];
    for (let i = 0; i < 8; i += 1) {
      const px = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES ($1,'Cober','Tura',$2,true) RETURNING id", [cid, `${marca}${i}`])).id;
      const x = await Promise.all([1, 2, 3].map((k) => req('POST', '/finanzas/coberturas', { pacienteId: px, planId, numeroAfiliado: `N${k}`, principal: true })));
      const pr = await n('SELECT count(*) n FROM paciente_coberturas WHERE paciente_id=$1 AND principal', [px]); vueltas.push([pr, ...x.map((y) => y.s)]); if (pr !== 1 || x.some((y) => y.s !== 201)) mal += 1;
    }
    P('Varias coberturas cargadas a la vez: siempre queda una sola principal', mal === 0, vueltas);

    // ---------- kit ----------
    const t = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES ($1,$2,1000) RETURNING id", [cid, `Kit ${marca}`])).id;
    await req('PUT', `/inventario/kits/${t}`, { items: [{ insumoId: a, cantidad: 2 }] });
    const k = await conFalla('tratamiento_kits', 'INSERT', `NEW.insumo_id=${Number(b)}`, () => req('PUT', `/inventario/kits/${t}`, { items: [{ insumoId: b, cantidad: 1 }] }));
    P('Si guardar un kit falla, queda el kit anterior', k.s === 500 && await n('SELECT count(*) n FROM tratamiento_kits WHERE tratamiento_id=$1 AND insumo_id=$2', [t, a]) === 1, k);

    // ---------- tareas automáticas ----------
    const tareas = require('../src/utils/tareas'); const T = `prueba_${marca}`; let veces = 0; const corre = () => tareas.ejecutar(T, async () => { veces += 1; });
    await db.query("INSERT INTO tareas_ejecuciones (nombre, inicio, latido, dueno) VALUES ($1, now() - interval '50 minutes', now() - interval '1 minute', 'otro')", [T]);
    const viva = await corre();
    P('Una tarea larga que sigue viva en otro servidor no se empieza de nuevo', viva.omitido === 'otro_servidor' && veces === 0, viva);
    await db.query("UPDATE tareas_ejecuciones SET latido=now() - interval '11 minutes' WHERE nombre=$1", [T]); await corre();
    P('Si ese servidor se cayó, otro la toma', veces === 1 && (await q1('SELECT ok FROM tareas_ejecuciones WHERE nombre=$1', [T])).ok === true);
    await tareas.ejecutar(T, async () => { await db.query("UPDATE tareas_ejecuciones SET dueno='nuevo', fin=NULL WHERE nombre=$1", [T]); });
    P('Y quien la perdió no pisa el resultado del que la tiene', (await q1('SELECT fin FROM tareas_ejecuciones WHERE nombre=$1', [T])).fin === null);
    await db.query('DELETE FROM tareas_ejecuciones WHERE nombre=$1', [T]);

    // ---------- operación única: un guardado que tarda ----------
    const real = global.setInterval; global.setInterval = (f, ms, ...r) => real(f, ms / 300, ...r); delete require.cache[require.resolve('../src/utils/operacionUnica')];
    const { operacionUnica } = require('../src/utils/operacionUnica'); const id = `lenta-${marca}-0000000000`;
    const rq = { method: 'POST', get: () => id, usuario: { id: 1, clinicaId: cid }, originalUrl: `/x/${marca}`, body: {} }; const rs = { json() { return this; }, on() {}, statusCode: 200, status() { return this; } };
    const viejas = async () => n("SELECT count(*) n FROM operaciones_unicas WHERE estado IS NULL AND creado_en < now() - interval '2 minutes'");
    await db.query("DELETE FROM operaciones_unicas WHERE estado IS NULL AND creado_en < now() - interval '2 minutes'");
    await operacionUnica(rq, rs, () => {}); await db.query("UPDATE operaciones_unicas SET creado_en=now() - interval '3 minutes' WHERE estado IS NULL"); const v1 = await viejas(); await espera(500); const v2 = await viejas();
    P('Un guardado que tarda más de dos minutos no se da por caído', v1 >= 1 && v2 === 0, { v1, v2 }); global.setInterval = real; rs.json({}); await espera(100);
  } catch (e) { P('La prueba terminó', false, e.stack); } finally {
    if (cid) await db.query('UPDATE clinicas SET fecha_bloqueo_contable=$2 WHERE id=$1', [cid, bloqueo]).catch(() => {});
    await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
