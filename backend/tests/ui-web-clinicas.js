/* Pantallas de la página de cada clínica (/c/<código>/): todas las páginas, reserva completa, enlace del turno y enlace desde el panel.
   Uso: DOVA_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH, SLUG (con página web), USUARIO y CLAVE (gerente o admin de esa clínica). */
/* global DovaApp, document, window */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const URL = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque'; const B = `${URL}/c/${SLUG}/`;
let ok = 0; let mal = 0; const t = (n, c, x = '') => { c ? ok++ : mal++; console.log(`${c ? 'OK ' : 'MAL'} ${n}${c ? '' : ` ${x}`}`); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); const err = []; const fuera = [];
  for (const [nombre, w] of [['computadora', 1280], ['celular', 390]]) {
    const p = await (await b.newContext({ viewport: { width: w, height: 800 }, locale: 'es-PY' })).newPage();
    p.on('pageerror', (e) => err.push(e.message)); p.on('response', (r) => { if (r.url().startsWith(URL) && r.status() >= 400) err.push(`${r.status()} ${r.url()}`); });
    p.on('framenavigated', (f) => { if (f === p.mainFrame() && f.url().startsWith(URL) && !f.url().startsWith(B)) fuera.push(f.url()); });
    for (const x of ['', 'tratamientos.html', 'equipo.html', 'primera-visita.html', 'contacto.html', 'reservar.html', 'mi-turno.html', 'ingresar.html', 'privacidad.html']) {
      await p.goto(B + x); await p.waitForTimeout(700);
      const r = await p.evaluate(() => ({ d: document.documentElement.scrollWidth - window.innerWidth, m: document.querySelector('[data-marca]').textContent, e: (document.querySelector('main .error') || {}).textContent }));
      t(`${nombre}: ${x || 'inicio'}`, r.d <= 0 && r.m !== 'Clínica' && !r.e, JSON.stringify(r));
    }
    if (nombre === 'computadora') {
      await p.goto(B); await p.waitForSelector('.hora-chip'); await p.click('.hora-chip'); await p.waitForSelector('[name=ci]');
      const ci = `8${String(Date.now()).slice(-7)}`; for (const [k, v] of Object.entries({ nombre: 'Prueba', apellido: 'Pantalla', ci, telefono: '0900123123' })) await p.fill(`[name=${k}]`, v);
      await p.check('[name=acepta]'); await p.click('[data-reserva] button[type=submit], [data-reserva] form button.boton'); await p.waitForURL(/mi-turno\.html#t=/, { timeout: 8000 }).catch(() => {});
      await p.waitForTimeout(1200); t('reserva de punta a punta, sin salir de la página de la clínica', p.url().startsWith(`${B}mi-turno.html#t=`), p.url());
      await p.click('[data-cancelar]').catch(() => {}); await p.waitForTimeout(900); // deja el horario libre
    }
    await p.context().close();
  }
  t('nunca navega fuera de /c/<código>/', fuera.length === 0, fuera.join());
  const g = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); await g.goto(`${URL}/mecanico/index.html?clinica=${SLUG}`); await g.waitForTimeout(900);
  t('el ingreso muestra el nombre de la clínica', /·/.test(await g.innerText('.dova-login-sub')), await g.innerText('.dova-login-sub'));
  await g.fill('#login-username', process.env.USUARIO || 'm_gerente'); await g.fill('#login-password', process.env.CLAVE || 'admin'); await g.click('#form-login button[type=submit]'); await g.waitForTimeout(2500);
  await g.goto(`${URL}/mecanico/index.html?ventana=1#configuracion`); await g.waitForTimeout(1200); await g.evaluate(() => DovaApp.navegar('web')); await g.waitForTimeout(1200);
  t('el panel enlaza a la dirección propia', await g.locator(`a[href="${B}"]`).count() > 0);
  t('sin errores', err.length === 0, err.slice(0, 5).join(' | '));
  console.log(`\n${ok}/${ok + mal}`); await b.close(); process.exit(mal ? 1 : 0);
})();
