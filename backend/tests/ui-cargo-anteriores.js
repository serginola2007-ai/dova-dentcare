/* global document, window, DovaApp */
// Pantallas (Playwright): Finanzas → Cerrar meses → "Cargar atenciones anteriores" (escritorio y celular).
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana');
const os = require('os');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500';
const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];

(async () => {
  const suf = String(Date.now() % 1000000).padStart(6, '0');
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
  const dia = (n) => new Date(Date.parse(`${hoy}T12:00:00Z`) - n * 864e5).toISOString().slice(0, 10);
  const antes = await q1('SELECT fecha_bloqueo_contable AS f FROM clinicas WHERE id=1');
  await db.query('UPDATE clinicas SET fecha_bloqueo_contable=NULL WHERE id=1');
  const odo = (await q1('SELECT id FROM odontologos WHERE clinica_id=1 AND activo ORDER BY id LIMIT 1')).id;
  const tr = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES (1,$1,180000) RETURNING id", [`UIAnt ${suf}`])).id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  for (const [nombre, vp, k] of [['escritorio', { width: 1366, height: 900 }, 1], ['celular', { width: 390, height: 844 }, 2]]) {
    const pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES (1,$1,'Retro',$2) RETURNING id", [`UI${k}x${suf}`, `6${suf}${k}`])).id;
    const t = (await q1("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES (1,$1,$2,$3,$4::time,$5,'atendido') RETURNING id", [pac, odo, dia(12), `05:1${k}`, tr])).id;
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const ctx = await b.newContext({ viewport: vp }); const p = await ctx.newPage(); const err = [];
    p.on('pageerror', (e) => err.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4/.test(m.text())) err.push(m.text()); });
    await p.goto(`${URL0}/mecanico/index.html?modo=clinica`); await p.fill('#login-username', 'admin'); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
    await p.waitForSelector('#shell-root:not([style*="display: none"])'); await p.waitForTimeout(800); await enVentana(p);
    await p.evaluate(() => DovaApp.navegar('finanzas')); await p.waitForSelector('[data-subtab="cierre"]'); await p.click('[data-subtab="cierre"]');
    await p.waitForSelector('[data-ca-anteriores]', { timeout: 10000 });
    await p.click('[data-ca-anteriores]');
    await p.waitForSelector('[data-ant] [data-ant-cargar]', { timeout: 20000 });
    await p.screenshot({ path: `${DIR}/cargo-anteriores-antes-${nombre}.png` });
    const fila = p.locator('[data-ant] tr', { hasText: `UI${k}x${suf} Retro` });
    P(`[${nombre}] La lista muestra el turno sin cargo`, await fila.count() === 1);
    // Desmarcar todo y elegir solo este
    await p.uncheck('[data-ant-todos]'); await fila.locator('input').check();
    P(`[${nombre}] El botón muestra cuántos y cuánto`, /Cargar 1 \(Gs.\u00a0180\.000\)/.test(await p.textContent('[data-ant-cargar]')), await p.textContent('[data-ant-cargar]'));
    P(`[${nombre}] Sin desborde`, await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) <= 0);
    await p.screenshot({ path: `${DIR}/cargo-anteriores-${nombre}.png` });
    await p.click('[data-ant-cargar]');
    await p.waitForTimeout(2500);
    P(`[${nombre}] Se cargó solo el elegido`, (await q1("SELECT count(*)::int n FROM ajustes_cuenta WHERE turno_id=$1 AND tipo='atencion'", [t])).n === 1);
    P(`[${nombre}] Y desaparece de la lista`, await p.locator('[data-ant] tr', { hasText: `UI${k}x${suf} Retro` }).count() === 0);
    P(`[${nombre}] Sin errores de consola`, err.length === 0, err);
    await ctx.close();
  }
  await b.close();
  await db.query('UPDATE clinicas SET fecha_bloqueo_contable=$1 WHERE id=1', [antes.f]);
  await db.end();
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`); process.exit(ok === res.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
