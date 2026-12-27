/* Archivos del front con versión en la dirección (/app/core/api.js?v=3f9a…). La versión sale del contenido: si el archivo no cambió, el
   navegador lo usa sin preguntar; si cambió, el HTML (que se revalida siempre) apunta a la dirección nueva. No hay que tocar nada a mano.
   Lo versionado sale ya comprimido y queda en memoria: en un servidor chico, comprimir 80 archivos en cada visita se nota. */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { promisify } = require('util');
const br = promisify(zlib.brotliCompress); const gz = promisify(zlib.gzip);

const TIPOS = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const CONFIG = 'window.DOVA_API_BASE = "/api";\n'; // mismo origen: la API está en /api del propio servidor
const memoria = new Map(); // archivo → { mtime, size, v, cuerpo, br, gz }
const huella = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 10);

function ficha(archivo) {
  let s; try { s = fs.statSync(archivo); } catch (_e) { return null; }
  if (!s.isFile()) return null;
  const f = memoria.get(archivo);
  if (f && f.mtime === s.mtimeMs && f.size === s.size) return f;
  const cuerpo = fs.readFileSync(archivo); const n = { mtime: s.mtimeMs, size: s.size, v: huella(cuerpo), cuerpo };
  memoria.set(archivo, n); return n;
}

// Pone la versión en los scripts y estilos propios de una página. `carpeta`: desde dónde se resuelven las direcciones relativas.
function versionar(html, raiz, carpeta) {
  return html.replace(/\b(src|href)="(?!https?:|\/\/|data:)([^"?#]+\.(?:js|css))"/g, (todo, attr, dir) => {
    if (dir === '/app/core/config.js') return `${attr}="${dir}?v=${huella(CONFIG)}"`;
    const f = ficha(dir.startsWith('/') ? path.join(raiz, dir) : path.join(carpeta, dir));
    return f ? `${attr}="${dir}?v=${f.v}"` : todo;
  });
}

async function enviar(req, res, f, ext) {
  const acepta = String(req.headers['accept-encoding'] || '');
  const modo = /\bbr\b/.test(acepta) ? 'br' : /\bgzip\b/.test(acepta) ? 'gz' : null;
  if (modo && !f[modo]) f[modo] = await (modo === 'br' ? br(f.cuerpo, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: f.cuerpo.length } }) : gz(f.cuerpo, { level: 9 }));
  const cuerpo = modo ? f[modo] : f.cuerpo;
  res.set({ 'Content-Type': TIPOS[ext], 'Cache-Control': 'public, max-age=31536000, immutable', Vary: 'Accept-Encoding', 'Content-Length': cuerpo.length });
  if (modo) res.set('Content-Encoding', modo === 'br' ? 'br' : 'gzip');
  return res.end(req.method === 'HEAD' ? undefined : cuerpo);
}

// Atiende solo lo que trae la versión vigente; con una vieja o sin versión sigue el camino de siempre (caché corta).
function conVersion(raiz) {
  const base = path.resolve(raiz) + path.sep;
  return (req, res, next) => {
    const v = req.query.v; const ext = path.extname(req.path);
    if (typeof v !== 'string' || !TIPOS[ext] || !['GET', 'HEAD'].includes(req.method)) return next();
    let dir; try { dir = decodeURIComponent(req.path); } catch (_e) { return next(); }
    const archivo = path.resolve(path.join(raiz, dir));
    if (!archivo.startsWith(base) || /[/\\]\./.test(dir) || dir.includes('\0')) return next();
    const f = ficha(archivo);
    return f && f.v === v ? enviar(req, res, f, ext).catch(next) : next();
  };
}

// Una página .html con sus archivos versionados.
function pagina(raiz) {
  const base = path.resolve(raiz) + path.sep;
  return (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method) || !/(\/|\.html)$/.test(req.path)) return next();
    let dir; try { dir = decodeURIComponent(req.path); } catch (_e) { return next(); }
    const archivo = path.resolve(path.join(raiz, dir.endsWith('/') ? `${dir}index.html` : dir));
    if (!archivo.startsWith(base) || /[/\\]\./.test(dir) || dir.includes('\0')) return next();
    const f = ficha(archivo); if (!f) return next();
    return res.type('html').set('Cache-Control', 'no-cache').send(versionar(f.cuerpo.toString('utf8'), raiz, path.dirname(archivo)));
  };
}

module.exports = { versionar, conVersion, pagina, CONFIG, VERSION_CONFIG: huella(CONFIG) };
