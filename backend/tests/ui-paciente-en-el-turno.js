/* global document, window */
// Dar un turno a alguien que todavía no es paciente, sin salir del cuadro ni perder lo ya completado.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q = async (s, p) => (await db.query(s, p)).rows;

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0').replace(/\d/g, (d) => 'aeiouklmnp'[d]); const ap = `Nueva${suf}`;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [que, vp] of [['computadora', { width: 1280, height: 640 }], ['celular', { width: 390, height: 844 }]]) {
      const movil = que === 'celular'; const nom = movil ? 'Celia' : 'Lucía'; const tel = movil ? '0981 700 111' : '0981 700 222';
      const ctx = await b.newContext({ viewport: vp, isMobile: movil, hasTouch: movil }); const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(700);
      await p.goto(`${URL0}/mecanico/index.html?ventana=1#agenda`); await p.reload(); await p.locator('[data-nuevo-turno]').waitFor(); await p.click('[data-nuevo-turno]');
      const box = p.locator('.dova-modal-box'); await box.locator('[data-buscar-pac]').waitFor();
      await box.locator('[name="motivo"]').fill('Dolor de muela');
      await box.locator('[data-buscar-pac]').fill(`${nom.toLowerCase()} ${ap.toLowerCase()}`); await box.locator('[data-alta]').waitFor({ timeout: 8000 });
      P(`${que}: dice que no está y ofrece cargarlo`, /No hay ningún paciente con/.test(await box.locator('[data-pac-res]').innerText()));
      if (!movil) { await box.locator('[data-buscar-pac]').press('Enter'); } else await box.locator('[data-alta]').click();
      P(`${que}: nombre y apellido ya puestos, con mayúscula`, await box.locator('#alta-nombre').inputValue() === nom && await box.locator('#alta-apellido').inputValue() === ap, [await box.locator('#alta-nombre').inputValue(), await box.locator('#alta-apellido').inputValue()]);
      P(`${que}: queda listo para el teléfono`, await p.evaluate(() => document.activeElement.id) === 'alta-tel');
      P(`${que}: entra en el cuadro`, await p.evaluate(() => { const c = document.querySelector('.dova-modal-box'); return c.scrollWidth <= c.clientWidth + 1 && document.documentElement.scrollWidth <= window.innerWidth + 1; }));
      await box.locator('#alta-apellido').fill(''); await box.locator('[data-alta-si]').click(); P(`${que}: avisa si falta el apellido`, /Falta el apellido/.test(await box.locator('[data-alta-error]').innerText()));
      await box.locator('#alta-apellido').fill(ap); await box.locator('#alta-tel').fill(tel); await box.locator('#alta-tel').press('Enter');
      await box.locator('[data-pac-elegido]', { hasText: 'Paciente nuevo cargado' }).waitFor({ timeout: 8000 });
      const filas = await q('SELECT id, nombre, telefono FROM pacientes WHERE apellido=$1 AND nombre=$2', [ap, nom]);
      P(`${que}: se creó una sola ficha`, filas.length === 1 && filas[0].telefono.replace(/\D/g, '').endsWith(tel.replace(/\D/g, '').slice(1)), filas);
      P(`${que}: no se perdió lo ya escrito`, await box.locator('[name="motivo"]').inputValue() === 'Dolor de muela');
      await box.locator('[name="fecha"]').fill('2031-03-04'); await box.locator('[name="horaInicio"]').fill(movil ? '16:10' : '15:10'); await box.locator('[name="odontologoId"]').selectOption({ index: 1 }).catch(() => {});
      await box.locator('.dova-modal-actions .dova-btn-primary').click(); await box.waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
      const t = await q('SELECT motivo FROM turnos WHERE paciente_id=$1', [filas[0].id]); P(`${que}: el turno quedó a su nombre`, t.length === 1 && t[0].motivo === 'Dolor de muela', t);
      if (!movil) {
        // La misma persona otra vez: se ofrece la ficha que ya existe.
        await p.waitForTimeout(500); await p.click('[data-nuevo-turno]'); await box.locator('[data-buscar-pac]').fill(`xx ${suf}zz`); await box.locator('[data-alta]').click();
        await box.locator('#alta-nombre').fill(nom); await box.locator('#alta-apellido').fill(ap); await box.locator('#alta-tel').fill(tel); await box.locator('#alta-ci').focus();
        const elegir = box.locator('[data-parecido]').first(); await elegir.waitFor({ timeout: 8000 }); P(`${que}: avisa que ya hay una ficha igual`, (await elegir.innerText()) === 'Elegir');
        await elegir.click(); P(`${que}: y se la puede elegir`, await box.locator('[data-pac-id]').inputValue() === String(filas[0].id));
        await box.locator('[data-buscar-pac]').fill(''); await box.locator('[data-buscar-pac]').fill(`${nom} ${ap}`); await box.locator('[data-id]').first().waitFor(); await box.locator('[data-buscar-pac]').press('ArrowDown');
        P(`${que}: con flecha se entra a la lista`, await p.evaluate(() => document.activeElement.hasAttribute('data-id'))); await p.keyboard.press('Enter');
        P(`${que}: Enter elige sin mandar el formulario`, await box.locator('[data-pac-id]').inputValue() === String(filas[0].id) && await box.isVisible());
      }
      P(`${que}: sin errores`, err.length === 0, err); await ctx.close();
    }
  } catch (e) { P(`Se cortó: ${e.message.slice(0, 250)}`, false); } finally {
    await b.close(); await db.query("DELETE FROM turnos WHERE paciente_id IN (SELECT id FROM pacientes WHERE apellido=$1)", [ap]).catch(() => {}); await db.query('UPDATE pacientes SET activo=false WHERE apellido=$1', [ap]); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
