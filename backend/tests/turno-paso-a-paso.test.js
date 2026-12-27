// Del «Llegó» al cobro: pasos del turno, lo que debe quien se atendió, permisos y clínicas.
// Requiere DATABASE_URL y DOVA_URL.
const { Pool } = require('pg');
const { cifrar } = require('../src/utils/claves');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const u = `paso_${suf}`; let pac; let odo; let trat;
  try {
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido) VALUES (1,'Paso',$1) RETURNING id", [`P${suf}`])).id;
    odo = (await q1("INSERT INTO odontologos (clinica_id, nombre, matricula) VALUES (1,$1,$2) RETURNING id", [`Dr. Paso ${suf}`, `P${suf}`])).id;
    trat = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES (1,$1,120000) RETURNING id", [`Paso ${suf}`])).id;
    const hoy = (await q1("SELECT to_char((now() AT TIME ZONE 'America/Asuncion')::date,'YYYY-MM-DD') AS d")).d;
    const turno = (await q1("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES (1,$1,$2,$3,'10:00',$4,'confirmado') RETURNING id", [pac, odo, hoy, trat])).id;
    const ver = async (tok = A, extra = '&conSaldo=1') => (await req('GET', `/agenda?desde=${hoy}&hasta=${hoy}${extra}`, undefined, tok)).j.find((t) => t.id === turno);
    P('Llegó', (await req('POST', `/operaciones/flujo/${turno}/llegada`, {}, A)).s === 200);
    const l1 = (await ver()).llegada_en; await new Promise((r) => setTimeout(r, 1100)); await req('POST', `/operaciones/flujo/${turno}/llegada`, {}, A);
    P('Tocar «Llegó» otra vez no reinicia la espera', l1 && (await ver()).llegada_en === l1, [l1, (await ver()).llegada_en]);
    P('Todavía no se atendió: no dice deuda', (await ver()).paciente_debe === undefined);
    await req('POST', `/operaciones/flujo/${turno}/sillon`, {}, A); await req('POST', `/operaciones/flujo/${turno}/finalizado`, {}, A);
    let t = await ver(); P('Al terminar queda atendido y dice cuánto debe', t.estado === 'atendido' && t.paciente_debe === 120000, t);
    P('Sin pedirlo no viaja', (await ver(A, '')).paciente_debe === undefined);
    // Una cuota que vence más adelante no se cobra hoy
    const plan = await req('POST', '/planes-pago', { pacienteId: pac, total: 300000, cantidadCuotas: 3, fechaInicio: '2031-01-10' }, A);
    t = await ver(); P('Las cuotas que todavía no vencen no se suman', plan.s === 201 && t.paciente_debe === 120000, { plan, debe: t.paciente_debe });
    const pago = await req('POST', '/pagos', { pacienteId: pac, monto: 120000, metodo: 'efectivo', concepto: 'Prueba' }, A);
    t = await ver(); P('Cobrado: ya no debe', pago.s === 201 && t.paciente_debe === 0, [pago, t.paciente_debe]);
    const r = await req('PUT', `/agenda/${turno}`, { estado: 'confirmado' }, A); t = await ver();
    P('Si se marcó por error, vuelve sin quedar «terminado»', r.s === 200 && t.estado === 'confirmado' && !t.finalizado_en && t.llegada_en === l1, [r, t]);
    // Sin permiso de cobros: ve la agenda y no la deuda
    const rol = (await q1("INSERT INTO roles (clinica_id, codigo, nombre) VALUES (1,$1,'Solo agenda') RETURNING id", [u])).id;
    await db.query("INSERT INTO rol_permisos (rol_id, permiso_id) SELECT $1, id FROM permisos WHERE codigo='agenda.view'", [rol]);
    await db.query('INSERT INTO usuarios (clinica_id, username, password_hash, nombre, rol_id, activo, debe_cambiar_clave) VALUES (1,$1,$2,$3,$4,true,false)', [u, await cifrar('Prueba1234'), 'Solo agenda', rol]);
    const S = (await req('POST', '/auth/login', { username: u, password: 'Prueba1234' })).j.accessToken;
    await req('POST', `/operaciones/flujo/${turno}/finalizado`, {}, A);
    t = await ver(S); P('Sin permiso de cobros no recibe la deuda', t && t.paciente_debe === undefined, t);
    P('Ni puede mover el turno', (await req('POST', `/operaciones/flujo/${turno}/llegada`, {}, S)).s === 403);
    P('Un turno que no existe', (await req('POST', '/operaciones/flujo/999999999/llegada', {}, A)).s === 404);
  } catch (e) { P(`Se cortó: ${e.message}`, false, e.stack); } finally {
    await db.query('UPDATE usuarios SET activo=false WHERE username=$1', [u]); if (pac) await db.query('UPDATE pacientes SET activo=false WHERE id=$1', [pac]); if (odo) await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [odo]); if (trat) await db.query('UPDATE tratamientos SET activo=false WHERE id=$1', [trat]); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.length && res.every(Boolean) ? 0 : 1);
})();
