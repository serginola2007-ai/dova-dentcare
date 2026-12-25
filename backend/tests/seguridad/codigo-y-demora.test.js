/* Código de activación del portal: los intentos fallidos cuentan de verdad (aunque lleguen desde muchas IP) y la demora del ingreso no revela cuentas. */
const crypto = require('crypto'); const { Pool } = require('pg'); const bcrypt = require('bcryptjs');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`; const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : JSON.stringify(d)); };
const pedir = async (u, b) => { const r = await fetch(B + u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
(async () => {
  try {
    await db.query('DELETE FROM login_intentos'); const suf = Date.now() % 1e7; const ci = `7${suf}`; const c = (await db.query("SELECT id, slug FROM clinicas WHERE slug='clinica-b'")).rows[0];
    const svc = require('../../src/modules/web/portal.service'); const pid = (await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES ($1,'Codigo','Prueba',$2) RETURNING id", [c.id, ci])).rows[0].id;
    // El mismo cálculo que guarda el servicio, con un código conocido.
    const poner = async (cod) => (await db.query("INSERT INTO web_codigos (clinica_id, ci, paciente_id, codigo_hash, expira_en) VALUES ($1,$2,$3,$4, now()+interval '1 hour') RETURNING id", [c.id, ci, pid, svc._internos.hashCodigo(`${c.id}:${ci}`, cod)])).rows[0].id;
    const id = await poner('123456'); const probar = (cod) => svc.activar({ ci, codigo: cod, clave: 'ClaveNueva1' }, `10.${crypto.randomInt(250)}.${crypto.randomInt(250)}.9`, { id: c.id }).then(() => 200, (e) => e.status || e.statusCode);
    for (let i = 0; i < 5; i += 1) await probar(String(200000 + i)); const k = (await db.query('SELECT intentos, usado FROM web_codigos WHERE id=$1', [id])).rows[0]; P('Cinco códigos mal desde IP distintas: quedan contados', k.intentos === 5, k); P('Después de cinco, ni el correcto sirve', await probar('123456') === 429); P('Y el código queda anulado', (await db.query('SELECT usado FROM web_codigos WHERE id=$1', [id])).rows[0].usado === true);
    await poner('654321'); P('Con un código nuevo entra', await probar('654321') === 200); const mal = await svc.ingresar({ usuario: ci, clave: 'otra-clave-9' }, '10.9.9.9', { id: c.id }).catch((e) => e.status || e.statusCode); P('Portal: contraseña mal, 401', mal === 401, mal);
    // Demora del personal: cuenta real contra inexistente.
    const med = async (u) => { const t = []; for (let i = 0; i < 5; i += 1) { await db.query('DELETE FROM login_intentos'); const t0 = performance.now(); await pedir('/auth/login', { username: u, password: 'NoEsLaClave1', clinicaSlug: c.slug }); t.push(performance.now() - t0); } return t.sort((a, b) => a - b)[2]; };
    const [a, b] = [await med('adminb'), await med('nadie-zz')]; P(`La demora no distingue una cuenta real de una inexistente (${Math.round(a)} y ${Math.round(b)} ms)`, Math.abs(a - b) < Math.max(60, 0.35 * Math.max(a, b)), { a, b });
    await db.query("UPDATE usuarios SET password_hash=$2 WHERE clinica_id=$1 AND username='adminb'", [c.id, bcrypt.hashSync('Clave1234!', 10)]); await pedir('/auth/login', { username: 'adminb', password: 'Clave1234!', clinicaSlug: c.slug }); await new Promise((r) => setTimeout(r, 800));
    P('Una clave con cifrado viejo se refuerza sola al ingresar', bcrypt.getRounds((await db.query("SELECT password_hash h FROM usuarios WHERE clinica_id=$1 AND username='adminb'", [c.id])).rows[0].h) === 12);
  } catch (e) { P('error inesperado', false, e.stack); } finally { await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
})();
