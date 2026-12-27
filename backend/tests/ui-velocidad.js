/* global location */
// Archivos con versión y carga con internet flojo (150 ms de ida y vuelta, 1,6 Mbit).
//   DOVA_URL=… DATABASE_URL=… PLAYWRIGHT_MODULE=… node tests/ui-velocidad.js
const fs = require('fs'); const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const U = process.env.DOVA_URL || 'http://localhost:4000'; const FRONT = path.join(__dirname, '../../frontend');
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const FLOJO = { offline: false, latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 };
const lento = async (ctx, p) => { const c = await ctx.newCDPSession(p); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', FLOJO); return c; };

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const slug = (await db.query('SELECT slug FROM clinicas WHERE activa AND slug IS NOT NULL ORDER BY id DESC LIMIT 1')).rows[0].slug;
  const temporal = path.join(FRONT, 'app/core/zz-prueba.js');
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const pag of ['/mecanico/', '/mecanico/index.html', '/web/index.html', `/c/${slug}/`, '/dova/']) {
      const html = await (await fetch(U + pag)).text(); const dirs = [...html.matchAll(/(?:src|href)="(?!https?:)([^"]+\.(?:js|css)[^"]*)"/g)].map((m) => m[1]);
      const sin = dirs.filter((d) => !/\?v=[0-9a-f]{10}$/.test(d)); const mal = [];
      for (const d of dirs) { const r = await fetch(new URL(d, U + pag)); if (r.status !== 200 || !/immutable/.test(r.headers.get('cache-control') || '')) mal.push(`${d} ${r.status}`); }
      P(`${pag}: ${dirs.length} archivos con versión y guardados para siempre`, dirs.length > 0 && !sin.length && !mal.length, [sin, mal]);
    }
    const api = /\/app\/core\/api\.js\?v=\w+/.exec(await (await fetch(`${U}/mecanico/`)).text())[0];
    P('el contenido llega igual', await (await fetch(U + api)).text() === fs.readFileSync(path.join(FRONT, 'app/core/api.js'), 'utf8'));
    P('con una versión vieja no se guarda para siempre', !/immutable/.test((await fetch(`${U}/app/core/api.js?v=0000000000`)).headers.get('cache-control')));
    fs.writeFileSync(temporal, 'window.a=1;'); const v1 = require('../src/arranque/archivos').versionar('<script src="/app/core/zz-prueba.js">', FRONT, FRONT); fs.writeFileSync(temporal, 'window.a=22;');
    P('si el archivo cambia, cambia la dirección', v1 !== require('../src/arranque/archivos').versionar('<script src="/app/core/zz-prueba.js">', FRONT, FRONT) && /\?v=/.test(v1), v1);
    const afuera = []; for (const d of ['/app/%2e%2e/%2e%2e/backend/package.js?v=1', '/%2e%2e/backend/src/app.js?v=1', '/.eslintrc.js?v=1', '/app/%00.js?v=1', '/%E0%A4%A.js?v=1']) { const r = await fetch(U + d); if (r.status === 200 || r.status >= 500) afuera.push([d, r.status]); }
    P('no sirve nada de afuera de la carpeta', !afuera.length, afuera);

    const ctx = await b.newContext({ viewport: { width: 1366, height: 768 } }); let p = await ctx.newPage(); const err = []; p.on('pageerror', (e) => err.push(e.message)); await lento(ctx, p);
    let t = Date.now(); const ir = p.goto(`${U}/mecanico/index.html?modo=clinica`); await p.waitForSelector('#login-username'); const ver = Date.now() - t;
    P(`primera vez, internet flojo: el ingreso se ve en ${ver} ms`, ver < 2500, ver);
    await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
    await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 30000 }); await ir;
    P('si se toca «Ingresar» antes de tiempo, entra solo', true);
    let vio = false; const recarga = p.reload(); for (let i = 0; i < 40; i += 1) { vio = vio || await p.locator('#login-username').isVisible().catch(() => false); await new Promise((r) => { setTimeout(r, 40); }); } await recarga;
    P('al recargar con la sesión abierta no aparece el ingreso', !vio && await p.locator('#shell-root').isVisible());
    await p.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 }).catch(() => null); await p.waitForTimeout(2500);
    p = await ctx.newPage(); await lento(ctx, p); let red = 0; p.on('requestfinished', async (r) => { const x = await r.response(); if (x && !x.fromServiceWorker() && r.url().includes('/app/')) red += 1; });
    t = Date.now(); await p.goto(`${U}/mecanico/`); await p.waitForSelector('#login-username'); const otra = Date.now() - t;
    P(`segunda vez: ${otra} ms y ningún archivo se vuelve a pedir`, otra < 1200 && red === 0, [otra, red]);
    await ctx.setOffline(true); await p.reload().catch(() => null); P('sin internet, DOVA abre igual', await p.locator('#login-username').isVisible({ timeout: 5000 }).catch(() => false)); await ctx.setOffline(false);
    const q = await (await b.newContext()).newPage(); await q.goto(`${U}/mecanico/`); await q.fill('#login-username', 'admin'); await q.fill('#login-password', 'no-es'); await q.click('#form-login button[type=submit]');
    await q.waitForSelector('#login-error', { state: 'visible' }); P('contraseña mala: avisa y deja probar de nuevo', await q.locator('#form-login button[type=submit]').isEnabled() && (await q.textContent('#form-login button[type=submit]')) === 'Ingresar');
    P('sin errores', !err.length, err); P('la página es corta de texto: sin scripts en línea', !/<script(?![^>]*src=)/.test(await (await fetch(`${U}/mecanico/`)).text()) && await p.evaluate(() => location.pathname) === '/mecanico/');
  } catch (e) { P('error inesperado', false, e.stack || e.message); } finally { fs.rmSync(temporal, { force: true }); await b.close(); await db.end(); }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
