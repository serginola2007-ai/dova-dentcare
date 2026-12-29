// Sesiones y usuarios: lo que cambia junto se guarda junto, y dos pedidos a la vez no se pisan.
// Requiere DATABASE_URL y DOVA_URL, y una clínica de ejemplo (SLUG, por defecto san-roque, con PREFIJO+admin / CLAVE).
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const U = `${process.env.PREFIJO || 'm_'}admin`; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
const cookieDe = (r) => ((r.headers.get('set-cookie') || '').match(/dova_rt=([^;]+)/) || [])[1] || null;
const entrar = async (username, password) => { const r = await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password, clinicaSlug: SLUG }) }); return { s: r.status, rt: cookieDe(r), j: await r.json().catch(() => ({})) }; };
const renovar = async (rt) => { const r = await fetch(`${B}/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-dova-csrf': '1', cookie: `dova_rt=${rt}` }, body: '{}' }); return { s: r.status, rt: cookieDe(r), j: await r.json().catch(() => ({})) }; };

(async () => {
  const ids = []; let cid;
  try {
    await db.query('DELETE FROM login_intentos');
    cid = (await q1('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).id;
    const yo = await entrar(U, CLAVE); const T = yo.j.accessToken;
    const req = async (m, u, b, t = T) => { const r = await fetch(B + u, { method: m, headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
    const marca = String(Date.now()).slice(-8); const rol = async (c) => (await q1('SELECT id FROM roles WHERE clinica_id=$1 AND codigo=$2', [cid, c])).id;
    const adminRol = await rol('admin'); const recep = await rol('recepcion');
    const nuevo = async (n, r) => { const x = await req('POST', '/usuarios', { nombre: `Prueba ${n}`, username: `at_${n}_${marca}`, password: 'Zafiro-4821', rolId: r }); if (x.j && x.j.id) ids.push(x.j.id); await db.query('UPDATE usuarios SET debe_cambiar_clave=false WHERE id=$1', [x.j.id]); return { id: x.j.id, u: `at_${n}_${marca}` }; };

    // ---------- dos renovaciones en el mismo instante ----------
    const a = await nuevo('a', recep); let dobles = 0; let malas = 0;
    for (let i = 0; i < 8; i += 1) {
      const s = await entrar(a.u, 'Zafiro-4821'); const x = await Promise.all([1, 2, 3, 4].map(() => renovar(s.rt)));
      if (x.filter((y) => y.rt).length !== 1) dobles += 1;
      if (x.some((y) => y.s !== 200 || !y.j.accessToken)) malas += 1;
    }
    P('Renovar la sesión a la vez desde varias pestañas entrega una sola credencial nueva', dobles === 0, { dobles });
    P('Y todas las pestañas siguen adentro', malas === 0, { malas });

    // ---------- blanqueo de contraseña que falla a la mitad ----------
    const s1 = await entrar(a.u, 'Zafiro-4821'); const antes = await q1('SELECT password_hash h, token_version v, debe_cambiar_clave d FROM usuarios WHERE id=$1', [a.id]);
    await db.query(`CREATE OR REPLACE FUNCTION prueba_falla() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.usuario_id=${Number(a.id)} AND NEW.revocado THEN RAISE EXCEPTION 'falla de prueba'; END IF; RETURN NEW; END $f$`);
    await db.query('CREATE TRIGGER prueba_falla BEFORE UPDATE ON refresh_tokens FOR EACH ROW EXECUTE FUNCTION prueba_falla()');
    const f = await req('POST', `/usuarios/${a.id}/password`, { password: 'Topacio-7734', nuevaPassword: 'Topacio-7734' });
    await db.query('DROP TRIGGER prueba_falla ON refresh_tokens'); await db.query('DROP FUNCTION prueba_falla()');
    const desp = await q1('SELECT password_hash h, token_version v, debe_cambiar_clave d FROM usuarios WHERE id=$1', [a.id]);
    P('Si el cambio de contraseña falla a la mitad, no queda nada a medias', f.s === 500 && desp.h === antes.h && desp.v === antes.v && desp.d === antes.d, { f: f.s, antes, desp });
    const ok = await req('POST', `/usuarios/${a.id}/password`, { password: 'Topacio-7734', nuevaPassword: 'Topacio-7734' });
    const v = await req('GET', '/notificaciones/contador', undefined, s1.j.accessToken); const r2 = await renovar(s1.rt);
    P('Al repetirlo sale bien y la sesión abierta se corta al instante', ok.s < 300 && v.s === 401 && r2.s === 401, { ok, v: v.s, r2: r2.s });

    // ---------- nunca sin administradores ----------
    const b = await nuevo('b', adminRol); const c = await nuevo('c', adminRol); let sinNadie = 0;
    const otros = (await db.query("SELECT u.id FROM usuarios u JOIN roles r ON r.id=u.rol_id WHERE u.clinica_id=$1 AND r.codigo='admin' AND u.activo AND u.id <> ALL($2)", [cid, [b.id, c.id]])).rows.map((x) => x.id);
    const tb = (await entrar(b.u, 'Zafiro-4821')).j.accessToken; const tc = (await entrar(c.u, 'Zafiro-4821')).j.accessToken;
    try {
      await db.query('UPDATE usuarios SET activo=false WHERE id = ANY($1)', [otros]);
      const x = await Promise.all([req('PUT', `/usuarios/${c.id}`, { activo: false }, tb), req('PUT', `/usuarios/${b.id}`, { activo: false }, tc)]);
      const quedan = Number((await q1("SELECT count(*) n FROM usuarios u JOIN roles r ON r.id=u.rol_id WHERE u.clinica_id=$1 AND r.codigo='admin' AND u.activo", [cid])).n);
      if (!quedan) sinNadie += 1;
      P('Dos administradores que se dan de baja entre sí a la vez: siempre queda uno', sinNadie === 0 && quedan === 1 && x.some((y) => y.s === 200), { quedan, x: x.map((y) => [y.s, y.j && y.j.error]) });
    } finally { await db.query('UPDATE usuarios SET activo=true WHERE id = ANY($1)', [otros]); }
  } catch (e) { P('La prueba terminó', false, e.stack); } finally {
    await db.query('DROP TRIGGER IF EXISTS prueba_falla ON refresh_tokens').catch(() => {}); await db.query('DROP FUNCTION IF EXISTS prueba_falla()').catch(() => {});
    if (ids.length) await db.query("UPDATE usuarios SET activo=false, eliminado_en=now(), username=left(username,60)||'~eliminado-'||id WHERE id = ANY($1)", [ids]);
    await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
