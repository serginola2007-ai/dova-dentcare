/* Corre las migraciones con el usuario de MIGRACIONES (dueño del esquema) si
   está configurado (MIGRATION_DATABASE_URL); si no, con DATABASE_URL.
   La aplicación en marcha usa DATABASE_URL, que puede ser un usuario sin
   permisos para cambiar tablas (ver scripts/crear-usuario-app.sql). */
require('dotenv').config();
const { spawnSync } = require('child_process');
const path = require('path');
let url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL;
if (!url) { console.error('Falta DATABASE_URL (o MIGRATION_DATABASE_URL).'); process.exit(1); }
// Misma regla de cifrado que la app (config/ssl.js), salvo que la dirección ya traiga la suya.
const ssl = require('../src/config/ssl').opcionesSSL(url);
if (ssl && ssl.rejectUnauthorized && !/[?&]sslmode=/.test(url)) {
  const u = new URL(url); u.searchParams.set('sslmode', 'verify-full');
  if (ssl.ca) { const f = path.join(require('fs').mkdtempSync(path.join(require('os').tmpdir(), 'dova-ca-')), 'ca.pem'); require('fs').writeFileSync(f, ssl.ca, { mode: 0o600 }); u.searchParams.set('sslrootcert', f); }
  url = u.toString();
}
const accion = process.argv[2] || 'up';
const bin = path.join(__dirname, '..', 'node_modules', '.bin', 'node-pg-migrate');
const r = spawnSync(bin, [accion, '-m', 'src/db/migrations', ...process.argv.slice(3)], { cwd: path.join(__dirname, '..'), stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } });
process.exit(r.status === null ? 1 : r.status);
