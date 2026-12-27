/* global window, document, DovaApp */
// Actualizar precios de a muchos en pantalla: Catálogo → «Actualizar precios» (vista previa, aplicar)
// y «Historial de precios» (deshacer). Escritorio claro y celular oscuro, sin desbordes ni errores.
const os = require('os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const precio = async (id) => Number((await db.query('SELECT precio FROM tratamientos WHERE id=$1', [id])).rows[0].precio);
const desborde = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

(async () => {
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const cat = `UI precios ${suf}`;
  const t = (await db.query('INSERT INTO tratamientos (clinica_id, nombre, categoria, precio, activo, recall_elegido) VALUES (1,$1,$2,100000,true,true) RETURNING id', [`Tratamiento UI ${suf}`, cat])).rows[0].id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [ancho, alto, tema] of [[1366, 900, 'claro'], [390, 844, 'oscuro']]) {
      await db.query('DELETE FROM login_intentos');
      await db.query("UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido=$1 WHERE username='admin' AND clinica_id=1", [tema]);
      const ctx = await b.newContext({ viewport: { width: ancho, height: alto } }); const p = await ctx.newPage();
      const err = []; p.on('pageerror', (x) => err.push(x.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4|Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800); await enVentana(p);
      const tt = `${ancho}px ${tema}`;
      await p.evaluate(() => { window.DovaSubPendiente = 'trat'; return DovaApp.navegar('catalogo'); });
      const boton = p.locator('button', { hasText: 'Actualizar precios' }).first();
      await boton.waitFor({ timeout: 15000 });
      P(`${tt}: Catálogo tiene «Actualizar precios»`, true);
      await boton.click();
      await p.waitForSelector('.dova-precios [name=valor]');
      await p.selectOption('.dova-precios [name=categoria]', cat);
      await p.fill('.dova-precios [name=valor]', '10');
      await p.click('.dova-precios button:has-text("Ver cambios")');
      await p.waitForSelector('[data-p-aplicar]', { timeout: 10000 });
      const fila = await p.textContent('.dova-precios tbody');
      P(`${tt}: la vista previa muestra actual y nuevo`, (ancho > 800 ? /100\.000/.test(fila) && /110\.000/.test(fila) : /110\.000/.test(fila) && /121\.000/.test(fila)), fila);
      P(`${tt}: sin desborde con la vista previa`, !(await desborde(p)));
      await p.screenshot({ path: `${DIR}/precios-previa-${ancho}.png` });
      await p.click('[data-p-aplicar]'); await p.waitForTimeout(1200);
      const esperado = ancho > 800 ? 110000 : 121000;
      P(`${tt}: aplicar cambia el precio`, await precio(t) === esperado, await precio(t));
      await p.locator('button', { hasText: 'Historial de precios' }).first().click();
      await p.waitForSelector('[data-h-deshacer]', { timeout: 10000 });
      await p.screenshot({ path: `${DIR}/precios-historial-${ancho}.png` });
      P(`${tt}: sin desborde en el historial`, !(await desborde(p)));
      if (ancho > 800) {
        await p.locator('[data-h-deshacer]').first().click();
        await p.locator('[data-si], button:has-text("Deshacer")').last().click(); await p.waitForTimeout(1200);
        P(`${tt}: deshacer vuelve el precio atrás`, await precio(t) === 100000, await precio(t));
        await db.query('UPDATE tratamientos SET precio=110000 WHERE id=$1', [t]);
      }
      P(`${tt}: sin errores de consola`, err.length === 0, err);
      await ctx.close();
    }
  } catch (e) { console.error(e); res.push(false); }
  await db.query('UPDATE tratamientos SET activo=false WHERE id=$1', [t]);
  await db.query("UPDATE usuarios SET tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  await b.close(); await db.end();
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`);
  process.exit(ok === res.length ? 0 : 1);
})();
