/* global DovaApp, window, document */
// Ficha → Presupuestos y Planes de pago: financiar, anular el plan y armar otro por lo que falta.
// Cobro con doble toque y con corte de internet al guardar: se registra una sola vez.
// Requiere DATABASE_URL, DOVA_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH y la clínica de ejemplo (SLUG, PREFIJO, CLAVE).
const os = require('os'); const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const U = process.env.DOVA_URL || 'http://localhost:4500'; const DIR = process.env.CAPTURAS || os.tmpdir();
const SLUG = process.env.SLUG || 'san-roque'; const USR = `${process.env.PREFIJO || 'm_'}admin`; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];

(async () => {
  await db.query('DELETE FROM login_intentos'); const cid = (await q1('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).id;
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); let pac;
  try {
    for (const [vn, vp] of [['notebook', { width: 1280, height: 640 }], ['celular', { width: 390, height: 800 }]]) {
      pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES ($1,'Plan','Pago',$2,true) RETURNING id", [cid, String(Date.now()).slice(-7)])).id;
      const pr = (await q1("INSERT INTO presupuestos (clinica_id, paciente_id, total, estado) VALUES ($1,$2,900000,'aceptado') RETURNING id", [cid, pac])).id;
      const ctx = await b.newContext({ viewport: vp, isMobile: vn === 'celular', hasTouch: vn === 'celular' }); await ctx.addInitScript(() => { window.print = () => {}; }); const p = await ctx.newPage(); const err = []; p.on('pageerror', (e) => err.push(e.message));
      await p.goto(`${U}/mecanico/index.html?clinica=${SLUG}`); await p.fill('#login-username', USR); await p.fill('#login-password', CLAVE); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2500);
      await p.goto(`${U}/mecanico/index.html?ventana=1#configuracion`); await p.waitForTimeout(1000);
      const sub = async (id) => { await p.evaluate((x) => DovaApp.navegar('paciente', x), pac); await p.waitForTimeout(1200); await p.click('#ficha-tabs [data-tab="administrativo"]'); await p.locator(`[data-subtab="${id}"]`).first().click(); await p.waitForTimeout(700); };
      const guardar = (t) => p.locator('.dova-modal-box .dova-modal-actions button', { hasText: t });

      await sub('pres'); await p.locator('[data-financiar]').click(); await p.fill('[name=cantidadCuotas]', '3'); await guardar('Crear plan de pago').dblclick(); await p.waitForTimeout(1200);
      const planes = async () => (await db.query('SELECT id, total, estado, cancelado_motivo m FROM planes_pago WHERE paciente_id=$1 ORDER BY id', [pac])).rows;
      P(`[${vn}] Doble toque en «Crear plan de pago»: un solo plan`, (await planes()).length === 1, await planes());

      await sub('planes'); await p.locator('[data-cobrar-cuota]').first().click(); await p.waitForSelector('.dova-modal-box');
      await guardar('Registrar cobro').dblclick(); await p.waitForTimeout(1500);
      P(`[${vn}] Doble toque en «Registrar cobro»: un solo cobro`, Number((await q1("SELECT count(*) n FROM pagos WHERE paciente_id=$1 AND estado='pagado'", [pac])).n) === 1);

      // En el celular, después de cobrar queda el cuadro para imprimir el comprobante.
      if (await p.locator('.dova-modal-box').count()) await p.locator('.dova-modal-box button', { hasText: 'Cerrar' }).click();
      await p.locator('[data-anular-plan]').click(); await p.waitForSelector('.dova-modal-box'); const txt = await p.textContent('.dova-modal-box');
      P(`[${vn}] Anular plan: explica qué pasa con las cuotas`, /2 cuota\(s\) sin pagar dejan de reclamarse/.test(txt) && /Las 1 ya pagadas quedan registradas|ya pagada/.test(txt), txt);
      await p.screenshot({ path: `${DIR}/plan-anular-${vn}.png` });
      await p.fill('.dova-modal-box [name=motivo]', 'Quiere pagar en más cuotas'); await guardar('Anular plan').click(); await p.waitForTimeout(1200);
      const t2 = await p.textContent('.dova-ext-caja'); await p.screenshot({ path: `${DIR}/plan-anulado-${vn}.png` });
      P(`[${vn}] Queda anulado con su motivo y sin botones de cobrar`, /Cancelado|Anulado/.test(t2) && /Quiere pagar en más cuotas/.test(t2) && await p.locator('[data-cobrar-cuota]').count() === 0, t2);
      await sub('pres'); await p.locator('[data-financiar]').click(); await p.waitForSelector('.dova-modal-box');
      P(`[${vn}] Ofrece financiar solo lo que falta`, /600\.000/.test(await p.textContent('.dova-modal-box')), await p.textContent('.dova-modal-box'));
      await p.fill('[name=cantidadCuotas]', '6'); await guardar('Crear plan de pago').click(); await p.waitForTimeout(1200);
      const pl = await planes(); P(`[${vn}] El plan nuevo es por Gs. 600.000`, pl.length === 2 && Number(pl[1].total) === 600000 && pl[1].estado === 'activo', pl);

      // Corte de internet: el servidor guarda, la respuesta no llega.
      await sub('cobros'); const antes = Number((await q1('SELECT count(*) n FROM pagos WHERE paciente_id=$1', [pac])).n);
      let cortar = true;
      await p.route('**/api/pagos', async (r) => { if (r.request().method() !== 'POST' || !cortar) return r.continue(); cortar = false; await r.fetch(); return r.abort('internetdisconnected'); });
      await p.locator('button', { hasText: /Registrar cobro/ }).first().click(); await p.waitForSelector('.dova-modal-box'); await p.fill('.dova-modal-box [name=monto]', '45000');
      await guardar('Registrar cobro').click(); await p.waitForTimeout(1500); const aviso = await p.textContent('.dova-modal-box');
      P(`[${vn}] Sin internet: avisa en español y dice que no se guarda dos veces`, /Revisá la conexión y volvé a intentar\. No se va a guardar dos veces/.test(aviso) && !/Failed/.test(aviso), aviso);
      const tapado = await p.evaluate(() => { const e = Array.from(document.querySelectorAll('.dova-modal-box .dova-error-text')).find((x) => x.offsetParent && x.textContent); const r = e.getBoundingClientRect(); const x = document.elementFromPoint(r.left + r.width / 2, r.bottom - 3); return !(r.bottom <= window.innerHeight && e.contains(x)); });
      P(`[${vn}] El mensaje de error queda a la vista, sin taparlo los botones`, !tapado);
      await p.screenshot({ path: `${DIR}/sin-internet-${vn}.png` });
      await guardar('Registrar cobro').click(); await p.waitForTimeout(1500);
      P(`[${vn}] El reintento cierra bien y queda un solo cobro`, Number((await q1('SELECT count(*) n FROM pagos WHERE paciente_id=$1', [pac])).n) === antes + 1 && await p.locator('.dova-modal-box [name=monto]').count() === 0);
      P(`[${vn}] Sin errores ni desborde`, err.length === 0 && await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), err);
      await db.query('UPDATE pacientes SET activo=false WHERE id=$1', [pac]); void pr; await ctx.close();
    }
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await b.close(); await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
