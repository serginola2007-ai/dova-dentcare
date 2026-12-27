/* global window */
// Se corta internet en plena consulta: avisa donde se está escribiendo, reintenta solo, no duplica y no deja perder el texto al cerrar.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q = async (s, p) => (await db.query(s, p)).rows;
(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); let pac; let odo;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    odo = (await q("INSERT INTO odontologos (clinica_id, nombre, matricula) VALUES (1,$1,$2) RETURNING id", [`Dr. Corte ${suf}`, `C${suf}`]))[0].id;
    pac = (await q("INSERT INTO pacientes (clinica_id, nombre, apellido) VALUES (1,'Corte',$1) RETURNING id", [`C${suf}`]))[0].id;
    const turno = (await q("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, motivo, estado) VALUES (1,$1,$2,(now() AT TIME ZONE 'America/Asuncion')::date,'07:10','Control','confirmado') RETURNING id", [pac, odo]))[0].id;
    const ctx = await b.newContext({ viewport: { width: 1280, height: 640 } }); const p = await ctx.newPage(); const err = []; p.on('pageerror', (e) => err.push(e.message));
    await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
    await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(700);
    await p.evaluate((x) => window.DovaApp.navegar('consulta', x), `${pac}/t${turno}`);
    const v = p.frameLocator('.dova-ventana iframe').last(); await v.locator('[name="evolucion"]').waitFor({ timeout: 15000 });
    const borradores = () => q('SELECT id, evolucion, anamnesis FROM historia_clinica WHERE paciente_id=$1 ORDER BY id', [pac]);
    const hasta = async (fn, ms = 20000) => { const f = Date.now() + ms; while (Date.now() < f) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };

    // 1. El primer guardado llega, pero la respuesta se pierde
    let perdidas = 0; await ctx.route('**/api/historia-clinica', async (r) => { if (r.request().method() !== 'POST' || perdidas >= 1) return r.continue(); perdidas += 1; await r.fetch(); return r.abort(); });
    await v.locator('[name="anamnesis"]').fill('Dolor al frío'); const aviso = v.locator('[data-guardado].error');
    await hasta(async () => (await borradores()).length === 1);
    await v.locator('[name="evolucion"]').fill('Primera nota');
    P('Una respuesta perdida no crea dos consultas', await hasta(async () => { const l = await borradores(); return l.length === 1 && l[0].evolucion === 'Primera nota'; }), await borradores());
    await p.waitForTimeout(1500); P('Sigue habiendo una sola', (await borradores()).length === 1);

    // 2. Sin internet: el aviso se ve abajo y se guarda solo al volver
    await ctx.setOffline(true); await v.locator('[name="indicaciones"]').scrollIntoViewIfNeeded(); await v.locator('[name="evolucion"]').fill('Nota sin internet');
    await aviso.waitFor({ timeout: 10000 }); P('Avisa sin conexión en lenguaje claro', /Sin conexión: lo que escribiste sigue acá/.test(await aviso.innerText()), await aviso.innerText());
    P('El aviso se ve aunque se esté escribiendo abajo', await aviso.evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= e.ownerDocument.defaultView.innerHeight; }));
    // 3. Cerrar la ventana con la X pregunta
    await p.locator('.dova-ventana [data-cerrar]').last().click(); const box = p.locator('.dova-modal-box', { hasText: 'Hay texto sin guardar' }); await box.waitFor({ timeout: 15000 });
    P('Cerrar la ventana pregunta antes de perder el texto', true); await box.locator('[data-no]').click(); P('Cancelar deja la consulta abierta', await v.locator('[name="evolucion"]').inputValue() === 'Nota sin internet');
    await v.locator('[data-salir]').click(); const box2 = v.locator('.dova-modal-box', { hasText: 'Hay texto sin guardar' }); await box2.waitFor({ timeout: 15000 }); P('«Volver a la agenda» también pregunta', true); await box2.locator('[data-no]').click();
    await ctx.setOffline(false);
    P('Al volver internet se guarda solo, sin tocar nada', await hasta(async () => (await borradores())[0].evolucion === 'Nota sin internet'), await borradores());
    await aviso.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}); P('Y el aviso se va', await aviso.count() === 0);
    // 4. Con todo guardado, cierra sin preguntar
    await p.locator('.dova-ventana [data-cerrar]').last().click(); await p.locator('.dova-ventana').waitFor({ state: 'detached', timeout: 8000 }); P('Con todo guardado, cierra sin preguntar', await p.locator('.dova-modal-box').count() === 0);
    P('Sin errores', err.length === 0, err);
  } catch (e) { P(`Se cortó: ${e.message.slice(0, 250)}`, false); } finally {
    await b.close(); if (pac) { await db.query('UPDATE turnos SET fecha = fecha - 400 WHERE paciente_id=$1', [pac]); await db.query('UPDATE pacientes SET activo=false WHERE id=$1', [pac]); } if (odo) await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [odo]); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
