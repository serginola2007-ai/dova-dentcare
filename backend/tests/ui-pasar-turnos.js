/* global window, document, DovaApp */
// «Pasar turnos» en pantalla: Catálogo → Odontólogos → Pasar turnos (vista previa, pasar,
// avisos de WhatsApp y «Desactivar»). Escritorio claro y celular oscuro.
const os = require('os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const desborde = (p) => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
const H = JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [['08:00', '20:00']]])));

(async () => {
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const odos = [];
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const fecha = (await db.query('SELECT (current_date + 12)::text d')).rows[0].d;
    const pac = (await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, telefono, activo) VALUES (1,'Ana',$1,$2,'0981 222 333',true) RETURNING id", [`Pasar UI ${suf}`, `pui-${suf}`])).rows[0].id;
    for (const [ancho, alto, tema] of [[1366, 900, 'claro'], [390, 844, 'oscuro']]) {
      const O = (await db.query('INSERT INTO odontologos (clinica_id, nombre, horarios, activo) VALUES (1,$1,$2::jsonb,true) RETURNING id', [`Dra. Se va UI ${suf}-${ancho}`, H])).rows[0].id;
      const D = (await db.query('INSERT INTO odontologos (clinica_id, nombre, horarios, activo) VALUES (1,$1,$2::jsonb,true) RETURNING id', [`Dr. Recibe UI ${suf}-${ancho}`, H])).rows[0].id;
      odos.push(O, D);
      const T = (await db.query("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, duracion_minutos, estado) VALUES (1,$1,$2,$3,'07:00',30,'reservado') RETURNING id", [pac, O, fecha])).rows[0].id;
      await db.query("UPDATE odontologos SET horarios=$2::jsonb WHERE id=$1", [O, JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [['06:00', '20:00']]])))]);
      await db.query("UPDATE odontologos SET horarios=$2::jsonb WHERE id=$1", [D, JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [['06:00', '20:00']]])))]);
      await db.query('DELETE FROM login_intentos');
      await db.query("UPDATE usuarios SET debe_cambiar_clave=false, tema_preferido=$1 WHERE username='admin' AND clinica_id=1", [tema]);
      const ctx = await b.newContext({ viewport: { width: ancho, height: alto } }); const p = await ctx.newPage();
      const err = []; p.on('pageerror', (x) => err.push(x.message));
      p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4|Failed to load resource/.test(m.text())) err.push(m.text()); });
      await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800); await enVentana(p);
      const tt = `${ancho}px ${tema}`;
      await p.evaluate(() => { window.DovaSubPendiente = 'odo'; return DovaApp.navegar('catalogo'); });
      const fila = p.locator('tr', { hasText: `Dra. Se va UI ${suf}-${ancho}` });
      await fila.waitFor({ timeout: 15000 });
      await fila.locator('button', { hasText: 'Pasar turnos' }).click();
      await p.waitForSelector('.dova-pasar [name=desde]');
      await p.selectOption('.dova-pasar [name=destinoId]', String(D));
      await p.click('.dova-pasar button:has-text("Ver turnos")');
      await p.waitForSelector('[data-t-turno]', { timeout: 10000 });
      P(`${tt}: la vista previa propone al odontólogo libre`, await p.inputValue(`[data-t-turno="${T}"]`) === String(D));
      P(`${tt}: sin desborde en la vista previa`, !(await desborde(p)));
      await p.screenshot({ path: `${DIR}/pasar-previa-${ancho}.png` });
      await p.click('[data-t-aplicar]');
      await p.waitForSelector('[data-t-desactivar]', { timeout: 10000 });
      const odo = (await db.query('SELECT odontologo_id FROM turnos WHERE id=$1', [T])).rows[0].odontologo_id;
      P(`${tt}: el turno pasa al otro odontólogo`, odo === D, odo);
      P(`${tt}: ofrece avisar por WhatsApp`, (await p.locator('.dova-pasar a[href^="https://wa.me/"]').count()) === 1);
      await p.screenshot({ path: `${DIR}/pasar-resultado-${ancho}.png` });
      P(`${tt}: sin desborde en el resultado`, !(await desborde(p)));
      await p.click('[data-t-desactivar]'); await p.waitForTimeout(1200);
      P(`${tt}: «Desactivar» deja inactivo al que se va`, (await db.query('SELECT activo FROM odontologos WHERE id=$1', [O])).rows[0].activo === false);
      P(`${tt}: sin errores de consola`, err.length === 0, err);
      await ctx.close();
    }
  } catch (e) { console.error(e); res.push(false); }
  await db.query("UPDATE turnos SET estado='cancelado' WHERE odontologo_id = ANY($1) AND estado IN ('reservado','confirmado')", [odos]);
  await db.query('UPDATE odontologos SET activo=false WHERE id = ANY($1)', [odos]);
  await db.query("UPDATE usuarios SET tema_preferido='claro' WHERE username='admin' AND clinica_id=1");
  await b.close(); await db.end();
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`);
  process.exit(ok === res.length ? 0 : 1);
})();
