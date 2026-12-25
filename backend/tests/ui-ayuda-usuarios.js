/* global DOVA, DovaApp */
/* Pantallas: pedido de ayuda (ver, tomar, responder, resolver), nueva contraseña de un usuario y manuales por rol.
   Uso: DOVA_URL, DATABASE_URL, PLAYWRIGHT_MODULE, CHROMIUM_PATH, SLUG, USUARIO (gerente), CLAVE, USUARIO_SOPORTE, USUARIO_CAMBIO (se le cambia la clave). */
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); const { Client } = require('pg');
const URL = process.env.DOVA_URL || 'http://localhost:4500'; const SLUG = process.env.SLUG || 'san-roque'; const CLAVE = process.env.CLAVE || 'admin';
let ok = 0; let mal = 0; const t = (n, c, x = '') => { c ? ok++ : mal++; console.log(`${c ? 'OK ' : 'MAL'} ${n}${c ? '' : ` ${x}`}`); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }); const errores = [];
  const entrar = async (u, clave = CLAVE) => {
    const p = await (await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'es-PY' })).newPage(); p.on('pageerror', (e) => errores.push(e.message));
    await p.goto(`${URL}/mecanico/index.html?clinica=${SLUG}`); await p.fill('#login-username', u); await p.fill('#login-password', clave); await p.click('#form-login button[type=submit]'); await p.waitForTimeout(2500); return p;
  };
  const ir = async (p, r, x) => { await p.goto(`${URL}/mecanico/index.html?ventana=1#configuracion`); await p.waitForTimeout(1500); await p.evaluate(([a, c]) => DovaApp.navegar(a, c), [r, x]); await p.waitForTimeout(1200); };
  const caja = (p) => p.locator('.dova-modal-box').last();
  const titulo = `Prueba ${Date.now()}`;
  const g = await entrar(process.env.USUARIO || 'm_gerente'); await ir(g, 'helpdesk');
  const id = await g.evaluate(async (x) => (await DOVA.post('/helpdesk', { titulo: x, categoria: 'error', descripcion: '<b>Detalle</b> del problema' })).id, titulo);
  const s = await entrar(process.env.USUARIO_SOPORTE || 'm_helpdesk'); await ir(s, 'helpdesk');
  t('soporte ve el pedido con quién lo pidió', await s.locator('tr', { hasText: titulo }).locator('text=Ruiz').count() > 0);
  await s.locator('tr', { hasText: titulo }).locator('[data-ver-pedido]').click(); await s.waitForTimeout(700);
  t('el detalle muestra la descripción escapada', (await caja(s).innerText()).includes('<b>Detalle</b>'));
  await s.click('#hd-tomar'); await s.waitForTimeout(1200); t('tomarlo lo asigna y lo abre', /Lo atiende/.test(await caja(s).innerText()) && await s.inputValue('#hd-estado') === 'abierto');
  await s.fill('#hd-respuesta', 'Ya quedó'); await s.selectOption('#hd-estado', 'resuelto'); await caja(s).locator('button[type=submit]').click(); await s.waitForTimeout(1400);
  t('responde y resuelve', (await caja(s).innerText()).includes('Ya quedó') && await s.inputValue('#hd-estado') === 'resuelto');
  await ir(g, 'helpdesk', String(id)); t('el aviso abre el pedido directo', (await caja(g).innerText()).includes('Ya quedó'));
  const ajeno = await s.evaluate(async (x) => { try { await DOVA.patch(`/helpdesk/${x}/asignar`, { asignadoId: 1 }); return 'pasó'; } catch (e) { return e.message; } }, id);
  t('no se asigna a alguien de otra clínica', /no es de esta clínica/.test(ajeno), ajeno);
  await ir(g, 'usuarios'); const fila = (u) => g.locator('tr', { has: g.locator(`td:text-is("${u}")`) });
  t('el gerente no puede cambiar la clave de un administrador', await fila('m_admin').locator('[data-clave-usuario]').count() === 0);
  t('ni la propia desde ahí', await fila('m_gerente').locator('[data-clave-usuario]').count() === 0);
  const cambio = process.env.USUARIO_CAMBIO || 'm_helpdesk';
  // La clave se cambia de verdad: se guarda la anterior y se repone, para que la prueba se pueda repetir.
  const db = new Client({ connectionString: process.env.DATABASE_URL }); await db.connect();
  const previo = (await db.query('SELECT u.id, u.password_hash h, u.debe_cambiar_clave d FROM usuarios u JOIN clinicas c ON c.id=u.clinica_id WHERE u.username=$1 AND c.slug=$2', [cambio, SLUG])).rows[0];
  const reponer = async () => { await db.query('UPDATE usuarios SET password_hash=$2, debe_cambiar_clave=$3 WHERE id=$1', [previo.id, previo.h, previo.d]); await db.end(); };
  try {
  await fila(cambio).locator('[data-clave-usuario]').click(); await g.fill('#cu-clave', 'Temporal.2026x'); await caja(g).locator('button[type=submit]').click(); await g.waitForTimeout(1200);
  t('guarda la contraseña temporal', await g.locator('.dova-modal-box').count() === 0);
  const n = await entrar(cambio, 'Temporal.2026x'); t('la persona entra y tiene que cambiarla', /contraseña/i.test(await n.locator('body').innerText()) && await n.locator('#menu-root [data-ruta]').count() === 0);
  } finally { await reponer(); }
  const m = await entrar(process.env.USUARIO_RECEPCION || 'm_recepcion'); await ir(m, 'configuracion'); await m.waitForTimeout(1200);
  const links = await m.locator('#cfg-guias a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  t('seis manuales, el propio primero', links.length === 6 && /manual-recepcion/.test(links[0]), links.join());
  const est = await m.evaluate(async (l) => Promise.all(l.map(async (x) => { const r = await fetch(x); return `${r.status} ${r.headers.get('content-type')}`; })), links);
  t('todos descargan como PDF', est.every((x) => /^200 application\/pdf/.test(x)), est.join());
  t('sin errores de página', errores.length === 0, errores.join());
  console.log(`\n${ok}/${ok + mal}`); await b.close(); process.exit(mal ? 1 : 0);
})();
