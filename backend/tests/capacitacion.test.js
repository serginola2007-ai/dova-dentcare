/* Aprender DOVA: avance de cada uno, vista del equipo solo para quien administra usuarios, y recorridos coherentes con el servidor. */
const { Pool } = require('pg'); const fs = require('fs'); const path = require('path');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const U = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const { LECCIONES } = require('../src/modules/capacitacion/capacitacion.routes');
(async () => {
  try {
    await db.query('DELETE FROM login_intentos');
    const entrar = async (u, slug = SLUG) => { const r = await (await fetch(`${U}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: process.env.CLAVE || 'admin', clinicaSlug: slug }) })).json(); return async (m, ruta) => { const x = await fetch(`${U}/api/capacitacion${ruta}`, { method: m, headers: { authorization: `Bearer ${r.accessToken}`, 'content-type': 'application/json' } }); return { st: x.status, d: await x.json().catch(() => null) }; }; };
    const ids = (await db.query("SELECT u.id FROM usuarios u JOIN clinicas c ON c.id=u.clinica_id WHERE c.slug=$1 AND u.username IN ('m_admin','m_recepcion','m_odontologo')", [SLUG])).rows.map((x) => x.id); await db.query('DELETE FROM capacitacion_avance WHERE usuario_id = ANY($1::int[])', [ids]);
    const adm = await entrar('m_admin'); const rec = await entrar('m_recepcion'); const odo = await entrar('m_odontologo'); let r;
    r = await rec('GET', '/'); P('Empieza sin recorridos', r.st === 200 && !r.d.terminadas.length, r);
    await db.query("UPDATE usuarios SET creado_en=now() WHERE id=ANY($1::int[])", [ids]); P('A quien recién entra se le ofrece', (await rec('GET', '/')).d.nuevo === true);
    r = await rec('POST', '/agenda'); P('Al terminar uno, ya no', (await rec('GET', '/')).d.nuevo === false); P('Termina uno', r.st === 200, r); await rec('POST', '/agenda'); r = await rec('GET', '/'); P('Repetirlo no lo duplica', r.d.terminadas.length === 1 && r.d.terminadas[0].leccion === 'agenda', r);
    r = await rec('POST', '/inventada'); P('Uno que no existe: 404', r.st === 404, r); r = await odo('GET', '/'); P('Cada uno ve lo suyo', !r.d.terminadas.length, r);
    r = await odo('GET', '/equipo'); P('El equipo no lo ve cualquiera', r.st === 403, r); r = await adm('GET', '/equipo'); P('El administrador ve el avance', r.st === 200 && r.d.some((u) => u.terminadas.includes('agenda')) && r.d.some((u) => !u.terminadas.length), r);
    const cid = (await db.query('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).rows[0].id; const propios = new Set((await db.query('SELECT id FROM usuarios WHERE clinica_id=$1', [cid])).rows.map((x) => x.id)); P('Solo gente de su clínica', r.d.every((u) => propios.has(u.id)));
    P('Sin sesión: 401', (await fetch(`${U}/api/capacitacion`)).status === 401);
    const js = fs.readFileSync(path.join(__dirname, '../../frontend/app/components/recorridos.js'), 'utf8'); const enFrente = [...js.matchAll(/\{ id: '([a-z]+)', titulo: '[^']+', permisos/g)].map((x) => x[1]); P('Los recorridos del frente y del servidor son los mismos', enFrente.sort().join() === [...LECCIONES].sort().join(), { enFrente });
    const usados = [...js.matchAll(/(?:permisos: \['|solo: ')([a-z_.]+)'/g)].map((x) => x[1]); const hay = new Set((await db.query('SELECT codigo FROM permisos')).rows.map((x) => x.codigo)); P('Todos sus permisos existen', usados.length > 8 && usados.every((x) => hay.has(x)), usados.filter((x) => !hay.has(x)));
    await db.query("UPDATE usuarios SET creado_en=now() - interval '200 days' WHERE id=ANY($1::int[])", [ids]); await db.query('DELETE FROM capacitacion_avance WHERE usuario_id = ANY($1::int[])', [ids]);
  } catch (e) { P('error inesperado', false, e.stack); } finally { await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
})();
