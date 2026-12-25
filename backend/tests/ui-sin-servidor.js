/* global document, window, DovaApp, DOVA */
// El servidor o la base dejan de responder un momento (reinicio, actualización): la persona sigue adentro, lo que estaba
// cargando no se pierde y, cuando vuelve, se guarda. Si la sesión venció de verdad, sí se pide entrar de nuevo.
// Requiere DATABASE_URL, DOVA_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH y la clínica de ejemplo (SLUG, PREFIJO, CLAVE).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const U = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    await db.query('DELETE FROM login_intentos');
    const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); let recargas = 0; p.on('load', () => { recargas += 1; });
    await p.goto(`${U}/mecanico/index.html?clinica=${process.env.SLUG || 'san-roque'}`); await p.fill('#login-username', `${process.env.PREFIJO || 'm_'}admin`); await p.fill('#login-password', process.env.CLAVE || 'admin'); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2500);
    await p.goto(`${U}/mecanico/index.html?ventana=1#configuracion`); await p.waitForTimeout(1200); await p.evaluate(() => DovaApp.navegar('pacientes')); await p.waitForTimeout(1200);
    recargas = 0;
    await p.click('#btn-nuevo-paciente'); const nom = p.locator('#np-nombre'); await nom.fill('Resiste');
    // El token venció justo cuando el servidor se está reiniciando.
    await p.route('**/api/**', (r) => (/\/auth\/refresh/.test(r.request().url()) ? r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad Gateway</h1>' }) : r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"Token inválido o expirado"}}' })));
    const e = await p.evaluate(() => DOVA.get('/pacientes?pagina=1').then(() => null, (x) => x.message)); await p.waitForTimeout(800);
    P('Avisa que no se pudo conectar', /No se pudo conectar con DOVA|No hay internet/.test(e || ''), e);
    P('No saca a la persona ni recarga la página', recargas === 0 && await p.evaluate(() => !!DOVA.usuarioActual()));
    P('Lo que estaba cargando sigue ahí', await nom.inputValue() === 'Resiste');
    await p.unroute('**/api/**'); const ok = await p.evaluate(() => DOVA.get('/pacientes?pagina=1').then((r) => !!r, (x) => x.message));
    P('Cuando vuelve el servidor, sigue trabajando sin volver a entrar', ok === true, ok);
    // Base caída: el servidor contesta 503 con un mensaje claro.
    await p.route('**/api/pacientes**', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { message: 'DOVA no puede acceder a los datos en este momento.' } }) }));
    const m = await p.evaluate(() => DOVA.get('/pacientes?pagina=1').then(() => null, (x) => x.message)); await p.unroute('**/api/pacientes**');
    P('Con la base caída muestra el mensaje del servidor', /no puede acceder a los datos/.test(m || ''), m);
    // Sesión cerrada de verdad: se pide entrar.
    await p.route('**/api/**', (r) => r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":{"message":"Tu sesión se cerró"}}' }));
    await p.evaluate(() => { DOVA.get('/pacientes?pagina=1').catch(() => {}); }); await p.waitForTimeout(2000);
    P('Si la sesión se cerró de verdad, pide entrar de nuevo', recargas > 0 && await p.evaluate(() => !DOVA.usuarioActual() || !!document.querySelector('#form-login') || window.top !== window), recargas);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await b.close(); await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
