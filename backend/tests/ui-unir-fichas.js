/* global document, window */
// Pantalla de fichas repetidas: proponer, comparar, elegir cuál queda, unir, deshacer. Computadora (claro y oscuro) y celular.
const os = require('os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4000'; const DIR = process.env.CAPTURAS || os.tmpdir();
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [que, vp, tema] of [['computadora', { width: 1366, height: 768 }, 'claro'], ['oscuro', { width: 1366, height: 768 }, 'oscuro'], ['celular', { width: 390, height: 844 }, 'claro']]) {
      const suf = String(Date.now()).slice(-7); const ap = `Rep${suf}`;
      const ins = async (tel, ci) => (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, telefono, ci, alergias) VALUES (1,'Julia',$1,$2,$3,'Penicilina') RETURNING id", [ap, tel, ci])).id;
      const x = await ins(`0981${suf.slice(1)}`, suf); const y = await ins(`0981 ${suf.slice(1)}`, null);
      await db.query("INSERT INTO pagos (clinica_id, paciente_id, monto, metodo, concepto) VALUES (1,$1,75000,'efectivo','Seña')", [y]);
      await db.query('UPDATE usuarios SET tema_preferido=$1 WHERE username=$2 AND clinica_id=1', [tema, 'admin']);
      const movil = que === 'celular'; const ctx = await b.newContext({ viewport: vp, isMobile: movil, hasTouch: movil }); const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800);
      await p.goto(`${URL0}/mecanico/index.html?ventana=1#pacientes`);
      await p.waitForSelector('#btn-fichas-repetidas'); if (movil) { P('celular: el nombre va al lado de la inicial', await p.evaluate(() => { const s = document.querySelector('.dova-pac-nombre > :last-child'); const r = document.createRange(); r.selectNodeContents(s); return r.getBoundingClientRect().left < 90; })); await p.screenshot({ path: `${DIR}/pacientes-celular.png` }); } await p.click('#btn-fichas-repetidas'); const fila = p.locator('.dova-unir-lista > li', { hasText: ap }).first(); await fila.waitFor({ timeout: 10000 });
      P(`${que}: propone el par con su motivo`, /Mismo nombre y teléfono/.test(await fila.innerText()), await fila.innerText());
      const desborda = () => p.evaluate(() => { const c = document.querySelector('.dova-modal-box'); return c.scrollWidth > c.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth + 1; });
      P(`${que}: la lista no se desborda`, !(await desborda())); await p.waitForTimeout(500); await p.screenshot({ path: `${DIR}/unir-lista-${que}.png` });
      await fila.locator('[data-comparar]').click(); await p.waitForSelector('.dova-unir-par');
      if (!/Sin C\.I\.|-/.test(await p.locator('.dova-unir-ficha').nth(1).innerText())) await p.click('[data-invertir]');
      const antes = await p.locator('.dova-unir-ficha').first().innerText(); await p.click('[data-invertir]'); await p.waitForFunction((t) => document.querySelector('.dova-unir-ficha').innerText !== t, antes);
      P(`${que}: se puede invertir cuál queda`, true); await p.click('[data-invertir]'); await p.waitForFunction((t) => document.querySelector('.dova-unir-ficha').innerText === t, antes);
      const txt = await p.locator('.dova-modal-box').innerText();
      P(`${que}: dice cómo queda la cuenta`, /a favor[\s\S]*75\.000/.test(txt), txt); P(`${que}: la comparación no se desborda`, !(await desborda())); await p.waitForTimeout(500); await p.screenshot({ path: `${DIR}/unir-comparar-${que}.png` });
      await p.click('[data-unir]'); await p.locator('.dova-unir-hechas').waitFor({ timeout: 10000 });
      const est = await q1('SELECT count(*) FILTER (WHERE activo)::int AS a, count(*) FILTER (WHERE unida_a IS NOT NULL)::int AS u FROM pacientes WHERE apellido=$1', [ap]);
      P(`${que}: quedó una sola ficha`, est.a === 1 && est.u === 1, est);
      const vieja = (await q1('SELECT id FROM pacientes WHERE apellido=$1 AND unida_a IS NOT NULL', [ap])).id;
      if (!movil) {
        await p.goto(`${URL0}/mecanico/index.html?ventana=1#paciente/${vieja}`); await p.reload(); await p.locator('[data-ir-ficha-unida]').click();
        await p.waitForFunction((n) => document.querySelector('.dova-view-title') && document.querySelector('.dova-view-title').textContent.includes(n) && !document.querySelector('[data-ir-ficha-unida]'), ap, { timeout: 10000 });
        P(`${que}: la ficha vieja lleva a la actual`, true);
        P(`${que}: desde la ficha también se puede unir`, await p.locator('.dova-mas > summary').click().then(() => p.locator('[data-unir-ficha]').isVisible()));
        await p.click('[data-unir-ficha]'); await p.fill('#unir-q', 'Rosa'); await p.waitForSelector('[data-res] li'); P(`${que}: busca la otra ficha`, true);
        await p.goto(`${URL0}/mecanico/index.html?ventana=1#pacientes`); await p.reload(); await p.click('#btn-fichas-repetidas');
      }
      await p.locator('.dova-unir-hechas summary').click(); const u = p.locator('.dova-unir-hechas li', { hasText: ap }).first(); await u.locator('[data-deshacer]').click(); await u.locator('[data-deshacer]').click();
      await p.locator('.dova-unir-lista > li', { hasText: ap }).first().waitFor({ timeout: 10000 });
      const fin = await q1('SELECT count(*) FILTER (WHERE activo)::int AS a FROM pacientes WHERE apellido=$1', [ap]); const pg = await q1("SELECT count(*)::int AS n FROM pagos WHERE paciente_id=$1", [y]);
      P(`${que}: deshacer deja las dos como antes`, fin.a === 2 && pg.n === 1 && x !== y, [fin, pg]); P(`${que}: sin errores`, err.length === 0, err);
      await p.locator('.dova-unir-lista > li', { hasText: ap }).first().locator('[data-distintos]').click(); await p.waitForTimeout(800);
      P(`${que}: «No son la misma persona» lo saca de la lista`, (await p.locator('.dova-unir-lista > li', { hasText: ap }).count()) === 0);
      await ctx.close();
    }
  } catch (e) { P('error inesperado', false, e.stack || e.message); } finally {
    await db.query("UPDATE usuarios SET tema_preferido='claro' WHERE username='admin' AND clinica_id=1"); await b.close(); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
