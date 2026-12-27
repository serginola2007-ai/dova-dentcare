/* global document, window */
// Encabezado de la ficha: dar turno, cobrar y «Más»; visitas en el resumen; lista de pacientes en el celular.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const ap = `Ficha${suf}`; let id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    id = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, telefono) VALUES (1,'Lidia',$1,'0981777123') RETURNING id", [ap])).id;
    const odo = (await q1('SELECT id FROM odontologos WHERE clinica_id=1 AND activo ORDER BY id LIMIT 1')).id;
    await db.query("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, motivo, estado) VALUES (1,$1,$2,(now() AT TIME ZONE 'America/Asuncion')::date - 20,'09:00','Control','atendido')", [id, odo]);
    for (const [que, vp] of [['computadora', { width: 1280, height: 640 }], ['celular', { width: 390, height: 844 }]]) {
      const movil = que === 'celular'; const ctx = await b.newContext({ viewport: vp, isMobile: movil, hasTouch: movil }); const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to (load resource|fetch)/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(700);
      const abrir = async () => { await p.goto(`${URL0}/mecanico/index.html?ventana=1#paciente/${id}`); await p.reload(); await p.waitForSelector('.dova-ficha-visitas', { timeout: 15000 }); await p.waitForTimeout(500); };
      await abrir();
      const vis = await p.locator('.dova-ficha-visitas').innerText();
      P(`${que}: el resumen dice cuándo vino`, /Última visita/.test(vis) && /Control/.test(vis) && /Vino 1 vez/.test(vis) && /No tiene turno/.test(vis), vis);
      P(`${que}: sin desbordes`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      P(`${que}: Eliminar no está a la vista`, !(await p.locator('[data-eliminar-ficha]').isVisible()));
      await p.click('.dova-mas > summary'); P(`${que}: «Más» lo muestra`, await p.locator('[data-eliminar-ficha]').isVisible());
      const caja = await p.locator('.dova-mas-lista').boundingBox(); P(`${que}: el menú entra en la pantalla`, caja.x >= 0 && caja.x + caja.width <= vp.width + 1, caja);
      await p.keyboard.press('Escape'); P(`${que}: Escape lo cierra`, !(await p.locator('.dova-mas-lista').isVisible()));
      await p.click('.dova-mas > summary'); await p.click('.dova-view-title >> nth=0', { force: true }); await p.waitForTimeout(100); P(`${que}: tocar afuera lo cierra`, !(await p.locator('.dova-mas-lista').isVisible()));
      await p.locator('[data-ficha-turno]:visible').first().click(); await p.waitForSelector('.dova-modal-box');
      P(`${que}: Dar turno abre con el paciente puesto`, (await p.locator('.dova-modal-box').innerText()).includes(ap) || (await p.locator('.dova-modal-box input').evaluateAll((l) => l.map((x) => x.value).join('|'))).includes(ap));
      await abrir();
      if (!movil) {
        await p.click('[data-ficha-cobro]'); await p.waitForSelector('.dova-modal-box [name="monto"]'); await p.fill('.dova-modal-box [name="monto"]', '85000');
        await p.route('**/facturacion/*/pdf*', (r) => r.abort()); // Chrome sin pantalla no imprime
        await p.click('.dova-modal-actions .dova-btn-primary');
        let pg = null; for (let i = 0; i < 40 && !pg; i += 1) { pg = await q1('SELECT monto FROM pagos WHERE paciente_id=$1', [id]); await p.waitForTimeout(100); }
        P(`${que}: Cobrar registra el pago`, pg && Number(pg.monto) === 85000, pg);
        await p.waitForFunction(() => /85\.000/.test((document.querySelector('.dova-tab-panel[data-panel="resumen"]') || {}).innerText || ''), null, { timeout: 8000 }).catch(() => {});
        P(`${que}: la ficha muestra lo cobrado sin recargar`, /85\.000/.test(await p.locator('.dova-tab-panel[data-panel="resumen"]').innerText()));
        const wa = await p.locator('.dova-ficha-acciones a[href*="wa.me"]').getAttribute('href'); P(`${que}: WhatsApp con su número`, wa === 'https://wa.me/595981777123', wa);
      } else {
        await p.goto(`${URL0}/mecanico/index.html?ventana=1#pacientes`); await p.reload(); await p.waitForSelector('[data-ver-paciente]');
        const buscador = p.locator('.dova-main input[type=search], .dova-main input[placeholder*="uscar"]').first(); await buscador.fill(`lidia ${ap}`);
        await p.locator('[data-ver-paciente]', { hasText: ap }).first().waitFor({ timeout: 8000 }); await p.locator('tr', { hasText: ap }).first().click();
        await p.waitForSelector('.dova-ficha-visitas', { timeout: 8000 }); P(`${que}: de la lista a la ficha tocando la fila`, true);
      }
      P(`${que}: sin errores`, err.length === 0, err); await ctx.close();
    }
  } catch (e) { P(`Se cortó: ${e.message.slice(0, 200)}`, false); } finally {
    await b.close(); const c = await db.connect();
    try { await c.query('BEGIN'); await c.query('UPDATE pacientes SET activo=false WHERE id=$1', [id]); await c.query('COMMIT'); } finally { c.release(); }
    await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
