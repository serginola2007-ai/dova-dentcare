/* Primer día de una clínica nueva, como lo haría la clínica piloto: alta desde el panel, primer ingreso, lista sugerida de
   tratamientos, odontólogo, sillón, usuario de recepción y, con recepción, caja, paciente, turno, atendido, cobro y cierre.
   En pantalla de notebook (1280×640): ningún cuadro puede dejar sus botones fuera de la vista.
   Uso: DOVA_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH, DATABASE_URL (la clínica queda suspendida al final), PROVEEDOR/CLAVE_PROVEEDOR. */
/* global DovaApp, document, window */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const URL = process.env.DOVA_URL || 'http://localhost:4500';
let ok = 0; let mal = 0; const t = (n, c, x = '') => { c ? ok++ : mal++; console.log(`${c ? 'OK ' : 'MAL'} ${n}${c ? '' : ` ${x}`}`); };
(async () => {
  await db.query('DELETE FROM login_intentos'); const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); const err = []; let slug = '';
  const abrir = async (codigo, u, c, nueva) => {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 640 }, locale: 'es-PY', timezoneId: 'America/Asuncion' })).newPage(); p.setDefaultTimeout(9000);
    await p.addInitScript(() => { window.print = () => {}; });
    p.on('pageerror', (e) => err.push(e.message)); p.on('response', (r) => { if (r.status() >= 400 && r.url().includes('/api/')) err.push(`${u} ${r.status()} ${r.request().method()} ${r.url().split('/api')[1]}`); });
    await p.goto(`${URL}/mecanico/?clinica=${codigo}`); await p.fill('#login-username', u); await p.fill('#login-password', c); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2500);
    if (nueva) { for (const i of await p.locator('#form-cambio-clave input[type=password]').all()) await i.fill(nueva); await p.click('#form-cambio-clave button[type=submit]'); await p.waitForTimeout(2300); }
    p.ver = async (ruta, par, sub) => { await p.goto(`${URL}/mecanico/index.html?ventana=1#configuracion`); await p.waitForTimeout(1200); await p.evaluate(([r, x, s]) => { window.DovaSubPendiente = s || null; return DovaApp.navegar(r, x || undefined); }, [ruta, par, sub]); await p.waitForTimeout(1200); };
    p.cuadro = async (n) => { await p.waitForTimeout(700); const v = await p.evaluate(() => { const m = [...document.querySelectorAll('.dova-modal-box')].pop(); const x = [...m.querySelectorAll('.dova-modal-actions > *')].pop().getBoundingClientRect(); return m.getBoundingClientRect().top >= 0 && x.bottom <= window.innerHeight + 1; }); t(`cuadro «${n}»: título y botones a la vista`, v); };
    p.guardar = async () => { await p.locator('.dova-modal-box button.dova-btn-primary').last().click(); await p.waitForTimeout(1400); };
    return p;
  };
  try {
    const d = await abrir('dova', process.env.PROVEEDOR || 'admin', process.env.CLAVE_PROVEEDOR || 'admin'); await d.waitForTimeout(1200);
    const f = d.frames().find((x) => /ventana=1/.test(x.url())) || d.mainFrame(); await f.locator('button:has-text("Nueva clínica")').first().click(); await d.waitForTimeout(600);
    await f.locator('#pl-nombre').pressSequentially(`Primer Día Ñandutí ${String(Date.now()).slice(-7)}`); await f.selectOption('#pl-plan', 'completo'); slug = await f.inputValue('#pl-slug');
    t('el código sale del nombre, sin tildes ni ñ', /^primer-dia-nanduti-\d{7}$/.test(slug), slug); t('la mensualidad sale del plan', await f.inputValue('#pl-mens') === '450000');
    await f.locator('.dova-modal-box button[type=submit]').click(); await d.waitForTimeout(1800); const datos = await f.innerText('.dova-plat-clave');
    t('muestra el enlace de ingreso listo', datos.includes(`/mecanico/?clinica=${slug}`), datos);
    const c = (await db.query('SELECT prueba_hasta > now() + interval \'50 days\' AS prueba FROM clinicas WHERE slug=$1', [slug])).rows[0]; t('queda con dos meses de prueba', c && c.prueba);
    const a = await abrir(slug, 'admin', datos.match(/Dova-[\w-]+/)[0], 'Primer.2027x');
    t('Inicio muestra la puesta en marcha', /Puesta en marcha: 0 de/.test(await a.innerText('.dova-main')));
    await a.ver('catalogo', null, 'trat'); await a.click('button:has-text("Lista sugerida")'); await a.cuadro('Lista sugerida');
    await a.locator('[data-nombre^="Limpieza"] [data-precio]').pressSequentially('200000'); await a.locator('[data-nombre="Extracción simple"] [data-precio]').pressSequentially('250000'); await a.guardar();
    t('carga solo los que tienen precio', await a.locator('.dova-tabla tbody tr').count() === 2);
    await a.click('button:has-text("Lista sugerida")'); await a.waitForTimeout(700); t('no vuelve a ofrecer los ya cargados', await a.locator('[data-nombre="Extracción simple"]').count() === 0); await a.click('.dova-modal-box [data-cerrar-modal]');
    await a.ver('catalogo', null, 'odo'); await a.click('button:has-text("+ Nuevo odontólogo")'); await a.cuadro('Odontólogo'); await a.fill('.dova-modal-box [name=nombre]', 'Dra. Analía Vera'); await a.guardar();
    await a.ver('operaciones', null, 'agendacfg'); await a.locator('button:has-text("+ Nuevo")').first().click(); await a.waitForTimeout(400); await a.fill('.dova-modal-box [name=nombre]', 'Sillón 1'); await a.guardar();
    await a.ver('usuarios'); await a.click('#btn-nuevo-usuario'); await a.cuadro('Nuevo usuario'); t('el rol no viene elegido', await a.inputValue('#nu-rol') === '');
    await a.fill('#nu-nombre', 'Rosa Ayala'); await a.fill('#nu-username', 'rosa'); await a.fill('#nu-password', 'Temporal.88x'); await a.selectOption('#nu-rol', { label: 'Recepción' }); await a.guardar();
    const r = await abrir(slug, 'rosa', 'Temporal.88x', 'Recepcion.27x');
    await r.ver('caja'); await r.fill('[name=montoInicial]', '200000'); await r.click('[data-abrir] button'); await r.waitForTimeout(1200);
    await r.ver('pacientes'); await r.click('button:has-text("+ Nuevo paciente")'); await r.cuadro('Nuevo paciente'); const i = r.locator('.dova-modal-box input'); for (const [k, v] of ['Marta', 'Ocampos', '4123987', '0981222333'].entries()) await i.nth(k).fill(v); await r.guardar();
    await r.ver('agenda'); await r.click('button:has-text("+ Nuevo turno")'); await r.cuadro('Nuevo turno'); const m = r.locator('.dova-modal-box');
    await m.locator('input').first().pressSequentially('Ocam', { delay: 60 }); await m.locator('text=Marta').first().click(); await m.locator('input[type=date]').fill(await r.evaluate(() => window.DovaExt.hoy())); await m.locator('input[type=time]').fill(await r.evaluate(() => new Date().toTimeString().slice(0, 5)));
    for (const s of await m.locator('select').all()) { const o = (await s.innerText()).split('\n').map((x) => x.trim()).find((x) => /^Limpieza/.test(x)); if (o) await s.selectOption({ label: o }); }
    await r.guardar(); await r.click('[data-vista=dia]'); await r.waitForTimeout(900); await r.locator('[data-turno]').first().click(); await r.cuadro('Detalle del turno');
    t('los botones del turno no se enciman', await r.evaluate(() => { const l = [...document.querySelectorAll('.dova-cal-acciones > *')].map((x) => [x.scrollWidth, x.clientWidth]); return l.every(([s, w]) => s <= w + 1); }));
    await r.locator('.dova-modal-box button:has-text("Atendido")').click(); await r.waitForTimeout(1400);
    const pid = (await db.query("SELECT p.id FROM pacientes p JOIN clinicas c ON c.id=p.clinica_id WHERE c.slug=$1 AND p.ci='4123987'", [slug])).rows[0].id;
    await r.ver('paciente', pid); await r.locator('#ficha-tabs button:has-text("Pagos")').click(); await r.waitForTimeout(700); await r.click('button:has-text("+ Registrar cobro")'); await r.cuadro('Registrar cobro');
    t('el cobro propone lo que debe', await r.inputValue('.dova-modal-box [name=monto]') === '200000'); await r.guardar(); await r.waitForTimeout(900);
    await r.ver('caja'); t('el cobro entró en la caja', /400\.000/.test(await r.innerText('.dova-main'))); await r.click('button:has-text("Cerrar caja")'); await r.waitForTimeout(500); await r.locator('.dova-modal-box input').first().fill('400000'); await r.guardar();
    t('la caja cierra sin diferencia', /caja está cerrada/i.test(await r.innerText('.dova-main')));
    t('sin errores en todo el recorrido', err.length === 0, err.join(' | '));
  } catch (e) { t('recorrido completo', false, e.message.split('\n')[0]); }
  if (slug) await db.query("UPDATE clinicas SET activa=false, suspendida_motivo='Clínica de prueba automática' WHERE slug=$1", [slug]);
  console.log(`\n${ok}/${ok + mal}`); await b.close(); await db.end(); process.exit(mal ? 1 : 0);
})();
