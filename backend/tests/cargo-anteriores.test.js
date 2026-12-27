// Cargar atenciones anteriores (turnos atendidos sin cargo): lista, reglas, permisos,
// carga elegida, que no se duplique y que un pago a cuenta previo las cubra.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const q1 = async (sql, p) => (await db.query(sql, p)).rows[0];
const login = async (u, c) => { await db.query('DELETE FROM login_intentos'); return (await req('POST', '/auth/login', { username: u, password: c })).j.accessToken; };

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  const antes = await q1('SELECT fecha_bloqueo_contable AS f, cargo_al_atender AS c FROM clinicas WHERE id=1');
  try {
    const A = await login('admin', 'admin');
    const R = await login('recep1', 'clave123');
    const suf = String(Date.now() % 1000000).padStart(6, '0');
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
    const dia = (n) => new Date(Date.parse(`${hoy}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
    // Como antes de la 0063: el cargo estaba apagado mientras se atendía.
    await db.query('UPDATE clinicas SET cargo_al_atender=false, fecha_bloqueo_contable=NULL WHERE id=1');
    const odo = (await q1('SELECT id FROM odontologos WHERE clinica_id=1 AND activo ORDER BY id LIMIT 1')).id;
    const tr = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio, categoria) VALUES (1,$1,200000,'General') RETURNING id", [`Ant ${suf}`])).id;
    const trPlan = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio, categoria) VALUES (1,$1,300000,'General') RETURNING id", [`AntPlan ${suf}`])).id;
    let nPac = 0;
    const pac = async (n) => (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES (1,$1,'Anterior',$2) RETURNING id", [n, `7${suf}${nPac++}`])).id;
    let hora = 6;
    const turno = async (p, t, fecha, estado = 'atendido') => (await q1('INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES (1,$1,$2,$3,$4,$5,$6) RETURNING id', [p, odo, fecha, `${String(hora++).padStart(2, '0')}:00`, t, estado])).id;

    const pDebe = await pac('Debe');
    const pPago = await pac('Pagó');
    const pPlan = await pac('EnPlan');
    const t1 = await turno(pDebe, tr, dia(20));
    const t2 = await turno(pPago, tr, dia(30));
    await db.query("INSERT INTO pagos (clinica_id, paciente_id, monto, metodo, estado, fecha) VALUES (1,$1,200000,'efectivo','pagado', $2::date + time '11:00')", [pPago, dia(30)]);
    const t3 = await turno(pPlan, trPlan, dia(10));
    await db.query("INSERT INTO planes_tratamiento (clinica_id, paciente_id, tratamiento_id, estado, nombre, precio) VALUES (1,$1,$2,'en_proceso','Plan',300000)", [pPlan, trPlan]);
    const tViejo = await turno(pDebe, tr, dia(200));
    const tNoAtendido = await turno(pDebe, tr, dia(5), 'cancelado');

    P('recepción no puede ver la lista', (await req('GET', '/finanzas/cargo-atencion/anteriores', undefined, R)).s === 403);
    P('recepción no puede cargar', (await req('POST', '/finanzas/cargo-atencion/anteriores', { turnoIds: [t1] }, R)).s === 403);
    P('fecha futura: 400', (await req('GET', `/finanzas/cargo-atencion/anteriores?hasta=${dia(-3)}`, undefined, A)).s === 400);
    P('fecha inválida: 400', (await req('GET', '/finanzas/cargo-atencion/anteriores?desde=ayer', undefined, A)).s === 400);
    const l = await req('GET', '/finanzas/cargo-atencion/anteriores', undefined, A);
    const ids = l.j.lista.map((x) => x.turnoId);
    P('por defecto mira los últimos 90 días', l.s === 200 && l.j.desde === dia(90) && l.j.hasta === hoy, l.j && { desde: l.j.desde, hasta: l.j.hasta });
    P('lista los atendidos sin cargo, con el precio de hoy', ids.includes(t1) && ids.includes(t2) && l.j.lista.find((x) => x.turnoId === t1).monto === 200000, l.j.lista.slice(-4));
    P('no lista el que está en un plan (y lo cuenta como omitido)', !ids.includes(t3) && l.j.omitidos.en_plan >= 1, l.j.omitidos);
    P('no lista turnos fuera de fecha ni no atendidos', !ids.includes(tViejo) && !ids.includes(tNoAtendido));
    const l2 = await req('GET', `/finanzas/cargo-atencion/anteriores?desde=${dia(365)}`, undefined, A);
    P('con un año de rango aparece el viejo', l2.j.lista.some((x) => x.turnoId === tViejo));

    // Período cerrado: el de hace 30 días queda fuera
    await db.query('UPDATE clinicas SET fecha_bloqueo_contable=$1 WHERE id=1', [dia(25)]);
    const l3 = await req('GET', '/finanzas/cargo-atencion/anteriores', undefined, A);
    P('un mes cerrado no se carga', !l3.j.lista.some((x) => x.turnoId === t2) && l3.j.omitidos.periodo_cerrado >= 1, l3.j.omitidos);
    await db.query('UPDATE clinicas SET fecha_bloqueo_contable=NULL WHERE id=1');

    const c = await req('POST', '/finanzas/cargo-atencion/anteriores', { turnoIds: [t1, t2, t3, tNoAtendido, 99999999] }, A);
    P('carga solo los que corresponden', c.s === 200 && c.j.cargados === 2 && c.j.total === 400000 && c.j.omitidos.en_plan === 1 && c.j.omitidos.no_encontrado === 2, c.j);
    const aj = (await db.query("SELECT turno_id, monto::int, fecha::text FROM ajustes_cuenta WHERE tipo='atencion' AND turno_id = ANY($1::int[]) ORDER BY turno_id", [[t1, t2, t3]])).rows;
    P('el cargo lleva la fecha del turno', aj.length === 2 && aj.find((x) => x.turno_id === t1).fecha === dia(20), aj);
    const c2 = await req('POST', '/finanzas/cargo-atencion/anteriores', { turnoIds: [t1, t2] }, A);
    P('repetir no duplica', c2.j.cargados === 0 && c2.j.omitidos.ya_cargado === 2, c2.j);
    P('ya no aparecen en la lista', !(await req('GET', '/finanzas/cargo-atencion/anteriores', undefined, A)).j.lista.some((x) => [t1, t2].includes(x.turnoId)));

    const { atencionesPendientes } = require('../src/modules/finanzas-ext/cargo-atencion');
    P('el que no pagó queda debiendo la atención', (await atencionesPendientes(1, pDebe)).pendiente === 200000);
    P('el que ya había pagado a cuenta no queda debiendo', (await atencionesPendientes(1, pPago)).pendiente === 0);
    P('lista vacía: 400', (await req('POST', '/finanzas/cargo-atencion/anteriores', { turnoIds: [] }, A)).s === 400);
    const otraClinica = (await q1('SELECT t.id FROM turnos t WHERE t.clinica_id<>1 AND t.estado=$1 LIMIT 1', ['atendido']));
    if (otraClinica) {
      const x = await req('POST', '/finanzas/cargo-atencion/anteriores', { turnoIds: [otraClinica.id] }, A);
      P('un turno de otra clínica no se carga', x.j.cargados === 0 && x.j.omitidos.no_encontrado === 1, x.j);
    }
    const aud = await q1("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND accion='cargo_atenciones_anteriores' AND creado_en > now() - interval '5 minutes'");
    P('queda en la auditoría', aud.n >= 2, aud);
    P('el interruptor sigue apagado (no se tocó)', (await q1('SELECT cargo_al_atender c FROM clinicas WHERE id=1')).c === false);
  } catch (e) { P('sin errores', false, e.stack); }
  await db.query('UPDATE clinicas SET fecha_bloqueo_contable=$1, cargo_al_atender=$2 WHERE id=1', [antes.f, antes.c]);
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
