/* Prepara frontend/ para publicarlo en Netlify con el backend en otro servidor (lo corre netlify.toml).
   El navegador habla SIEMPRE con el dominio de Netlify, que reenvía /api y /c al backend. Así la cookie
   de sesión (HttpOnly, SameSite=Strict) es del mismo sitio y no hace falta abrir CORS con credenciales.
     DOVA_API_URL  obligatoria: https://tu-backend.onrender.com/api
   Si falta o apunta a localhost, el build FALLA: antes se publicaba una página que no podía conectarse. */
const fs = require('fs'); const path = require('path');

function salir(m) { console.error(`\n[DOVA] No se publica: ${m}\n       Netlify → Site configuration → Environment variables → DOVA_API_URL = https://tu-backend.onrender.com/api\n`); process.exit(1); }

const cruda = String(process.env.DOVA_API_URL || '').trim().replace(/\/+$/, '');
if (!cruda) salir('falta la variable DOVA_API_URL (la dirección del backend).');
let u; try { u = new URL(cruda); } catch (_e) { salir(`DOVA_API_URL no es una dirección válida: "${cruda}".`); }
const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.)/.test(u.hostname);
if (process.env.DOVA_PERMITIR_LOCAL !== 'true') {
  if (local) salir('DOVA_API_URL apunta a una computadora local.');
  if (u.protocol !== 'https:') salir('DOVA_API_URL tiene que empezar con https://.');
}
if (u.username || u.search || u.hash || !/^\/api$/.test(u.pathname)) salir('DOVA_API_URL tiene que terminar en /api, sin usuario ni parámetros.');

const dir = process.env.DOVA_FRONTEND_DIR || path.join(__dirname, '..', 'frontend');
fs.writeFileSync(path.join(dir, 'app', 'core', 'config.js'), '/* Generado por scripts/preparar-netlify.js: la API va por este mismo dominio (proxy de Netlify). */\nwindow.DOVA_API_BASE = "/api";\n');
fs.writeFileSync(path.join(dir, '_redirects'), `# Generado por scripts/preparar-netlify.js
/api/*  ${u.origin}/api/:splat  200!
/c/*  ${u.origin}/c/:splat  200!
/  /mecanico/  302
/moderno/*  /mecanico/  301
/minimalista/*  /mecanico/  301
/tecnico/*  /mecanico/  301
/mecanico/*  /mecanico/index.html  200
`);
console.log(`[DOVA] Listo: /api y /c se reenvían a ${u.origin}`);
