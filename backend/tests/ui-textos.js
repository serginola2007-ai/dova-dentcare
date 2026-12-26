/* global document, window, DovaApp, NodeFilter */
/* Textos: abre cada sección (y sus primeros cuadros de detalle) y busca lo que nadie debería leer: códigos internos (en_proceso), fechas al revés
   (2026-12-26), decimales con punto (92.4 %), null, undefined, «de el». Uso: como ui-barrido.js; ROLES, SLUG, ABRIR=0 para no abrir cuadros. */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Pool } = require('pg');
const U = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque'; const PREFIJO = process.env.PREFIJO || 'm_'; const CLAVE = process.env.CLAVE || 'admin'; const ABRIR = process.env.ABRIR !== '0';
const REGLAS = [['código interno', '(?<![\\w@./#=-])[a-záéíóúñ]{2,}(_[a-záéíóúñ0-9]+)+(?![\\w@.])'], ['fecha al revés', '\\b(19|20)\\d\\d-\\d\\d-\\d\\d\\b'], ['decimal con punto', '\\b\\d+\\.\\d{1,2}\\s?(%|h\\b|horas|puntos|de 5|kg|ml)'], ['dato vacío', '\\b(null|undefined|NaN|Invalid Date|\\[object)'], ['mal unido', '\\b(de el|a el) [a-záéíóúñ]'], ['inglés', '\\b(true|false|error 5\\d\\d|loading|submit|cancelled|pending)\\b']];
(async () => {
  const db = new Pool({ connectionString: process.env.DATABASE_URL }); const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); const vistos = new Map(); let n = 0;
  for (const r of (process.env.ROLES || 'admin,odontologo').split(',')) {
    await db.query('DELETE FROM login_intentos'); const p = await (await b.newContext({ viewport: { width: 1366, height: 800 } })).newPage(); p.on('dialog', (d) => d.dismiss().catch(() => {}));
    await p.goto(`${U}/mecanico/index.html?clinica=${SLUG}`); await p.fill('#login-username', PREFIJO + r); await p.fill('#login-password', CLAVE); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2500);
    const rutas = await p.evaluate(() => [...new Set([...document.querySelectorAll('#menu-root [data-ruta]')].map((e) => JSON.stringify([e.dataset.ruta, e.dataset.sub || ''])))].map((x) => JSON.parse(x)));
    await p.goto(`${U}/mecanico/index.html?ventana=1#configuracion`); await p.waitForTimeout(1000);
    const mirar = async (donde) => { n += 1; const l = await p.evaluate((reglas) => {
      const out = []; const re = reglas.map(([k, x]) => [k, new RegExp(x, 'i')]); const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const e = w.currentNode.parentElement; const t = w.currentNode.textContent; if (!t.trim() || !e || /SCRIPT|STYLE|CODE|PRE/.test(e.tagName) || (e.tagName !== 'OPTION' && !e.getClientRects().length) || e.closest('[data-sin-revisar]')) continue; for (const [k, x] of re) { const m = t.match(x); if (m) out.push([k, m[0], t.trim().slice(0, 110)]); } }
      for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) { const t = e.getAttribute(a) || ''; if (!e.getClientRects().length) continue; for (const [k, x] of re) { const m = t.match(x); if (m) out.push([k, m[0], `${a}: ${t.slice(0, 100)}`]); } }
      return out; }, REGLAS); for (const [k, m, t] of l) { const c = `${k}|${m}|${donde.split(' > ')[0]}`; if (!vistos.has(c)) { vistos.set(c, 1); console.log(`MAL  ${r} ${donde} · ${k}: «${t}»`); } } };
    for (const [q, s] of rutas) {
      const abrir = () => p.evaluate(([a, c]) => { window.DovaSubPendiente = c || undefined; return DovaApp.navegar(a); }, [q, s]).catch(() => {}); await abrir(); await p.waitForTimeout(700); const donde = q + (s ? `/${s}` : ''); await mirar(donde); if (!ABRIR) continue;
      // Un cuadro de cada tipo de acción que solo muestra o abre un formulario (nunca guarda nada).
      const textos = await p.evaluate(() => [...new Set([...document.querySelectorAll('.dova-main button, .dova-main a[data-ver-pres]')].filter((e) => e.getClientRects().length && !e.disabled && !e.closest('form') && !e.closest('[data-subs] > .dova-subtabs, .dova-tabs')).map((e) => e.textContent.trim()))].filter((t) => /^(Ver|Editar|Detalle|Historial|\+ |Nuev|Lotes|Abrir|Cuotas|Gestionar|Corregir|Asignar|Reglas|Movimientos|Qué|Cómo)/.test(t) && !/imprimir|pdf|excel|csv/i.test(t)).slice(0, 7));
      for (const t of textos) { const ok = await p.evaluate((x) => { const e = [...document.querySelectorAll('.dova-main button, .dova-main a')].find((y) => y.textContent.trim() === x && y.getClientRects().length); if (e) e.click(); return !!e; }, t); if (!ok) continue; await p.waitForTimeout(550); await mirar(`${donde} > ${t}`); await abrir(); await p.evaluate(() => document.querySelectorAll('.dova-modal-fondo, .dova-modal-overlay, dialog[open]').forEach((e) => e.remove())); await p.waitForTimeout(450); }
    }
    // Fichas de los dos pacientes con más movimiento, pestaña por pestaña (también las de adentro).
    const pacs = (await db.query("SELECT t.paciente_id id FROM turnos t JOIN clinicas c ON c.id=t.clinica_id JOIN pacientes p ON p.id=t.paciente_id AND p.activo WHERE c.slug=$1 GROUP BY 1 ORDER BY (SELECT count(*) FROM planes_tratamiento x WHERE x.paciente_id=t.paciente_id) + (SELECT count(*) FROM presupuestos x WHERE x.paciente_id=t.paciente_id) + (SELECT count(*) FROM historia_clinica x WHERE x.paciente_id=t.paciente_id) DESC LIMIT 2", [SLUG])).rows;
    for (const { id } of pacs) {
      await p.evaluate((i) => DovaApp.navegar('paciente', i), id).catch(() => {}); await p.waitForTimeout(1500); const tabs = await p.evaluate(() => [...document.querySelectorAll('#ficha-tabs [data-tab]')].map((e) => e.dataset.tab));
      for (const t of tabs) { await p.evaluate((x) => document.querySelector(`#ficha-tabs [data-tab="${x}"]`).click(), t); await p.waitForTimeout(800); await mirar(`ficha ${id}/${t}`); const subs = await p.evaluate(() => [...document.querySelectorAll('.dova-main [data-subtab]')].filter((e) => e.getClientRects().length).map((e) => e.dataset.subtab)); for (const u of subs) { await p.evaluate((x) => { const e = [...document.querySelectorAll(`.dova-main [data-subtab="${x}"]`)].find((y) => y.getClientRects().length); if (e) e.click(); }, u); await p.waitForTimeout(500); await mirar(`ficha ${id}/${t}/${u}`); } }
    }
    await p.context().close();
  }
  console.log(`${n} vistas, ${vistos.size} textos para corregir`); await b.close(); await db.end(); process.exit(vistos.size || !n ? 1 : 0);
})();
