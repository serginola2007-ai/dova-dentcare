/* Inventario de rutas → rutas.json. Se lo pregunta a la aplicación armada (no lee archivos), así no se escapa ninguna,
   esté definida donde esté.   node tests/seguridad/enumerar-rutas.js */
const fs = require('fs'); const path = require('path');
const raiz = path.join(__dirname, '../../src');
const { prototype: proto } = require('router');
const montaje = new WeakMap(); // capa → dirección con la que se montó
const usar = proto.use;
proto.use = function use(...args) {
  const antes = this.stack.length; const dir = typeof args[0] === 'string' ? [args[0]] : Array.isArray(args[0]) && args[0].every((x) => typeof x === 'string') ? args[0] : ['/'];
  const r = usar.apply(this, args); this.stack.slice(antes).forEach((c) => montaje.set(c, dir)); return r;
};
// En qué archivo se definió cada ruta.
const Route = require('router').Route; const origen = new WeakMap(); const ruta0 = proto.route;
proto.route = function route(p) {
  const r = ruta0.call(this, p); const l = new Error().stack.split('\n').find((x) => x.includes(raiz) && !x.includes('node_modules'));
  if (l) origen.set(r, l.slice(l.indexOf(raiz) + raiz.length).replace(/:\d+:\d+\)?$/, '')); return r;
};
void Route;
const m = require('../../src/app'); const app = typeof m === 'function' && m.router ? m : m.app || (m.crearApp && m.crearApp());
const out = []; const vistos = new Set(); const unir = (a, b) => `${a}/${b}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
(function recorrer(router, base) {
  for (const c of router.stack) {
    if (c.route) {
      for (const p of [].concat(c.route.path)) for (const met of Object.keys(c.route.methods)) {
        const ruta = unir(base, String(p)); const k = `${met} ${ruta}`;
        if (met !== '_all' && ruta.startsWith('/api/') && !vistos.has(k)) { vistos.add(k); out.push({ m: met.toUpperCase(), ruta, archivo: origen.get(c.route) || '?' }); }
      }
    } else if (c.handle && c.handle.stack) for (const d of montaje.get(c) || ['/']) recorrer(c.handle, unir(base, d));
  }
})(app.router, '/');
fs.writeFileSync(path.join(__dirname, 'rutas.json'), JSON.stringify(out, null, 1));
console.log(`${out.length} rutas`); process.exit(0);
