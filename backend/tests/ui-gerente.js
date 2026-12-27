/* global window, document, DovaApp */
// Gerente en pantalla: Inicio con «La clínica» / «Mi día», menú completo sin Plataforma y la nota
// del alta de usuario. Escritorio claro y celular oscuro. Usa la clínica simulada (DOVA_SLUG).
const os = require('os'); const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { enVentana } = require('./ayuda-ventana'); const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL0 = process.env.DOVA_URL || 'http://localhost:4500'; const DIR = process.env.CAPTURAS || os.tmpdir(); const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
(async () => {
  const cid = Number(process.env.DOVA_CLINICA_ID || 37); const slug = (await db.query('SELECT slug FROM clinicas WHERE id=$1', [cid])).rows[0].slug;
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const user = `ger${suf}`;
  const hash = (await db.query("SELECT password_hash h FROM usuarios WHERE username='admin' AND clinica_id=1")).rows[0].h;
  const odo = (await db.query('INSERT INTO odontologos (clinica_id,nombre,activo) VALUES ($1,$2,true) RETURNING id', [cid, `Dra. Gerente ${suf}`])).rows[0].id;
  const uid = (await db.query("INSERT INTO usuarios (clinica_id,username,password_hash,nombre,rol_id,odontologo_id,activo,debe_cambiar_clave) SELECT $1,$2,$3,'Dra. Laura Gerente',id,$4,true,false FROM roles WHERE clinica_id=$1 AND codigo='gerente' RETURNING id", [cid, user, hash, odo])).rows[0].id;
  const b = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  try {
    for (const [w, h, tema] of [[1366, 900, 'claro'], [390, 844, 'oscuro']]) {
      await db.query('DELETE FROM login_intentos'); await db.query('UPDATE usuarios SET tema_preferido=$2 WHERE id=$1', [uid, tema]);
      const ctx = await b.newContext({ viewport: { width: w, height: h } }); const p = await ctx.newPage(); const err = [];
      p.on('pageerror', (x) => err.push(x.message)); p.on('console', (m) => { if (m.type() === 'error' && !/TUNNEL|google|status of 4|Failed to load resource/.test(m.text())) err.push(m.text()); });
      const t = `${w}px ${tema}`; const des = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      await p.goto(`${URL0}/mecanico/index.html?clinica=${slug}`); await p.fill('#login-username', user); await p.fill('#login-password', 'admin'); await p.click('#form-login button[type=submit]');
      await p.waitForSelector('[data-inicio-vista]', { timeout: 20000 }); await p.waitForTimeout(1500);
      P(`${t}: arranca viendo toda la clínica`, await p.locator('[data-para-atender]').count() === 1 && await p.locator('[data-mi-dia]').count() === 0);
      P(`${t}: Inicio no es el panel de DOVA`, !(await p.evaluate(() => document.body.classList.contains('modo-panel'))));
      P(`${t}: sin desborde en Inicio`, !(await des())); await p.screenshot({ path: `${DIR}/gerente-inicio-${w}.png` });
      await p.click('[data-inicio-vista=midia]'); await p.waitForSelector('[data-mi-dia]', { timeout: 10000 }); await p.waitForTimeout(800);
      P(`${t}: «Mi día» muestra su agenda y sus pendientes`, await p.locator('.dova-mis-pendientes').count() === 1);
      P(`${t}: sin desborde en Mi día`, !(await des()));
      await p.click('[data-inicio-vista=clinica]'); await p.waitForSelector('[data-para-atender]', { timeout: 10000 });
      const rutas = await p.evaluate(() => [...document.querySelectorAll('#menu-root [data-ruta]')].map((x) => x.dataset.ruta));
      P(`${t}: el menú tiene lo administrativo y lo clínico, sin Plataforma`, ['agenda', 'pacientes', 'finanzas', 'facturacion', 'inventario'].every((r) => rutas.includes(r)) && !rutas.includes('plataforma'), rutas);
      await enVentana(p); await p.evaluate(() => DovaApp.navegar('usuarios')); await p.waitForSelector('#btn-nuevo-usuario', { timeout: 15000 }); await p.click('#btn-nuevo-usuario'); await p.waitForSelector('#nu-rol');
      await p.selectOption('#nu-rol', { label: 'Gerente' });
      P(`${t}: al elegir Gerente explica qué puede hacer`, await p.isVisible('[data-nota-gerente]')); await p.screenshot({ path: `${DIR}/gerente-alta-${w}.png` });
      P(`${t}: sin errores de consola`, !err.length, err); await ctx.close();
    }
    // El odontólogo común sigue viendo solo su día, sin selector.
    await db.query('DELETE FROM login_intentos');
    await db.query("UPDATE usuarios SET rol_id=(SELECT id FROM roles WHERE clinica_id=$2 AND codigo='odontologo') WHERE id=$1", [uid, cid]);
    const c2 = await b.newContext({ viewport: { width: 1366, height: 900 } }); const p2 = await c2.newPage();
    await p2.goto(`${URL0}/mecanico/index.html?clinica=${slug}`); await p2.fill('#login-username', user); await p2.fill('#login-password', 'admin'); await p2.click('#form-login button[type=submit]');
    await p2.waitForSelector('[data-mi-dia]', { timeout: 20000 });
    P('el odontólogo común ve su día, sin el selector', await p2.locator('[data-inicio-vista]').count() === 0);
  } catch (e) { console.error(e); res.push(false); }
  await db.query('UPDATE usuarios SET activo=false WHERE id=$1', [uid]); await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [odo]);
  await b.close(); await db.end(); const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`); process.exit(ok === res.length ? 0 : 1);
})();
