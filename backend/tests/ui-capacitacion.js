/* global document, window, DovaApp, DovaRecorridos */
/* Recorridos guiados con cada rol: cada paso señala algo que existe, nada se guarda y la tarjeta siempre entra en la pantalla. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Pool } = require('pg'); const path = require('path'); const fs = require('fs');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const U = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque'; const DIR = process.env.CAPTURAS || '/tmp'; fs.mkdirSync(DIR, { recursive: true });
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); }; const errs = [];
const ROLES = (process.env.ROLES || 'admin,gerente,odontologo,recepcion,asistente,helpdesk').split(',');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); const propios = "(SELECT u.id FROM usuarios u JOIN clinicas c ON c.id=u.clinica_id WHERE c.slug=$1 AND u.username LIKE 'm\\_%')";
  const cuenta = async () => (await db.query("SELECT (SELECT count(*) FROM turnos)||'-'||(SELECT count(*) FROM pacientes)||'-'||(SELECT count(*) FROM presupuestos)||'-'||(SELECT count(*) FROM caja_movimientos)||'-'||(SELECT count(*) FROM usuarios) AS n")).rows[0].n;
  try {
    await db.query('DELETE FROM login_intentos'); await db.query(`DELETE FROM capacitacion_avance WHERE usuario_id IN ${propios}`, [SLUG]); // El recorrido de la caja señala el arqueo: tiene que estar abierta (cada día empieza cerrada).
    const api = async (r, d, t) => (await fetch(`${U}/api${r}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(d) })).json();
    await api('/caja/abrir', { montoInicial: 100000 }, (await api('/auth/login', { username: 'm_admin', password: process.env.CLAVE || 'admin', clinicaSlug: SLUG })).accessToken);
    const antes = await cuenta();
    for (const rol of ROLES) {
      const cel = rol === 'recepcion'; const p = await (await b.newContext(cel ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 768 } })).newPage(); p.on('pageerror', (x) => errs.push(`${rol}: ${x.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/google|TUNNEL/.test(m.text())) errs.push(`${rol}: ${m.text()}`); });
      await p.goto(`${U}/mecanico/index.html?clinica=${SLUG}`); await p.fill('#login-username', `m_${rol}`); await p.fill('#login-password', process.env.CLAVE || 'admin'); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2300); await p.goto(`${U}/mecanico/index.html?ventana=1#aprender`); await p.waitForSelector('[data-rec]');
      const lista = await p.$$eval('[data-rec]', (l) => l.map((x) => x.dataset.rec)); const mal = []; if (rol === 'admin') await p.screenshot({ path: path.join(DIR, 'aprender.png') });
      for (const id of lista) {
        await p.click(`[data-rec=${id}]`); const correcta = await p.evaluate((x) => DovaRecorridos._L.find((l) => l.id === x).pregunta.correcta, id);
        for (let n = 0; n < 12; n += 1) {
          await p.waitForFunction((k) => { const t = document.querySelector('.dova-rec-tarjeta'); return t && (t.querySelector('[data-op]') || t.textContent.includes(`paso ${k + 1} de`)); }, n, { timeout: 15000 }); await p.waitForTimeout(450); if (await p.locator('.dova-rec-tarjeta [data-op]').count()) break;
          const d = await p.evaluate(() => { const t = document.querySelector('.dova-rec-tarjeta'); const r = t.getBoundingClientRect(); return { titulo: t.querySelector('h3').textContent, sinSenal: /no hay nada para señalar/.test(t.textContent), dentro: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 }; }); if (d.sinSenal || !d.dentro) mal.push({ id, ...d });
          if ((id === 'agenda' && n >= 2) || (id === 'cobrar' && n === 1)) await p.screenshot({ path: path.join(DIR, `rec-${rol}-${id}-${n}.png`) }); await p.click('.dova-rec-tarjeta [data-sig]');
        }
        await p.click(`.dova-rec-tarjeta [data-op="${correcta ? 0 : 1}"]`); if (!/Todavía no/.test(await p.textContent('.dova-rec-tarjeta [data-res]')) || await p.locator('[data-listo]').isVisible()) mal.push({ id, titulo: 'respuesta mala aceptada' });
        await p.click(`.dova-rec-tarjeta [data-op="${correcta}"]`); await p.click('.dova-rec-tarjeta [data-listo]'); await p.waitForSelector('[data-rec]'); await p.waitForTimeout(500);
      }
      P(`${rol}${cel ? ' (celular)' : ''}: ${lista.length} recorridos, cada paso señala algo y entra en la pantalla`, lista.length >= 1 && !mal.length, mal); P(`${rol}: quedan terminados`, /Terminaste todos/.test(await p.textContent('.dova-main')));
      if (rol === 'admin') { await p.click('[data-rec=agenda]'); await p.waitForSelector('.dova-rec-tarjeta [data-sig]'); await p.keyboard.press('Escape'); P('Escape lo cierra', await p.locator('.dova-rec').count() === 0); await p.evaluate(() => { window.DovaSubPendiente = 'equipo'; DovaApp.navegar('aprender'); }); await p.waitForTimeout(1200); P('El equipo', /Dar un turno/.test(await p.textContent('.dova-main'))); }
      await p.context().close();
    }
    const despues = await cuenta(); P('Ningún recorrido guardó nada', antes === despues, { antes, despues }); P('Sin errores de consola', !errs.length, errs);
  } catch (e) { P('error inesperado', false, e.stack); } finally { await db.query(`DELETE FROM capacitacion_avance WHERE usuario_id IN ${propios}`, [SLUG]); await b.close(); await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
})();
