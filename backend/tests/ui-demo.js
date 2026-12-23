/* global document, window, DovaApp, DOVA */
// Datos de ejemplo desde Plataforma y cómo se ve la clínica de demostración.
// Requiere DATABASE_URL, DOVA_URL, PLAYWRIGHT_MODULE / CHROMIUM_PATH.
const os = require('os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const errores = (p) => { const e = []; p.on('pageerror', (x) => e.push(x.message)); p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4/.test(m.text())) e.push(m.text()); }); return e; };
const entrar = async (p, usuario, clave, clinica) => {
  await db.query('DELETE FROM login_intentos');
  await p.goto(`${URL0}/mecanico/index.html${clinica ? `?clinica=${clinica}` : ''}`);
  await p.fill('#login-username', usuario); await p.fill('#login-password', clave);
  await p.click('#form-login button[type=submit]');
  await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(1200);
};
const SLUG = `demo-ui-${Date.now() % 100000000}`;

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  let usuarios = [];
  try {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage(); const err = errores(p);
    await entrar(p, 'admin', 'admin', 'dova');
    // La clínica vacía se crea por la API (la pantalla de alta ya tiene su prueba).
    const alta = await p.evaluate(async (slug) => DOVA.post('/plataforma/clinicas', { nombre: 'Clínica Demo UI', slug, plan: 'premium' }), SLUG);
    P('Alta de la clínica vacía', alta && alta.id, alta);
    await p.evaluate(() => DovaApp.navegar('plataforma'));
    const f = p.frameLocator('.dova-ventana[data-ventana-ruta="plataforma"] iframe');
    await f.locator('.dova-ext-subtab[data-subtab="clinicas"]').click();
    await f.locator('.dova-plat table').waitFor({ timeout: 15000 });
    await f.locator(`[data-plat-ver="${alta.id}"]`).first().click();
    await f.locator('.dova-plat-ficha').waitFor({ timeout: 15000 });
    const boton = f.locator('[data-acc="demo"]');
    P('La clínica vacía muestra "Cargar datos de ejemplo"', await boton.count() === 1);
    await boton.click();
    await f.locator('.dova-modal-box [type=submit]').waitFor();
    P('El aviso explica que no se mandan mensajes', /0900/.test(await f.locator('.dova-modal-box').innerText()));
    await f.locator('.dova-modal-box [type=submit]').click();
    await f.locator('.dova-modal-box [data-listo]').waitFor({ timeout: 90000 });
    const txt = await f.locator('.dova-modal-box').innerText();
    P('Muestra el resumen y las claves de los usuarios de prueba', /36 pacientes/.test(txt) && /recepcion/.test(txt) && /odontologa/.test(txt), txt.slice(0, 300));
    await p.screenshot({ path: `${DIR}/demo-plataforma.png` });
    usuarios = [...txt.matchAll(/(recepcion|odontologa)\s+(Demo-[\w-]+)/g)].map((m) => ({ usuario: m[1], clave: m[2] }));
    P('Se leen las dos claves', usuarios.length === 2, usuarios);
    await f.locator('.dova-modal-box [data-listo]').click();
    await f.locator('.dova-plat-ficha').waitFor();
    await p.waitForTimeout(800);
    P('Después de cargar, la clínica aparece como "Demostración" y ya no ofrece cargar datos', /Demostración/.test(await f.locator('.dova-plat').innerText()) && await f.locator('[data-acc="demo"]').count() === 0);
    await f.locator('.dova-ext-subtab[data-subtab="sistema"]').click();
    await f.locator('[data-sis] .dova-ext-kpis').waitFor({ timeout: 15000 });
    P('"Estado del sistema" muestra la base y los servicios', /Base de datos/.test(await f.locator('[data-sis]').innerText()) && /WhatsApp automático/.test(await f.locator('[data-sis]').innerText()));
    await p.screenshot({ path: `${DIR}/plataforma-sistema.png` });
    P('Sin errores de consola (proveedor)', err.length === 0, err);
    await ctx.close();

    // Recepción de la demo, en escritorio, tablet y celular, claro y oscuro.
    const rec = usuarios.find((u) => u.usuario === 'recepcion');
    // Los usuarios de ejemplo entran con clave temporal; para la prueba se salta el cambio obligatorio.
    await db.query('UPDATE usuarios SET debe_cambiar_clave=false WHERE clinica_id=(SELECT id FROM clinicas WHERE slug=$1)', [SLUG]);
    for (const [nombre, vp] of [['escritorio', { width: 1366, height: 900 }], ['tablet', { width: 820, height: 1180 }], ['celular', { width: 390, height: 844 }]]) {
      for (const tema of ['light', 'dark']) {
        const c2 = await b.newContext({ viewport: vp }); const q = await c2.newPage(); const e2 = errores(q);
        await entrar(q, rec.usuario, rec.clave, SLUG);
        await q.evaluate((t) => DovaApp.aplicarModo(t), tema); await q.waitForTimeout(600);
        const desborde = await q.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        P(`Inicio ${nombre} ${tema}: sin desborde`, !desborde);
        await q.screenshot({ path: `${DIR}/demo-inicio-${nombre}-${tema}.png` });
        if (nombre === 'escritorio' && tema === 'light') {
          for (const ruta of ['agenda', 'caja', 'pacientes', 'inventario']) {
            await q.evaluate((r) => DovaApp.navegar(r), ruta);
            await q.waitForTimeout(2500);
            await q.screenshot({ path: `${DIR}/demo-${ruta}.png` });
          }
          const fa = q.frameLocator('.dova-ventana[data-ventana-ruta="pacientes"] iframe');
          const lista = await fa.locator('body').innerText().catch(() => '');
          P('Pacientes muestra los de la demo', /Benítez|González|Ramírez/.test(lista), lista.slice(0, 200));
        }
        P(`Sin errores de consola (${nombre} ${tema})`, e2.length === 0, e2);
        await c2.close();
      }
    }
  } catch (e) { P('sin errores', false, e.stack); }
  await b.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
