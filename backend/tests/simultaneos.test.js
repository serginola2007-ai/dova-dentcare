// Doble envío y uso simultáneo: cobros, planes de cuotas (crear, anular, reabrir cuota), sesiones, turnos, caja y facturas.
// Requiere DATABASE_URL y DOVA_URL, y una clínica de ejemplo (SLUG, por defecto san-roque, con PREFIJO+admin / CLAVE).
const crypto = require('crypto'); const net = require('net'); const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const URL0 = process.env.DOVA_URL || 'http://localhost:4500'; const B = `${URL0}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const U = `${process.env.PREFIJO || 'm_'}admin`; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0]; const n = async (s, p) => Number((await q1(s, p)).n);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let cid; let pac;
  try {
    await db.query('DELETE FROM login_intentos');
    cid = (await q1('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).id;
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: U, password: CLAVE, clinicaSlug: SLUG }) })).json()).accessToken;
    const req = async (m, u, b, op) => { const r = await fetch(B + u, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json', ...(op ? { 'x-dova-operacion': op } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); return { s: r.status, rep: r.headers.get('x-dova-repetida'), j: await r.json().catch(() => null) }; };
    const varios = (k, f) => Promise.all(Array.from({ length: k }, (_, i) => f(i)));
    const cuantos = (l, s) => l.filter((x) => x.s === s).length;
    pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES ($1,'Simul','Taneo',$2,true) RETURNING id", [cid, String(Date.now()).slice(-7)])).id;
    const pagos = () => n("SELECT count(*) n FROM pagos WHERE paciente_id=$1 AND estado='pagado'", [pac]);

    // ---------- operación única ----------
    const op = crypto.randomUUID(); const cobro = { pacienteId: pac, monto: 50000, metodo: 'efectivo', concepto: 'Consulta' };
    const x = await varios(6, () => req('POST', '/pagos', cobro, op));
    P('El mismo cobro mandado 6 veces a la vez se guarda una sola vez', await pagos() === 1 && cuantos(x, 201) === 6 && new Set(x.map((y) => y.j.id)).size === 1, x.map((y) => [y.s, y.j]));
    const otra = await req('POST', '/pagos', cobro, op);
    P('Un reintento posterior devuelve el mismo cobro', otra.rep === '1' && otra.j.id === x[0].j.id && await pagos() === 1, otra);
    await req('POST', '/pagos', { ...cobro, monto: 60000 }, op);
    P('Con otro monto es otra operación', await pagos() === 2);
    await req('POST', '/pagos', cobro, crypto.randomUUID());
    P('Dos cobros iguales pero hechos aparte se guardan los dos', await pagos() === 3);
    const op2 = crypto.randomUUID(); const mal = await varios(2, () => req('POST', '/pagos', { ...cobro, monto: -5 }, op2));
    P('Un error también se repite igual y no guarda nada', cuantos(mal, 400) === 2 && await pagos() === 3, mal);

    // Se corta la conexión después de mandar el pedido y antes de la respuesta.
    const op3 = crypto.randomUUID(); const cuerpo = JSON.stringify({ ...cobro, monto: 70000 }); const u = new URL(URL0);
    await new Promise((ok, no) => {
      const s = net.connect(Number(u.port || 80), u.hostname, () => { s.write(`POST /api/pagos HTTP/1.1\r\nHost: ${u.host}\r\nAuthorization: Bearer ${tok}\r\nContent-Type: application/json\r\nX-DOVA-Operacion: ${op3}\r\nContent-Length: ${Buffer.byteLength(cuerpo)}\r\n\r\n${cuerpo}`, () => setTimeout(() => { s.destroy(); ok(); }, 4)); }); s.on('error', no);
    });
    await espera(800);
    const tras = await req('POST', '/pagos', { ...cobro, monto: 70000 }, op3);
    P('Conexión cortada al guardar y reintento: queda un solo cobro', await n("SELECT count(*) n FROM pagos WHERE paciente_id=$1 AND monto=70000", [pac]) === 1 && tras.s === 201, tras);

    // ---------- plan de cuotas ----------
    const pres = async (total) => (await q1("INSERT INTO presupuestos (clinica_id, paciente_id, total, estado) VALUES ($1,$2,$3,'aceptado') RETURNING id", [cid, pac, total])).id;
    const pr = await pres(1200000); const armar = (k, extra = {}) => ({ pacienteId: pac, presupuestoId: pr, total: 1200000, entrega: 0, cantidadCuotas: k, ...extra });
    const pl = await varios(5, () => req('POST', '/planes-pago', armar(4)));
    P('Cinco pedidos de financiar el mismo presupuesto: un solo plan', cuantos(pl, 201) === 1 && cuantos(pl, 409) === 4, pl.map((y) => y.s));
    const plan = pl.find((y) => y.s === 201).j;
    P('El plan no puede superar el presupuesto', (await req('POST', '/planes-pago', { ...armar(4), presupuestoId: await pres(100), total: 5000 })).s === 400);
    const ajeno = await q1('SELECT id FROM presupuestos WHERE clinica_id<>$1 LIMIT 1', [cid]);
    if (ajeno) P('No se puede financiar un presupuesto de otra clínica', (await req('POST', '/planes-pago', { ...armar(4), presupuestoId: ajeno.id })).s === 400);
    const c1 = plan.cuotas[0]; const pagarC = () => ({ pacienteId: pac, cuotaId: c1.id, monto: 300000, metodo: 'efectivo' });
    const pc = await varios(5, () => req('POST', '/pagos', pagarC()));
    P('Cinco cobros de la misma cuota: uno solo', cuantos(pc, 201) === 1 && cuantos(pc, 409) === 4, pc.map((y) => y.s));
    const est = async (id) => (await q1('SELECT estado FROM cuotas WHERE id=$1', [id])).estado;
    const pagoC = pc.find((y) => y.s === 201).j.id;
    const an = await varios(3, () => req('POST', `/pagos/${pagoC}/anular`, { motivo: 'Se cargó por error' }));
    P('Anular el cobro (tres veces a la vez): se anula una vez y la cuota vuelve a pendiente', cuantos(an, 200) === 1 && await est(c1.id) === 'pendiente', { an: an.map((y) => y.s), e: await est(c1.id) });
    P('La cuota reabierta se puede volver a cobrar', (await req('POST', '/pagos', pagarC())).s === 201 && await est(c1.id) === 'pagada');
    P('Anular el plan exige el motivo', (await req('POST', `/planes-pago/${plan.id}/anular`, {})).s === 400);
    const [ca, pa] = await Promise.all([req('POST', `/planes-pago/${plan.id}/anular`, { motivo: 'Eran seis cuotas' }), req('POST', '/pagos', { pacienteId: pac, cuotaId: plan.cuotas[1].id, monto: 300000, metodo: 'efectivo' })]);
    const e2 = await est(plan.cuotas[1].id); const hayPago = await n("SELECT count(*) n FROM pagos WHERE cuota_id=$1 AND estado='pagado'", [plan.cuotas[1].id]);
    P('Anular el plan mientras se cobra una cuota: nunca queda una cuota anulada con cobro', ca.s === 200 && ((e2 === 'pagada' && hayPago === 1) || (e2 === 'anulada' && hayPago === 0 && pa.s === 409)), { ca: ca.s, pa: pa.s, e2, hayPago });
    P('Las cuotas sin pagar quedan anuladas y las pagadas no cambian', await est(c1.id) === 'pagada' && await est(plan.cuotas[2].id) === 'anulada' && await est(plan.cuotas[3].id) === 'anulada');
    P('Una cuota anulada no se puede cobrar', (await req('POST', '/pagos', { pacienteId: pac, cuotaId: plan.cuotas[3].id, monto: 300000, metodo: 'efectivo' })).s === 409);
    P('Un plan anulado no se anula dos veces', (await req('POST', `/planes-pago/${plan.id}/anular`, { motivo: 'otra vez' })).s === 409);
    const falta = 1200000 - 300000 * (1 + hayPago); const nuevo = await req('POST', '/planes-pago', armar(6, { total: falta }));
    P('Se puede armar otro plan por lo que falta', nuevo.s === 201 && nuevo.j.cuotas.length === 6 && nuevo.j.cuotas.reduce((s, y) => s + Number(y.monto), 0) === falta, nuevo);
    const cob = await req('GET', '/cobranza/pendientes'); const nums = new Set(plan.cuotas.map((y) => y.id));
    P('Las cuotas anuladas no se reclaman', !cob.j.cuotas.some((y) => nums.has(y.id)));
    const pr2 = await pres(600000); const p2 = (await req('POST', '/planes-pago', armar(3, { presupuestoId: pr2, total: 600000 }))).j;
    const canc = await req('PATCH', `/presupuestos/${pr2}/estado`, { estado: 'cancelado' });
    P('Cancelar el presupuesto anula su plan y sus cuotas', canc.s === 200 && await est(p2.cuotas[0].id) === 'anulada' && (await q1('SELECT estado, cancelado_motivo m FROM planes_pago WHERE id=$1', [p2.id])).estado === 'cancelado', canc);

    // ---------- sesiones, turnos, atención, caja, factura ----------
    const od = (await q1('SELECT id FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY id LIMIT 1', [cid])).id; const tr = (await q1('SELECT id FROM tratamientos WHERE clinica_id=$1 AND activo AND precio>0 ORDER BY id LIMIT 1', [cid])).id;
    const pt = (await q1("INSERT INTO planes_tratamiento (clinica_id, paciente_id, odontologo_id, nombre, precio, sesiones_totales, estado) VALUES ($1,$2,$3,'Prueba',500000,9,'aprobado') RETURNING id", [cid, pac, od])).id;
    const hoy = (await q1("SELECT to_char(now() AT TIME ZONE 'America/Asuncion','YYYY-MM-DD') h")).h;
    const ses = await varios(5, (i) => req('POST', `/planes-tratamiento/${pt}/sesiones`, { fecha: hoy, procedimiento: `Paso ${i}` }));
    const sn = (await db.query('SELECT numero FROM sesiones_tratamiento WHERE plan_id=$1 ORDER BY numero', [pt])).rows.map((y) => y.numero).join();
    P('Cinco sesiones a la vez: numeradas del 1 al 5, sin repetir', sn === '1,2,3,4,5' && Number((await q1('SELECT sesiones_realizadas s FROM planes_tratamiento WHERE id=$1', [pt])).s) === 5, { sn, s: ses.map((y) => [y.s, y.j && y.j.error]) });
    const fecha = (await q1("SELECT to_char(current_date + 200 + (random()*300)::int,'YYYY-MM-DD') f")).f;
    const tu = await varios(8, () => req('POST', '/agenda', { pacienteId: pac, odontologoId: od, fecha, horaInicio: '10:00', duracionMinutos: 30, tratamientoId: tr }));
    P('Ocho turnos en el mismo horario: entra uno solo', cuantos(tu, 201) === 1 && cuantos(tu, 409) === 7, tu.map((y) => [y.s, y.j && y.j.error && y.j.error.message]));
    const t = tu.find((y) => y.s === 201);
    if (t) {
      await db.query('UPDATE turnos SET fecha=$2 WHERE id=$1', [t.j.id, hoy]);
      const at = await varios(5, () => req('PATCH', `/agenda/${t.j.id}/estado`, { estado: 'atendido' }));
      P('Marcar atendido cinco veces a la vez: un solo cargo y un solo descuento de insumos', await n("SELECT count(*) n FROM ajustes_cuenta WHERE turno_id=$1 AND tipo='atencion'", [t.j.id]) === 1
        && await n("SELECT COALESCE(max(k),0) n FROM (SELECT count(*) k FROM consumos_turno WHERE turno_id=$1 GROUP BY insumo_id, origen) z", [t.j.id]) <= 1, at.map((y) => y.s));
    }
    const mv = (await q1("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio) VALUES ($1,$2,$3,$4,'15:00') RETURNING id", [cid, pac, od, fecha])).id;
    const mo = await varios(4, (i) => req('PUT', `/agenda/${mv}`, { horaInicio: `1${6 + (i % 3)}:30` }));
    P('Cuatro personas mueven el mismo turno a la vez: ningún error interno y queda en un solo horario pedido', mo.every((y) => [200, 409].includes(y.s)) && mo.some((y) => y.s === 200), mo.map((y) => [y.s, y.j && y.j.error]));
    const ab = await varios(5, () => req('POST', '/caja/abrir', { montoInicial: 0 }));
    P('Abrir la caja cinco veces: nunca hay dos abiertas', await n("SELECT count(*) n FROM caja_aperturas WHERE clinica_id=$1 AND estado='abierta'", [cid]) === 1, ab.map((y) => y.s));
    const fac = await varios(6, () => req('POST', '/facturacion', { pacienteId: pac, items: [{ descripcion: 'Consulta', cantidad: 1, precioUnitario: 10000, iva: 10 }], metodoPago: 'efectivo' }));
    const okF = fac.filter((y) => y.s === 201).map((y) => y.j.numero_completo || (y.j.factura && y.j.factura.numero_completo));
    P('Seis comprobantes a la vez: seis números distintos', okF.length === 6 && new Set(okF).size === 6, fac.map((y) => [y.s, y.j && y.j.error]));
    const t0 = Date.now(); const lec = await varios(150, (i) => req('GET', ['/pacientes?pagina=1', '/agenda?desde=2026-12-01&hasta=2026-12-31', '/caja/estado', '/finanzas/antiguedad-deuda', '/notificaciones'][i % 5]));
    P(`150 consultas a la vez responden bien (${Date.now() - t0} ms)`, lec.every((y) => y.s === 200), [...new Set(lec.map((y) => y.s))]);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    if (pac) await db.query('UPDATE pacientes SET activo=false WHERE id=$1', [pac]);
    await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
