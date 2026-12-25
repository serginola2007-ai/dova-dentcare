/* Emula lo que hace Netlify con este repositorio, para probar el despliegue separado
   (pantallas en Netlify, API en otro servidor) sin publicar nada:
     - corre scripts/preparar-netlify.js igual que el build, sobre una COPIA de frontend/;
     - aplica las reglas de _redirects (301/302, reescrituras 200 y proxy) y las cabeceras de netlify.toml;
     - viejo:true reproduce la configuración anterior (API en otro dominio, X-Frame-Options DENY).
   Uso: const { url, cerrar } = await emular({ puerto, backend }); */
const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path');
const { spawnSync } = require('child_process');
const RAIZ = path.join(__dirname, '..', '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.pdf': 'application/pdf' };

function cabecerasDe(toml) {
  const reglas = [];
  for (const bloque of toml.split('[[headers]]').slice(1)) {
    const ruta = (bloque.match(/for\s*=\s*"([^"]+)"/) || [])[1]; const valores = {};
    const cuerpo = (bloque.split('[headers.values]')[1] || '').split('[[')[0];
    for (const m of cuerpo.matchAll(/^\s*([\w-]+)\s*=\s*"([^"]*)"/gm)) valores[m[1]] = m[2];
    reglas.push({ ruta, valores });
  }
  return reglas;
}
const calza = (regla, ruta) => (regla.endsWith('*') ? ruta.startsWith(regla.slice(0, -1)) : regla === ruta);

async function emular({ puerto = 4800, backend = 'http://127.0.0.1:4500', viejo = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dova-netlify-'));
  fs.cpSync(path.join(RAIZ, 'frontend'), dir, { recursive: true });
  let headers; let redirecciones = [];
  if (viejo) {
    fs.writeFileSync(path.join(dir, 'app/core/config.js'), `window.DOVA_API_BASE = "${backend}/api";\n`);
    headers = [{ ruta: '/*', valores: { 'X-Frame-Options': 'DENY' } }];
  } else {
    const r = spawnSync('node', [path.join(RAIZ, 'scripts/preparar-netlify.js')], { env: { ...process.env, DOVA_API_URL: `${backend}/api`, DOVA_FRONTEND_DIR: dir, DOVA_PERMITIR_LOCAL: 'true', CONTEXT: 'production' }, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`El build falló: ${r.stderr}`);
    headers = cabecerasDe(fs.readFileSync(path.join(RAIZ, 'netlify.toml'), 'utf8'));
    redirecciones = fs.readFileSync(path.join(dir, '_redirects'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const [de, a, est] = l.split(/\s+/); return { de, a, est: parseInt(est, 10), forzar: /!$/.test(est) }; });
  }
  const servidor = http.createServer((req, res) => {
    const ruta = decodeURIComponent(req.url.split('?')[0]); const consulta = req.url.includes('?') ? `?${req.url.split('?')[1]}` : '';
    for (const h of headers) if (calza(h.ruta, ruta)) for (const [k, v] of Object.entries(h.valores)) res.setHeader(k, v);
    const archivo = (r) => { let f = path.join(dir, r); if (!f.startsWith(dir)) return null; if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); return fs.existsSync(f) ? f : null; };
    const servir = (f, estado = 200) => { res.writeHead(estado, { 'content-type': TIPOS[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); };
    const regla = redirecciones.find((r) => calza(r.de, ruta) && (r.forzar || r.de === '/' || !archivo(ruta)));
    if (regla) {
      const destino = regla.a.replace(':splat', regla.de.endsWith('*') ? ruta.slice(regla.de.length - 1) : '');
      if (/^https?:/.test(destino)) {
        const u = new URL(destino + consulta);
        const p = http.request(u, { method: req.method, headers: { ...req.headers, host: u.host, 'x-forwarded-for': req.socket.remoteAddress, 'x-forwarded-host': req.headers.host } }, (r) => { for (const [k, v] of Object.entries(r.headers)) res.setHeader(k, v); res.writeHead(r.statusCode); r.pipe(res); });
        p.on('error', () => { res.writeHead(502); res.end(); }); res.on('close', () => p.destroy()); req.pipe(p); return;
      }
      if (regla.est >= 300 && regla.est < 400) { res.writeHead(regla.est, { location: destino + consulta }); res.end(); return; }
      const f = archivo(destino); if (f) { servir(f, regla.est); return; }
    }
    const f = archivo(ruta); if (f) { servir(f); return; }
    if (viejo && ruta === '/') { res.writeHead(302, { location: '/mecanico/' }); res.end(); return; }
    res.writeHead(404); res.end('No encontrado');
  });
  await new Promise((ok) => servidor.listen(puerto, ok));
  return { url: `http://localhost:${puerto}`, dir, cerrar: () => { servidor.closeAllConnections(); servidor.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
module.exports = { emular };
