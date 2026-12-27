/* global document, window */
// Inicio: llegó → pasó al sillón → terminó → cobrar, sin entrar a la agenda. Computadora y celular.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const pacs = []; let odo; let trat;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    odo = (await q1("INSERT INTO odontologos (clinica_id, nombre, matricula) VALUES (1,$1,$2) RETURNING id", [`Dra. Inicio ${suf}`, `I${suf}`])).id;
    trat = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES (1,$1,95000) RETURNING id", [`Inicio ${suf}`])).id;
    // Los turnos de hoy de otras pruebas pueden llenar la lista (muestra 10): se corren a otro día.
    await db.query("UPDATE turnos SET fecha = fecha - 400 WHERE clinica_id=1 AND fecha=(now() AT TIME ZONE 'America/Asuncion')::date");
    for (const [que, vp] of [['computadora', { width: 1280, height: 640 }], ['celular', { width: 390, height: 844 }]]) {
      const ap = `${que === 'celular' ? 'Cel' : 'Pc'}${suf}`; const pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido) VALUES (1,'Rita',$1) RETURNING id", [ap])).id; pacs.push(pac);
      const turno = (await q1("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES (1,$1,$2,(now() AT TIME ZONE 'America/Asuncion')::date,$3,$4,'confirmado') RETURNING id", [pac, odo, que === 'celular' ? '11:00' : '10:00', trat])).id;
      const movil = que === 'celular'; const ctx = await b.newContext({ viewport: vp, isMobile: movil, hasTouch: movil }); const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to (load resource|fetch)/.test(m.text())) err.push(m.text()); });
      await p.route('**/facturacion/*/pdf*', (r) => r.abort());
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      const fila = p.locator('.dova-hoy-lista > li', { hasText: ap }); await fila.waitFor({ timeout: 15000 });
      P(`${que}: la fila entra en la pantalla`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && [...document.querySelectorAll('.dova-hoy-paso')].every((x) => x.getBoundingClientRect().right <= window.innerWidth)));
      const tocar = async (texto, sigue) => { const bt = fila.locator('[data-hoy-paso]'); P(`${que}: ofrece «${texto}»`, (await bt.innerText()) === texto, await bt.innerText()); await bt.click(); await fila.filter({ hasText: sigue }).waitFor({ timeout: 8000 }); };
      await tocar('Llegó', 'En espera desde'); await tocar('Pasó al sillón', 'En consulta desde'); await tocar('Terminó', 'Debe Gs.');
      const t = await q1('SELECT estado, llegada_en, en_sillon_en, finalizado_en FROM turnos WHERE id=$1', [turno]); P(`${que}: el turno quedó atendido y con sus horas`, t.estado === 'atendido' && t.llegada_en && t.en_sillon_en && t.finalizado_en, t);
      P(`${que}: dice cuánto debe`, /95\.000/.test(await fila.innerText()), await fila.innerText());
      await fila.locator('[data-hoy-paso]').click(); const monto = p.locator('.dova-modal-box [name="monto"]'); await monto.waitFor({ timeout: 8000 }); P(`${que}: «Cobrar» trae el monto`, (await monto.inputValue()) === '95000', await monto.inputValue());
      await p.locator('.dova-modal-actions .dova-btn-primary').click(); await p.locator('.dova-modal-box').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
      await p.waitForFunction((x) => { const li = [...document.querySelectorAll('.dova-hoy-lista > li')].find((l) => l.textContent.includes(x)); return li && !li.querySelector('[data-hoy-paso]'); }, ap, { timeout: 10000 }).catch(() => {});
      P(`${que}: cobrado, ya no pide nada`, await fila.locator('[data-hoy-paso]').count() === 0 && Number((await q1("SELECT COALESCE(sum(monto),0) AS m FROM pagos WHERE paciente_id=$1 AND estado='pagado'", [pac])).m) === 95000, await fila.innerText());
      P(`${que}: sin errores`, err.length === 0, err); await ctx.close();
    }
  } catch (e) { P(`Se cortó: ${e.message.slice(0, 250)}`, false); } finally {
    await b.close(); await db.query("UPDATE turnos SET fecha = fecha - 400 WHERE paciente_id = ANY($1::int[])", [pacs]); await db.query('UPDATE pacientes SET activo=false WHERE id = ANY($1::int[])', [pacs]); if (odo) await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [odo]); if (trat) await db.query('UPDATE tratamientos SET activo=false WHERE id=$1', [trat]); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
