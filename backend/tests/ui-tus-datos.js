/* global document, window, DovaApp */
// Pantallas (Playwright): importar tratamientos (Catálogo), descargar todos los
// datos (Configuración) y enlaces legales del ingreso. Escritorio y celular, claro y oscuro.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const ExcelJS = require('exceljs');
const path = require('path'); const fs = require('fs'); const os = require('os');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const [nombre, vp, tema] of [['escritorio', { width: 1366, height: 900 }, 'light'], ['celular', { width: 390, height: 844 }, 'dark']]) {
    const suf = `U${Date.now() % 100000}`;
    const wb = new ExcelJS.Workbook(); const h = wb.addWorksheet('Precios');
    h.addRow(['Tratamiento', 'Precio', 'Categoría']);
    h.addRow([`Control ${suf}`, '120.000', 'Prevención']);
    h.addRow([`Puente ${suf}`, 'mucho', 'Prótesis']);
    const archivo = path.join(os.tmpdir(), `trat-${suf}.xlsx`); await wb.xlsx.writeFile(archivo);
    await db.query('DELETE FROM login_intentos');
    const ctx = await b.newContext({ viewport: vp, acceptDownloads: true }); const p = await ctx.newPage(); const err = [];
    p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4/.test(m.text())) err.push(m.text()); });
    await p.goto(`${URL0}/mecanico/index.html?modo=clinica`);
    P(`[${nombre}] El ingreso enlaza Términos y Privacidad`, await p.locator('.dova-login-legal a[href="/dova/terminos.html"]').count() === 1 && await p.locator('.dova-login-legal a[href="/dova/privacidad.html"]').count() === 1);
    await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
    await p.waitForSelector('#shell-root:not([style*="display: none"])'); await p.waitForTimeout(800); await enVentana(p);
    await p.evaluate((t) => DovaApp.aplicarModo(t), tema);

    // Catálogo → Tratamientos y precios → Importar desde Excel
    await p.evaluate(() => DovaApp.navegar('catalogo'));
    await p.waitForSelector('[data-subtab="trat"]'); await p.click('[data-subtab="trat"]');
    await p.waitForSelector('[data-extra]:has-text("Importar desde Excel")', { timeout: 10000 });
    P(`[${nombre}] Botón "Importar desde Excel" en tratamientos`, /Importar desde Excel/.test(await p.textContent('[data-extra]:has-text("Importar desde Excel")')));
    await p.click('[data-extra]:has-text("Importar desde Excel")'); await p.waitForSelector('.dova-imp');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-plantilla]')]);
    P(`[${nombre}] Descarga la planilla modelo de tratamientos`, /tratamientos\.xlsx$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    await p.setInputFiles('#impt-archivo', archivo); await p.click('[data-revisar]');
    await p.waitForSelector('.dova-imp-revision', { timeout: 10000 });
    const txt = await p.textContent('.dova-imp-revision');
    P(`[${nombre}] Revisión: 1 nuevo y 1 con error de precio`, /1\s*tratamientos nuevos/.test(txt) && /Precio no reconocido/.test(txt), txt.slice(0, 300));
    P(`[${nombre}] Sin desborde en la revisión`, await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0);
    await p.screenshot({ path: `${DIR}/importar-tratamientos-${nombre}.png` });
    await p.click('[data-importar]'); await p.waitForSelector('.dova-imp-listo', { timeout: 10000 });
    P(`[${nombre}] Importa y avisa el resultado`, /1 tratamiento nuevo/.test(await p.textContent('.dova-imp-listo')));
    await p.click('[data-listo]'); await p.waitForTimeout(1500);
    P(`[${nombre}] Aparece en la lista`, (await p.textContent('.dova-tabla')).includes(`Control ${suf}`));

    // Configuración → Tus datos
    await p.evaluate(() => DovaApp.navegar('configuracion'));
    await p.waitForSelector('#btn-exportar-todo', { timeout: 10000 });
    const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.click('#btn-exportar-todo')]);
    const ruta = path.join(os.tmpdir(), `todo-${suf}.xlsx`); await dl2.saveAs(ruta);
    const w2 = new ExcelJS.Workbook(); await w2.xlsx.readFile(ruta);
    P(`[${nombre}] Descarga todos los datos en Excel`, /todos-los-datos-.*\.xlsx$/.test(dl2.suggestedFilename()) && w2.getWorksheet('Pacientes') && w2.getWorksheet('Tratamientos'), dl2.suggestedFilename());
    await p.locator('#btn-exportar-todo').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${DIR}/tus-datos-${nombre}.png` });
    P(`[${nombre}] Sin desborde en Configuración`, await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0);
    P(`[${nombre}] Sin errores de consola`, err.length === 0, err);
    await ctx.close(); fs.unlinkSync(archivo); fs.unlinkSync(ruta);
  }
  // Recepción no ve el botón de descargar todo
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='recep1'");
  const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p = await ctx.newPage();
  await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'recep1'); await p.fill('#login-password', 'clave123'); await p.click('#form-login button[type=submit]');
  await p.waitForSelector('#shell-root:not([style*="display: none"])'); await p.waitForTimeout(800); await enVentana(p);
  await p.evaluate(() => DovaApp.navegar('configuracion')); await p.waitForTimeout(1500);
  P('Recepción no ve "Descargar todos los datos"', await p.locator('#btn-exportar-todo').count() === 0);
  await ctx.close();
  await b.close();
  await db.end();
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`); process.exit(ok === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
