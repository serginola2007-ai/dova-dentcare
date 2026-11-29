// Monitoreo: salud simple y completa, estado del sistema (solo proveedor),
// registro de errores sin datos personales y aviso a los proveedores.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const login = async (u, c) => { await db.query('DELETE FROM login_intentos'); return (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: c }) })).json()).accessToken; };
const get = async (url, tok) => { const r = await fetch(B + url, { headers: tok ? { authorization: `Bearer ${tok}` } : {} }); return { s: r.status, j: await r.json().catch(() => null), h: r.headers }; };

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  try {
    const h = await get('/health');
    P('salud simple responde', h.s === 200 && h.j.ok === true && h.j.version, h.j);
    const hc = await get('/health/completo');
    P('salud completa prueba la base', hc.s === 200 && hc.j.ok === true && hc.j.base === 'ok' && /no-store/.test(hc.h.get('cache-control')), hc.j);
    P('la salud no muestra datos internos', !JSON.stringify(hc.j).match(/memoria|errores|usuario|clinica/i), hc.j);

    const A = await login('admin', 'admin');
    const R = await login('recep1', 'clave123');
    P('recepción no ve el estado del sistema', (await get('/plataforma/sistema', R)).s === 403);
    P('sin sesión no ve el estado del sistema', (await get('/plataforma/sistema')).s === 401);
    const e = await get('/plataforma/sistema', A);
    P('el proveedor ve el estado del sistema', e.s === 200 && e.j.base.ok === true && typeof e.j.memoriaMB === 'number' && Array.isArray(e.j.ultimosErrores) && 'whatsapp' in e.j, e.j);

    // Registro de errores (en este proceso, con la misma base)
    const m = require('../src/utils/monitoreo');
    P('la ruta se guarda sin ids', m._internos.rutaLimpia('/api/pacientes/123/ficha?q=ana') === '/api/pacientes/:id/ficha');
    P('la ruta se guarda sin tokens', m._internos.rutaLimpia('/api/web/publico/pago/0b4f3c2a9e8d7c6b5a4f3e2d1c0b9a88') === '/api/web/publico/pago/:token');
    const msg = m._internos.mensajeLimpio('duplicate key value violates unique constraint: Key (ci)=(4512330) already exists "ana@x.com"');
    P('el mensaje se guarda sin números ni textos', !/4512330|ana@x\.com/.test(msg), msg);
    await db.query("DELETE FROM notificaciones WHERE tipo='sistema'");
    m.registrarError({ ref: 'abcd1234', metodo: 'GET', ruta: '/api/pacientes/77', error: Object.assign(new Error('boom 9876543'), { code: 'XX000' }) });
    m.registrarError({ ref: 'abcd1235', metodo: 'POST', ruta: '/api/pagos', error: new Error('otro') });
    await new Promise((r) => setTimeout(r, 1500));
    const est = await m.estado();
    P('cuenta los errores y guarda los últimos primero', est.erroresDesdeInicio === 2 && est.ultimosErrores[0].ref === 'abcd1235' && est.ultimosErrores[1].ruta === '/api/pacientes/:id', est.ultimosErrores);
    const prov = (await db.query('SELECT count(*)::int n FROM usuarios WHERE proveedor AND activo AND eliminado_en IS NULL')).rows[0].n;
    const avisos = (await db.query("SELECT titulo, mensaje FROM notificaciones WHERE tipo='sistema'")).rows;
    P('avisa a cada proveedor una sola vez (no por cada error)', prov > 0 && avisos.length === prov && /error/.test(avisos[0].titulo), { prov, avisos });
    P('el aviso no lleva datos personales', !/9876543/.test(JSON.stringify(avisos)), avisos);
  } catch (e) { P('sin errores', false, e.stack); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
