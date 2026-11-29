// Instalación nueva: migraciones + seed en una base vacía dejan al admin de la
// primera clínica como proveedor (antes quedaba sin acceso a Plataforma), sin
// clave por defecto, y correr el seed otra vez no cambia nada.
// Requiere un PostgreSQL local; usa ADMIN_DB_URL (por defecto postgres@/tmp) para crear la base de prueba.
const { execFileSync } = require('child_process');
const path = require('path');
const { Client } = require('pg');
const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const ADMIN = process.env.ADMIN_DB_URL || 'postgres://postgres@localhost:5432/postgres?host=/tmp';
const NOMBRE = `dova_seed_${Date.now() % 1000000}`;
const URL_PRUEBA = ADMIN.replace(/\/postgres(\?|$)/, `/${NOMBRE}$1`);

(async () => {
  const adm = new Client({ connectionString: ADMIN }); await adm.connect();
  await adm.query(`CREATE DATABASE ${NOMBRE}`);
  try {
    const env = { ...process.env, DATABASE_URL: URL_PRUEBA, MIGRATION_DATABASE_URL: '', NODE_ENV: 'production', ADMIN_PASSWORD: '' };
    const raiz = path.join(__dirname, '..');
    execFileSync('node', ['scripts/migrar.js', 'up'], { cwd: raiz, env, stdio: 'pipe' });
    const salida1 = execFileSync('node', ['src/db/seed.js'], { cwd: raiz, env, stdio: 'pipe' }).toString();
    P('el seed avisa que marcó al proveedor', /quedó como proveedor/.test(salida1), salida1);
    P('el seed muestra una clave inicial aleatoria (nunca admin/admin)', /Contraseña inicial del usuario "admin": Dova-/.test(salida1), salida1);
    const db = new Client({ connectionString: URL_PRUEBA }); await db.connect();
    const u = (await db.query('SELECT username, proveedor, debe_cambiar_clave FROM usuarios WHERE es_admin_protegido')).rows;
    P('el admin de la primera clínica es proveedor y debe cambiar la clave', u.length === 1 && u[0].proveedor === true && u[0].debe_cambiar_clave === true, u);
    const salida2 = execFileSync('node', ['src/db/seed.js'], { cwd: raiz, env, stdio: 'pipe' }).toString();
    P('correr el seed otra vez no vuelve a marcar ni cambia la clave', !/proveedor|Contraseña/.test(salida2), salida2);
    const n = (await db.query('SELECT count(*)::int n FROM usuarios WHERE proveedor')).rows[0].n;
    P('hay un solo proveedor', n === 1, n);
    await db.end();
  } catch (e) { P('sin errores', false, e.stack); }
  await adm.query(`DROP DATABASE IF EXISTS ${NOMBRE}`);
  await adm.end();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  process.exit(ok === res.length ? 0 : 1);
})();
