/* global document, DOVA, DovaApp, sessionStorage, localStorage */
/* Pantallas en Netlify y backend en otro dominio (tests/emulador-netlify.js): ingreso, cookie, renovación, vencimiento
   del token, bloqueo, salida, ventanas y página de la clínica. El servidor de prueba necesita CORS_ORIGIN=http://localhost:4800. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { emular } = require('./emulador-netlify'); const jwt = require('jsonwebtoken');
const SLUG = process.env.SLUG || 'san-roque'; const U = `${process.env.PREFIJO || 'm_'}recepcion`; const K = process.env.CLAVE || 'admin'; const BACK = process.env.DOVA_BACKEND || 'http://127.0.0.1:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
(async () => {
  const e = await emular({ backend: BACK }); const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  try {
    const c = await b.newContext({ viewport: { width: 1366, height: 768 } }); const p = await c.newPage(); const errores = []; const afuera = [];
    p.on('console', (m) => { if (m.type() === 'error' && !/401|423/.test(m.text())) errores.push(m.text().slice(0, 200)); }); p.on('request', (r) => { if (r.url().startsWith(BACK)) afuera.push(r.url()); });
    const entrar = async () => { await p.goto(`${e.url}/mecanico/?clinica=${SLUG}`); await p.fill('#login-username', U); await p.fill('#login-password', K); await p.click('#form-login button[type=submit]'); await p.waitForFunction(() => !!DOVA.usuarioActual(), null, { timeout: 8000 }); await p.waitForTimeout(1500); };
    await entrar(); P('Ingreso', true);
    const ck = (await c.cookies(`${e.url}/api/auth/refresh`)).find((x) => x.name === 'dova_rt');
    P('La cookie de sesión llega: HttpOnly, Strict y del dominio de las pantallas', ck && ck.httpOnly && ck.sameSite === 'Strict' && ck.domain === 'localhost' && ck.path === '/api/auth', ck);
    P('El token no queda guardado en el navegador', await p.evaluate(() => !/eyJ|refreshToken/.test(JSON.stringify({ ...localStorage, ...sessionStorage }))));
    const antes = await p.evaluate(() => DOVA.tokenActual()); await p.evaluate(() => DOVA.refrescar()); P('Renueva el token', await p.evaluate((t) => DOVA.tokenActual() && DOVA.tokenActual() !== t, antes));
    await p.reload(); await p.waitForTimeout(2500); P('Recargar la página no saca de la sesión', await p.evaluate(() => !!DOVA.usuarioActual() && DOVA.get('/pacientes?pagina=1').then(() => true, (x) => x.message)));
    // El token de acceso vence en medio del trabajo: el servidor real lo rechaza y la pantalla renueva sola.
    const pl = jwt.decode(await p.evaluate(() => DOVA.tokenActual())); const vencido = jwt.sign({ ...pl, iat: pl.iat - 7200, exp: pl.iat - 3600 }, process.env.JWT_SECRET); let rechazos = 0; let usado = 0;
    p.on('response', (r) => { if (r.status() === 401) rechazos += 1; });
    await p.route('**/api/pacientes**', (r) => { if (usado) return r.continue(); usado = 1; return r.continue({ headers: { ...r.request().headers(), authorization: `Bearer ${vencido}` } }); });
    const v = await p.evaluate(() => DOVA.get('/pacientes?pagina=1').then((x) => !!x, (x) => x.message)); await p.unroute('**/api/pacientes**');
    P('Token vencido: renueva y sigue sin que la persona lo note', v === true && rechazos === 1, { v, rechazos });
    // Ventanas
    const abrir = (r) => p.evaluate((x) => DovaApp.navegar(x), r); await abrir('pacientes'); await p.waitForTimeout(2500);
    const marco = p.frames().find((f) => /ventana=1/.test(f.url())); P('Las ventanas abren (iframe del mismo sitio)', marco && await marco.evaluate(() => !!document.querySelector('.dova-main') && document.body.innerText.length > 100), p.frames().map((f) => f.url()));
    // Bloqueo y desbloqueo
    await p.evaluate(() => DOVA.bloquear()); const blo = await p.evaluate(() => DOVA.refrescar().then(() => 'pasó', (x) => x.status)); await p.evaluate((k) => DOVA.desbloquear(k), K);
    P('Bloquea y desbloquea con la contraseña', blo === 423 && await p.evaluate(() => DOVA.get('/pacientes?pagina=1').then(() => true, () => false)), blo);
    // Tiempo real a través del proxy
    P('Tiempo real por el proxy', await p.evaluate(async () => { const r = await fetch('/api/eventos', { headers: { authorization: `Bearer ${DOVA.tokenActual()}` } }); const l = r.body.getReader(); const t = new TextDecoder().decode((await l.read()).value); l.cancel(); return /retry|listo/.test(t); }));
    // Página de la clínica
    const w = await c.newPage(); await w.goto(`${e.url}/c/${SLUG}/`); await w.waitForTimeout(1500); P('La página de la clínica (/c/…) también abre', /San Roque/i.test(await w.title()), await w.title()); await w.close();
    await p.evaluate(() => DOVA.logout()); P('Salir borra la cookie y corta la sesión', !(await c.cookies(`${e.url}/api/auth/refresh`)).some((x) => x.name === 'dova_rt' && x.value));
    // Sitio ajeno: no puede embeber DOVA ni usar la sesión
    await entrar(); const cab = (await p.request.get(`${e.url}/mecanico/`)).headers(); P('Un sitio externo no puede embeber DOVA', cab['x-frame-options'] === 'SAMEORIGIN' && /frame-ancestors 'self'/.test(cab['content-security-policy']), cab);
    const aj = await p.request.post(`${BACK}/api/auth/refresh`, { headers: { origin: 'https://malo.example', 'x-dova-csrf': '1', cookie: `dova_rt=${(await c.cookies(`${e.url}/api/auth/refresh`)).find((x) => x.name === 'dova_rt').value}` }, data: {} }); P('Otro origen no puede renovar la sesión', aj.status() === 403, aj.status());
    P('El navegador nunca habla con el otro dominio', !afuera.length, afuera.slice(0, 3)); P('Sin errores de consola', !errores.length, errores);
  } catch (x) { P('error inesperado', false, x.stack); } finally { await b.close(); e.cerrar(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
})();
