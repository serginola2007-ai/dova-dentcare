/* global window, document, DovaApp */
// Pantallas de controles periódicos y comisiones: botón «Programar controles de atenciones
// anteriores» (Seguimiento), aviso de odontólogos sin regla (Finanzas → Comisiones) y
// % de comisión general en el odontólogo (Catálogo). Escritorio claro y celular oscuro.
const os = require('os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
const desborde = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0');
  const od = (await q1('INSERT INTO odontologos (clinica_id, nombre, activo) VALUES (1,$1,true) RETURNING id', [`Dr. UI Comisión ${suf}`])).id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [ancho, alto, tema] of [[1366, 900, 'claro'], [390, 844, 'oscuro']]) {
      await db.query('DELETE FROM login_intentos'); await db.query("UPDATE usuarios SET tema_preferido=$1 WHERE username='admin' AND clinica_id=1", [tema]);
      const ctx = await b.newContext({ viewport: { width: ancho, height: alto } }); const p = await ctx.newPage();
      const err = []; p.on('pageerror', (x) => err.push(x.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4|Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800); await enVentana(p);
      const t = `${ancho}px ${tema}`;

      await p.evaluate(() => { window.DovaSubPendiente = 'recalls'; return DovaApp.navegar('seguimiento'); });
      await p.waitForSelector('[data-anteriores]', { timeout: 15000 });
      P(`${t}: Seguimiento muestra «Programar controles de atenciones anteriores»`, true);
      await p.click('[data-anteriores]'); await p.waitForTimeout(1200);
      const dialogo = await p.locator('.dova-modal, .dova-toast').first().textContent().catch(() => '');
      P(`${t}: el botón muestra la vista previa o avisa que no hay nada`, /Programar controles|No hay controles/.test(dialogo), dialogo);
      await p.screenshot({ path: `${DIR}/controles-anteriores-${ancho}.png` });
      const cancelar = p.locator('.dova-modal [data-no], .dova-modal button:has-text("Cancelar")').first();
      if (await cancelar.count()) await cancelar.click();
      P(`${t}: sin desborde en Seguimiento`, !(await desborde(p)));

      await p.evaluate(() => { window.DovaSubPendiente = 'comisiones'; return DovaApp.navegar('finanzas'); });
      await p.waitForSelector('[data-sinregla] .dova-archivo', { timeout: 15000 });
      const aviso = await p.textContent('[data-sinregla]');
      P(`${t}: Comisiones avisa de odontólogos sin regla`, /sin regla de comisión/.test(aviso) && (ancho < 800 || aviso.includes(`Dr. UI Comisión ${suf}`)), aviso);
      await p.screenshot({ path: `${DIR}/comisiones-aviso-${ancho}.png` });
      P(`${t}: sin desborde en Comisiones`, !(await desborde(p)));

      if (ancho > 800) {
        await p.evaluate(() => { window.DovaSubPendiente = 'odo'; return DovaApp.navegar('catalogo'); });
        const fila = p.locator('tr', { hasText: `Dr. UI Comisión ${suf}` });
        await fila.waitFor({ timeout: 15000 });
        P(`${t}: la lista muestra la comisión «Sin cargar»`, /Sin cargar/.test(await fila.textContent()));
        await fila.locator('button', { hasText: 'Editar' }).click();
        await p.fill('[name=comisionPorcentaje]', '40'); await p.waitForTimeout(500);
        await p.screenshot({ path: `${DIR}/odontologo-comision.png` });
        await p.waitForTimeout(500); await p.locator('button:visible', { hasText: /^Guardar$/ }).last().click(); await p.waitForTimeout(1500);
        const r = await q1('SELECT porcentaje::float p FROM comision_reglas WHERE odontologo_id=$1 AND tratamiento_id IS NULL', [od]);
        P(`${t}: guardar el % crea la regla general`, r && r.p === 40, r);
      }
      P(`${t}: sin errores de consola`, err.length === 0, err);
      await ctx.close();
    }
  } catch (e) { console.error(e); res.push(false); }
  await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [od]);
  await db.query("UPDATE usuarios SET tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  await b.close(); await db.end();
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`);
  process.exit(ok === res.length ? 0 : 1);
})();
