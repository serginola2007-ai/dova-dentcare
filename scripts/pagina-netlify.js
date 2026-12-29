/* Arma la página de presentación de DOVA (la de vender, no el sistema) como sitio aparte para Netlify:
     node scripts/pagina-netlify.js [carpeta]      (por defecto: pagina-publica/, que no se guarda en git)
   Sale de frontend/dova: hay UNA sola página para mantener. Es estática, no toca datos y sigue en línea aunque el
   sistema esté dormido o en mantenimiento. «Ingresar» lleva al sistema (DOVA_SISTEMA_URL). Guía: docs/DESPLIEGUE.md. */
const fs = require('fs'); const path = require('path');

const SISTEMA = String(process.env.DOVA_SISTEMA_URL || 'https://dova.onrender.com').replace(/\/+$/, '');
const raiz = path.join(__dirname, '..'); const front = path.join(raiz, 'frontend'); const destino = path.resolve(process.argv[2] || path.join(raiz, 'pagina-publica'));
if (!/^https:\/\/[a-z0-9.-]+$/i.test(SISTEMA)) { console.error('DOVA_SISTEMA_URL tiene que ser una dirección https, sin barra ni ruta.'); process.exit(1); }

const PAGINAS = { 'index.html': 'index.html', 'dova/terminos.html': 'terminos.html', 'dova/privacidad.html': 'privacidad.html' };
const usados = new Set();
fs.rmSync(destino, { recursive: true, force: true });
const escribir = (ruta, dato) => { const f = path.join(destino, ruta); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, dato); };

for (const [salida, origen] of Object.entries(PAGINAS)) {
  const html = fs.readFileSync(path.join(front, 'dova', origen), 'utf8').replace(/href="\/mecanico\/"/g, `href="${SISTEMA}/mecanico/"`).replace(/href="\/dova\/(#[a-z]+)?"/g, 'href="/$1"');
  for (const m of html.matchAll(/(?:href|src)="(\/[^"#?]+\.[a-z0-9]+)"/g)) usados.add(m[1]);
  escribir(salida, html);
}
usados.add('/dova/img/compartir.jpg');
for (const u of [...usados]) if (u.endsWith('.css')) for (const m of fs.readFileSync(path.join(front, u), 'utf8').matchAll(/url\(["']?(\/[^"')]+)/g)) usados.add(m[1]);
for (const u of usados) {
  if (Object.keys(PAGINAS).includes(u.slice(1))) continue;
  const f = path.join(front, u);
  if (!fs.existsSync(f)) { console.error(`La página usa un archivo que no existe: ${u}`); process.exit(1); }
  escribir(u.slice(1), fs.readFileSync(f));
}
escribir('_redirects', `/dova/  /  301\n/mecanico/*  ${SISTEMA}/mecanico/  302\n`);
escribir('_headers', `/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Content-Security-Policy: default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
`);
escribir('robots.txt', 'User-agent: *\nAllow: /\n');
escribir('netlify.toml', '# Sitio ya armado: no hay nada que compilar.\n[build]\n  publish = "."\n  command = ""\n');
console.log(`Página lista en ${destino} (${usados.size + 3} archivos). Ingresar → ${SISTEMA}/mecanico/`);
