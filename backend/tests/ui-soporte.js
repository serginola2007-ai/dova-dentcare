/* eslint-disable no-undef -- el código dentro de page.evaluate corre en el navegador */
// Pantallas del acceso de soporte: el dueño entra a su panel, abre una clínica que dio permiso,
// «Ingresar a la clínica», trabaja adentro con la barra de soporte y vuelve al panel.
// Requiere DOVA_URL, DATABASE_URL y Playwright (PLAYWRIGHT_MODULE, CHROMIUM_PATH).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  let clin;
  try {
    await db.query('DELETE FROM login_intentos');
    await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    clin = (await db.query("SELECT id, nombre FROM clinicas WHERE id<>1 AND activa ORDER BY id LIMIT 1")).rows[0];
    await db.query("UPDATE clinicas SET soporte_hasta = now() + interval '4 hours' WHERE id=$1", [clin.id]);
    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const tag = `[${vp.width}]`;
      const ctx = await b.newContext({ viewport: vp, hasTouch: vp.width < 800, isMobile: vp.width < 800 });
      const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 4/.test(m.text())) err.push(m.text()); });
      await db.query('DELETE FROM login_intentos');
      await p.goto(`${URL0}/mecanico/index.html`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])'); await p.waitForTimeout(2500);
      const panel = await p.evaluate(() => ({ modo: document.body.classList.contains('modo-panel'), v: DovaVentanas.abiertas().map((x) => x.ruta), menu: getComputedStyle(document.getElementById('dova-menu-toggle')).display }));
      P(`${tag} El dueño entra a su panel`, panel.modo && panel.v.length === 1 && panel.v[0] === 'plataforma', panel);
      P(`${tag} En el panel no está el menú de la clínica`, panel.menu === 'none', panel.menu);
      const f = p.frameLocator('.dova-ventana[data-ventana-ruta="plataforma"] iframe');
      await f.locator('.dova-ext-subtab[data-subtab="clinicas"]').click(); await p.waitForTimeout(1200);
      await f.locator('[data-plat-ver]', { hasText: clin.nombre }).first().click(); await p.waitForTimeout(1500);
      const btn = f.locator('[data-acc="ingresar"]');
      P(`${tag} La ficha tiene «Ingresar a la clínica» habilitado`, await btn.isEnabled());
      await btn.click(); await p.waitForTimeout(3500);
      await p.waitForSelector('#shell-root:not([style*="display: none"])');
      const adentro = await p.evaluate(() => ({ c: DOVA.clinicaActual().nombre, barra: !!document.getElementById('dova-soporte-barra'), panel: document.body.classList.contains('modo-panel'), plat: DOVA.tienePermiso('plataforma.manage') }));
      P(`${tag} Adentro de la clínica con la barra de soporte`, adentro.c === clin.nombre && adentro.barra && !adentro.panel && !adentro.plat, adentro);
      await p.evaluate(() => DovaApp.navegar('pacientes')); await p.waitForTimeout(2000);
      P(`${tag} Puede abrir sus secciones`, await p.locator('.dova-ventana[data-ventana-ruta="pacientes"]').count() === 1);
      await p.screenshot({ path: `${process.env.CAPTURAS || '/tmp'}/soporte-${vp.width}.png` });
      await p.click('[data-soporte-volver]'); await p.waitForTimeout(3500);
      const vuelta = await p.evaluate(() => ({ c: DOVA.clinicaActual().id, panel: document.body.classList.contains('modo-panel'), barra: !!document.getElementById('dova-soporte-barra') }));
      P(`${tag} «Volver al panel» lo deja en su panel`, vuelta.c === 1 && vuelta.panel && !vuelta.barra, vuelta);
      P(`${tag} Sin desborde`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      P(`${tag} Sin errores de consola`, err.length === 0, err);
      await ctx.close();
      await new Promise((r) => setTimeout(r, 2000));
    }
  } catch (e) { P('error inesperado', false, e.message); } finally {
    if (clin) await db.query('UPDATE clinicas SET soporte_hasta=NULL WHERE id=$1', [clin.id]).catch(() => {});
    await db.query('UPDATE sesiones SET soporte_clinica_id=NULL WHERE soporte_clinica_id IS NOT NULL').catch(() => {});
    await b.close(); await db.end();
    console.log(`\n${res.filter(Boolean).length}/${res.length}`);
    process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
