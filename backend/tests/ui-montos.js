/* global document */
// Campos de plata: se escriba o se pegue como se escriba en Paraguay, se guarda el monto correcto.
//   DOVA_URL=… DATABASE_URL=… PLAYWRIGHT_MODULE=… node tests/ui-montos.js
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4000';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : JSON.stringify(d)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0');
  const pid = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES (1,'Uma',$1,$2) RETURNING id", [`UiMonto${suf}`, `UM${suf}`])).id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, locale: 'es-PY', permissions: ['clipboard-read', 'clipboard-write'] }); const p = await ctx.newPage();
    await ctx.route(/facturacion\/\d+\/pdf/, (r) => r.abort()); /* el Chrome sin pantalla se cae al imprimir un PDF */ const err = []; p.on('pageerror', (e) => err.push(e.message));
    await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
    await p.waitForSelector('#shell-root:not([style*="display: none"])', { timeout: 15000 }); await p.waitForTimeout(800);

    // El campo solo
    await p.evaluate(() => {
      const d = document.createElement('form'); d.id = 'zz'; d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff';
      d.innerHTML = '<div><input id="za" type="number" step="1" data-monto></div><div><input id="zm" type="number" step="0.01" data-monto="mixto"></div><div><input id="zn" type="number" step="0.1"></div>';
      document.body.appendChild(d);
    });
    const escribir = async (id, t) => { await p.fill(id, ''); await p.click(id); await p.keyboard.type(t); await p.locator(id).blur(); return p.inputValue(id); };
    const pegar = async (id, t) => { await p.fill(id, ''); await p.click(id); await p.evaluate((x) => navigator.clipboard.writeText(x), t); await p.keyboard.press('Control+V'); return p.inputValue(id); };
    for (const [t, v] of [['150.000', '150000'], ['1.500.000', '1500000'], ['12.500', '12500'], ['150,000', '150000'], ['150000', '150000'], ['-50.000', '-50000']]) { const r = await escribir('#za', t); P(`escribir ${t} vale ${v}`, r === v, r); }
    for (const [t, v] of [['Gs. 1.500.000', '1500000'], ['1.500.000,00', '1500000'], ['Gs.\u00a0250.000', '250000'], ['₲ 90.000', '90000'], ['150000.00', '150000'], ['1,250,000', '1250000']]) { const r = await pegar('#za', t); P(`pegar ${t} vale ${v}`, r === v, r); }
    P('debajo se lee el monto', (await p.textContent('#zz .dova-monto-leido')).replace(/\s/g, ' ') === 'Gs. 1.250.000', await p.textContent('#zz .dova-monto-leido'));
    P('monto o porcentaje: 150.000 es un monto', (await escribir('#zm', '150.000')) === '150000', await p.inputValue('#zm'));
    P('monto o porcentaje: 12.5 sigue siendo 12,5 %', (await escribir('#zm', '12.5')) === '12.5', await p.inputValue('#zm'));
    P('lo que no es plata no cambia (36.6 °C)', (await escribir('#zn', '36.6')) === '36.6', await p.inputValue('#zn'));
    await escribir('#za', '150.000'); await p.click('#za'); await p.mouse.wheel(0, 300); await p.waitForTimeout(150);
    P('la rueda del mouse no cambia el monto', (await p.inputValue('#za')) === '150000', await p.inputValue('#za'));
    await p.evaluate(() => document.getElementById('zz').remove());

    // De punta a punta: un cobro y un presupuesto
    await p.goto(`${URL0}/mecanico/index.html?ventana=1#paciente/${pid}`); await p.waitForSelector('#ficha-tabs', { timeout: 15000 });
    await p.locator('#ficha-tabs [data-tab="administrativo"]').click();
    await p.locator('button', { hasText: /(cobro|pago|Cobrar)/i }).filter({ visible: true }).first().waitFor({ timeout: 10000 });
    await p.locator('button', { hasText: /^\+? ?(Registrar|Nuevo) (cobro|pago)$/i }).filter({ visible: true }).first().click();
    const campo = p.locator('#modal-root input[name=monto]'); await campo.waitFor(); await campo.fill(''); await campo.click(); await p.keyboard.type('150.000');
    P('en el cobro se lee Gs. 150.000 antes de guardar', /150\.000/.test(await p.locator('#modal-root .dova-monto-leido').first().innerText()), '');
    if (process.env.CAPTURAS) await p.screenshot({ path: `${process.env.CAPTURAS}/monto-cobro.png` });
    await p.keyboard.press('Enter'); await p.waitForTimeout(1500);
    const pg = await q1('SELECT monto FROM pagos WHERE paciente_id=$1 ORDER BY id DESC LIMIT 1', [pid]);
    P('cobrar escribiendo 150.000 guarda Gs. 150.000', pg && Number(pg.monto) === 150000, pg || await p.locator('#modal-root').innerText());

    // Teléfono incompleto: avisa sin frenar
    await p.goto(`${URL0}/mecanico/index.html?ventana=1#pacientes`); await p.reload(); await p.click('#btn-nuevo-paciente'); await p.fill('#np-telefono', '0981 12345'); await p.locator('#np-telefono').blur();
    P('teléfono incompleto: avisa', /10 cifras/.test(await p.locator('.dova-aviso-tel').innerText())); await p.fill('#np-telefono', '0981 123 456'); await p.locator('#np-telefono').blur();
    P('al corregirlo, el aviso se va', !(await p.locator('.dova-aviso-tel').isVisible()));

    // Todas las pantallas: ningún campo de plata puede quedar sin marcar
    const fs = require('fs'); const path = require('path'); const raiz = path.join(__dirname, '../../frontend/app'); const sueltos = [];
    for (const d of ['components', 'pages']) for (const f of fs.readdirSync(path.join(raiz, d))) {
      fs.readFileSync(path.join(raiz, d, f), 'utf8').split('\n').forEach((l, i) => {
        for (const m of l.match(/<input\b[^<]*?type="number"[^<]*/g) || []) if (/precio|monto|mens\b|importe|data-pr\b|\(Gs/i.test(m) && !m.includes('data-monto')) sueltos.push(`${f}:${i + 1}`);
      });
    }
    P('no hay campos de plata sin marcar', sueltos.length === 0, sueltos);
    P('sin errores', err.length === 0, err);
  } catch (e) { P('error inesperado', false, e.stack || e.message); } finally {
    await b.close(); await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
