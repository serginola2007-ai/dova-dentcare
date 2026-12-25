/* Varios servidores a la vez, apagado ordenado, SSL, tareas automáticas y despliegue en Netlify.
   Levanta sus PROPIOS servidores (puertos 4531 y 4532) contra DATABASE_URL. Requiere SLUG/PREFIJO/CLAVE de la clínica de ejemplo. */
const { spawn, spawnSync } = require('child_process'); const path = require('path'); const fs = require('fs'); const os = require('os'); const { Pool } = require('pg');
const raiz = path.join(__dirname, '..'); const db = new Pool({ connectionString: process.env.DATABASE_URL });
const SLUG = process.env.SLUG || 'san-roque'; const PRE = process.env.PREFIJO || 'm_'; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const pausa = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const CRON = 'cron-secreto-de-prueba-0123456789';
function servidor(puerto, extra = {}) {
  const h = spawn('node', ['src/server.js'], { cwd: raiz, env: { ...process.env, PORT: String(puerto), RECORDATORIOS_AUTOMATICOS: 'false', CRON_SECRET: CRON, DOVA_VARIAS_INSTANCIAS: 'true', LOGIN_LIMITE_USUARIO_POR_MINUTO: '1000', ...extra } });
  h.salida = ''; h.stdout.on('data', (d) => { h.salida += d; }); h.stderr.on('data', (d) => { h.salida += d; }); h.fin = new Promise((ok) => { h.on('exit', (c) => ok(c)); });
  return h;
}
const lista = async (p) => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${p}/api/health`)).ok) return true; } catch (_e) { /* */ } await pausa(200); } return false; };
async function req(p, m, ruta, body, token, cab = {}) {
  const r = await fetch(`http://localhost:${p}/api${ruta}`, { method: m, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...cab }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null), cab: r.headers };
}
const entrar = async (p, u) => (await req(p, 'POST', '/auth/login', { username: PRE + u, password: CLAVE, clinicaSlug: SLUG })).j.accessToken;

(async () => {
  let a; let b;
  try {
    // ---- SSL de la base
    const { opcionesSSL, sinSslmode } = require('../src/config/ssl'); const prod = { NODE_ENV: 'production' };
    P('SSL: base remota valida el certificado', opcionesSSL('postgres://u:c@dpg-1.virginia-postgres.render.com/d', prod).rejectUnauthorized === true);
    P('SSL: red interna de Render va cifrada', opcionesSSL('postgres://u:c@dpg-abc123-a/d', prod).rejectUnauthorized === false);
    P('SSL: con PGSSL_CA siempre valida', opcionesSSL('postgres://u:c@dpg-abc123-a/d', { ...prod, PGSSL_CA: 'x\\ny' }).ca === 'x\ny');
    P('SSL: base local sin SSL', opcionesSSL('postgres://u:c@localhost/d', prod) === false);
    P('SSL: ?sslmode= de la dirección no pisa la regla', !/sslmode/.test(sinSslmode('postgres://u:c@h.com/d?sslmode=no-verify&a=1')));

    // ---- build de Netlify
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dova-n-')); fs.mkdirSync(path.join(dir, 'app/core'), { recursive: true });
    const build = (url) => { const e = { ...process.env, DOVA_FRONTEND_DIR: dir }; delete e.DOVA_API_URL; delete e.DOVA_PERMITIR_LOCAL; if (url) e.DOVA_API_URL = url; return spawnSync('node', [path.join(raiz, '..', 'scripts/preparar-netlify.js')], { env: e, encoding: 'utf8' }); };
    let r = build(null); P('Netlify: sin DOVA_API_URL el build falla con un mensaje claro', r.status === 1 && /falta la variable DOVA_API_URL/.test(r.stderr) && !fs.existsSync(path.join(dir, 'app/core/config.js')), r.stderr);
    P('Netlify: no publica apuntando a localhost, sin https ni sin /api', [build('http://localhost:4000/api'), build('http://x.com/api'), build('https://x.com')].every((x) => x.status === 1));
    r = build('https://x.onrender.com/api/'); P('Netlify: con la variable, la API va por el mismo dominio', r.status === 0 && /DOVA_API_BASE = "\/api"/.test(fs.readFileSync(path.join(dir, 'app/core/config.js'), 'utf8')) && /\/api\/\*\s+https:\/\/x\.onrender\.com\/api\/:splat\s+200!/.test(fs.readFileSync(path.join(dir, '_redirects'), 'utf8')), r.stderr);
    fs.rmSync(dir, { recursive: true });

    // ---- dos servidores sobre la misma base
    await db.query('DELETE FROM login_intentos'); await db.query('DELETE FROM limites_pedidos');
    a = servidor(4531); b = servidor(4532); P('Arrancan los dos servidores', await lista(4531) && await lista(4532), a.salida + b.salida); await pausa(700);
    const tk = await entrar(4531, 'recepcion'); const adm = await entrar(4531, 'admin');
    P('El token de un servidor vale en el otro', (await req(4532, 'GET', '/pacientes?pagina=1', undefined, tk)).s === 200);
    await req(4532, 'GET', '/agenda?desde=2026-01-01&hasta=2026-01-02', undefined, tk);
    await req(4531, 'POST', '/auth/logout', {}, tk, { 'x-dova-csrf': '1' }); await pausa(400);
    P('Cerrar sesión en uno corta el token en el otro (sin esperar los 10-15 s)', (await req(4532, 'GET', '/pacientes?pagina=1', undefined, tk)).s === 401);

    const ced = String(70000000 + Math.floor(Math.random() * 9999999)); const cuerpo = { nombre: 'Doble', apellido: `Instancia ${ced}`, cedula: ced, telefono: '0900111222' }; const op = { 'x-dova-operacion': `prueba-${ced}-doble-servidor` };
    const dos = await Promise.all([req(4531, 'POST', '/pacientes', cuerpo, adm, op), req(4532, 'POST', '/pacientes', cuerpo, adm, op)]);
    const n = (await db.query('SELECT count(*)::int n FROM pacientes WHERE apellido=$1', [cuerpo.apellido])).rows[0].n;
    P('El mismo guardado llega a los dos servidores a la vez: se guarda uno', n === 1 && dos.every((x) => x.s < 300) && JSON.stringify(dos[0].j) === JSON.stringify(dos[1].j), { n, s: dos.map((x) => x.s), j: dos.map((x) => x.j) });
    a.kill('SIGTERM'); const cod = await a.fin; P('SIGTERM: apagado ordenado con código 0', cod === 0 && /apagado ordenado/.test(a.salida) && /\[servidor\] apagado\n/.test(a.salida), { cod, s: a.salida.slice(-300) });
    a = servidor(4531); await lista(4531);
    r = await req(4531, 'POST', '/pacientes', cuerpo, adm, op); P('Reintento después de reiniciar el servidor: devuelve lo ya guardado', r.s < 300 && r.cab.get('x-dova-repetida') === '1' && (await db.query('SELECT count(*)::int n FROM pacientes WHERE apellido=$1', [cuerpo.apellido])).rows[0].n === 1, r);
    const malo = { ...cuerpo, nombre: '' }; const e1 = await req(4531, 'POST', '/pacientes', malo, adm, { 'x-dova-operacion': `prueba-${ced}-con-error` }); const e2 = await req(4531, 'POST', '/pacientes', { ...cuerpo, cedula: `${ced}9` }, adm, { 'x-dova-operacion': `prueba-${ced}-con-error` });
    P('Un error no queda pegado: se puede corregir y guardar', e1.s === 400 && e2.s < 300, [e1.s, e2.s, e2.j]);

    // ---- un guardado en curso termina aunque el servidor se esté apagando
    const cli = await db.connect(); await cli.query('BEGIN'); await cli.query('LOCK TABLE pacientes IN EXCLUSIVE MODE');
    const lento = req(4531, 'POST', '/pacientes', { ...cuerpo, cedula: `${ced}7`, apellido: `Apagado ${ced}` }, adm).catch((e) => ({ s: 0, j: e.message })); await pausa(500);
    a.kill('SIGTERM'); await pausa(700); await cli.query('COMMIT'); cli.release(); r = await lento;
    P('Al apagarse termina lo que se estaba guardando', r.s === 201 || r.s === 200, r); await a.fin; a = null;

    // ---- tareas automáticas
    const tareas = require('../src/utils/tareas'); await db.query("DELETE FROM tareas_ejecuciones WHERE nombre LIKE 'prueba%'");
    let corridas = 0; const lenta = async () => { corridas += 1; await pausa(500); return { enviados: 2 }; };
    const otro = `const t=require('./src/utils/tareas');t.ejecutar('prueba',async()=>{console.log('CORRIO');}).then((r)=>{console.log(JSON.stringify(r));process.exit(0)})`;
    const [t1, t2] = await Promise.all([tareas.ejecutar('prueba', lenta), pausa(150).then(() => new Promise((ok) => { const h = spawn('node', ['-e', otro], { cwd: raiz, env: process.env }); let s = ''; h.stdout.on('data', (d) => { s += d; }); h.on('exit', () => ok(s)); }))]);
    P('Una tarea corre en un solo servidor a la vez', corridas === 1 && t1.enviados === 2 && !/CORRIO/.test(t2) && /otro_servidor/.test(t2), { corridas, t1, t2 });
    const falla = async () => { throw new Error('se cortó con el paciente 4555666'); }; await tareas.ejecutar('prueba', falla); await tareas.ejecutar('prueba', falla);
    const f = (await db.query("SELECT ok, fallos_seguidos, error FROM tareas_ejecuciones WHERE nombre='prueba'")).rows[0];
    P('Un fallo queda anotado, sin datos del paciente', f.ok === false && f.fallos_seguidos === 2 && !/4555666/.test(f.error), f);
    P('Después del fallo la tarea se vuelve a ejecutar', (await tareas.ejecutar('prueba', lenta)).enviados === 2 && (await db.query("SELECT ok FROM tareas_ejecuciones WHERE nombre='prueba'")).rows[0].ok === true);

    // ---- resultado de las copias
    r = await req(4532, 'POST', '/recordatorios/cron/copia', { ok: true }, null, { 'x-dova-cron': 'incorrecta' }); P('Copias: sin la clave no se puede informar', r.s === 404);
    r = await req(4532, 'POST', '/recordatorios/cron/copia', { ok: true, restauracion: true, bytes: 5000, tablas: 130, pacientes: 10, turnos: 20, detalle: 'prueba-automatica' }, null, { 'x-dova-cron': CRON });
    const c = await require('../src/utils/copias').estado(); P('Copias: queda anotada y al día', r.s === 200 && c.alDia && c.ultimas[0].tablas === 130, { r: r.j, c });
    await db.query("DELETE FROM copias_seguridad WHERE detalle='prueba-automatica'"); await db.query("DELETE FROM tareas_ejecuciones WHERE nombre='prueba'");
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    if (a) a.kill('SIGKILL'); if (b) b.kill('SIGKILL'); await db.end();
    console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
