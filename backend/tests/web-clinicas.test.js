// Página web de cada clínica (/c/<código>/): dos clínicas en el mismo servidor sin mezclar datos, turnos, cuentas ni pagos.
// Necesita dos clínicas activas con página web (SLUG_A, SLUG_B; por defecto san-roque y sonrisas-del-este, de «Clínicas ficticias»).
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const URL = process.env.DOVA_URL || 'http://localhost:4500'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
const pedir = async (m, ruta, { slug, body, cookie } = {}) => {
  const r = await fetch(`${URL}/api/web${ruta}`, { method: m, headers: { 'content-type': 'application/json', 'X-DOVA-CSRF': '1', ...(slug ? { 'X-DOVA-Clinica': slug } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (_e) { /* archivo */ }
  return { s: r.status, j, t, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
(async () => {
  const A = await q1('SELECT * FROM clinicas WHERE slug=$1', [process.env.SLUG_A || 'san-roque']); const B = await q1('SELECT * FROM clinicas WHERE slug=$1', [process.env.SLUG_B || 'sonrisas-del-este']);
  const suf = String(Date.now()).slice(-7); const ci = `9${suf}`; const limpiar = [];
  for (const c of [A, B]) await pedir('GET', '/publico/info', { slug: c.slug }); // crea web_config si falta
  const antes = (await db.query('SELECT clinica_id, titulo, banco, titular, numero_cuenta, qr, qr_mime, pagos_activos, cuentas_activas, reservas_activas FROM web_config WHERE clinica_id IN ($1,$2)', [A.id, B.id])).rows;
  const png = (x) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(`qr-${x}`)]);
  try {
    for (const [c, x] of [[A, 'A'], [B, 'B']]) await db.query('UPDATE web_config SET titulo=$2, banco=$3, titular=$3, numero_cuenta=$4, qr=$5, qr_mime=\'image/png\', pagos_activos=true, cuentas_activas=true, reservas_activas=true WHERE clinica_id=$1', [c.id, `Web ${x} ${suf}`, `Banco ${x}`, `${x}-123`, png(x)]);
    // ---------- direcciones ----------
    for (const [n, r, st, re] of [['página', `/c/${A.slug}/`, 200, /web\.js/], ['otra página', `/c/${A.slug}/reservar.html`, 200, /data-reserva/], ['estilos', `/c/${A.slug}/web.css`, 200, /\{/], ['archivo que no existe', `/c/${A.slug}/nada.html`, 404, /./]]) {
      const x = await fetch(URL + r); const t = await x.text(); P(`Dirección propia: ${n}`, x.status === st && re.test(t), x.status);
    }
    const red = await fetch(`${URL}/c/${A.slug}`, { redirect: 'manual' }); P('Sin barra final redirige', red.status === 301 && red.headers.get('location') === `/c/${A.slug}/`, red.status);
    P('No deja salir de la carpeta', (await fetch(`${URL}/c/${A.slug}/..%2f..%2fbackend%2fpackage.json`)).status >= 400);
    // ---------- información ----------
    const ia = await pedir('GET', '/publico/info', { slug: A.slug }); const ib = await pedir('GET', '/publico/info', { slug: B.slug });
    P('Cada clínica muestra sus datos', ia.j.nombre === `Web A ${suf}` && ib.j.nombre === `Web B ${suf}`, [ia.j, ib.s]);
    const odA = new Set((await db.query('SELECT id FROM odontologos WHERE clinica_id=$1', [A.id])).rows.map((x) => x.id));
    P('Equipo solo de la propia clínica', ia.j.odontologos.every((o) => odA.has(o.id)) && ib.j.odontologos.every((o) => !odA.has(o.id)));
    P('Código inventado: 404', (await pedir('GET', '/publico/info', { slug: 'no-existe-xyz' })).s === 404);
    P('Código con símbolos: 404, sin error del servidor', (await pedir('GET', '/publico/info', { slug: "a' or 1=1" })).s === 404);
    P('La cuenta técnica de DOVA no tiene página', (await pedir('GET', '/publico/info', { slug: 'dova' })).s === 404);
    if (!process.env.WEB_CLINICA_ID) P('/web/ sin código y con varias clínicas: no adivina', (await pedir('GET', '/publico/info')).s === 404);
    const esencial = await q1("SELECT slug FROM clinicas WHERE plan='esencial' AND activa AND cardinality(COALESCE(modulos_extra,'{}'))=0 LIMIT 1").catch(() => null);
    if (esencial) P('Plan sin página web: no disponible', (await pedir('GET', '/publico/info', { slug: esencial.slug })).s === 503);
    await db.query('UPDATE clinicas SET activa=false WHERE id=$1', [B.id]);
    P('Clínica suspendida: sin página', (await pedir('GET', '/publico/info', { slug: B.slug })).s === 404); await db.query('UPDATE clinicas SET activa=true WHERE id=$1', [B.id]);
    // ---------- vista previa al compartir ----------
    await db.query('UPDATE web_config SET titulo=$2 WHERE clinica_id=$1', [A.id, `Sonrisa "Ñu" <b> & Cía $& ${suf}`]);
    const prev = await (await fetch(`${URL}/c/${A.slug}/`)).text(); const priv = await (await fetch(`${URL}/c/${A.slug}/mi-pago.html`)).text();
    P('El enlace compartido muestra el nombre, escapado', prev.includes(`<title data-nombre-listo>Sonrisa &quot;Ñu&quot; &lt;b&gt; &amp; Cía $&amp; ${suf} — Clínica odontológica</title>`) && /og:title/.test(prev) && !/noindex/.test(prev), prev.slice(0, 600));
    P('Las páginas privadas no se indexan', /name="robots" content="noindex"/.test(priv));
    P('Clínica inventada: 404 también en la página', (await fetch(`${URL}/c/no-existe-xyz/`)).status === 404);
    await db.query('UPDATE web_config SET titulo=$2 WHERE clinica_id=$1', [A.id, `Web A ${suf}`]);
    // ---------- QR ----------
    const qr = async (c) => (await fetch(`${URL}/api/web/publico/qr?clinica=${c.slug}`)).text();
    P('El QR de pago es el de cada clínica', /qr-A/.test(await qr(A)) && /qr-B/.test(await qr(B)));
    // ---------- reserva ----------
    const disp = await pedir('GET', '/publico/disponibilidad', { slug: B.slug }); const fecha = Object.keys(disp.j.dias)[0];
    const hs = (await pedir('GET', `/publico/disponibilidad?fecha=${fecha}`, { slug: B.slug })).j.horarios;
    const persona = { nombre: 'Prueba', apellido: `Web ${suf}`, ci, telefono: '0900111222', acepta: true };
    P('No se reserva en B con un odontólogo de A', (await pedir('POST', '/publico/reservar', { slug: B.slug, body: { ...persona, fecha, hora: hs[0], odontologoId: [...odA][0] } })).s === 400);
    const rv = await pedir('POST', '/publico/reservar', { slug: B.slug, body: { ...persona, fecha, hora: hs[0] } });
    const t = await q1('SELECT t.clinica_id, p.clinica_id pc FROM turnos t JOIN pacientes p ON p.id=t.paciente_id WHERE p.ci=$1', [ci]);
    P('La reserva entra en la clínica de la página', rv.s === 201 && t.clinica_id === B.id && t.pc === B.id, [rv.s, rv.j, t]);
    P('…y el aviso solo le llega a esa clínica', !(await q1('SELECT 1 FROM web_solicitudes WHERE clinica_id=$1 AND ci=$2', [A.id, ci])) && !!(await q1('SELECT 1 FROM web_solicitudes WHERE clinica_id=$1 AND ci=$2', [B.id, ci])));
    const co = await pedir('POST', '/publico/consulta', { slug: A.slug, body: { nombre: `Consulta ${suf}`, mensaje: 'Hola, consulta', telefono: '0900111222' } });
    P('Las consultas también', co.s === 201 && (await q1('SELECT clinica_id FROM web_solicitudes WHERE nombre=$1', [`Consulta ${suf}`])).clinica_id === A.id);
    // ---------- cuentas (misma cédula en las dos) ----------
    const hash = await bcrypt.hash('Clave1234', 8);
    const pac = async (c) => { let p = await q1('SELECT id FROM pacientes WHERE clinica_id=$1 AND ci=$2', [c.id, ci]); if (!p) p = await q1("INSERT INTO pacientes (clinica_id,nombre,apellido,ci) VALUES ($1,'Prueba',$2,$3) RETURNING id", [c.id, `Web ${suf}`, ci]); await db.query('UPDATE pacientes SET web_verificado=true WHERE id=$1', [p.id]); limpiar.push(p.id); return p.id; };
    const pA = await pac(A); const pB = await pac(B);
    await db.query("INSERT INTO web_cuentas (clinica_id, paciente_id, email, clave_hash) VALUES ($1,$2,'',$3)", [A.id, pA, hash]);
    P('La cuenta de A no sirve para entrar en B', (await pedir('POST', '/cuenta/ingresar', { slug: B.slug, body: { usuario: ci, clave: 'Clave1234' } })).s === 401);
    const ses = await pedir('POST', '/cuenta/ingresar', { slug: A.slug, body: { usuario: ci, clave: 'Clave1234' } });
    P('Entra en A', ses.s === 200 && !!ses.cookie, ses.j);
    P('Con sesión de A, la página de B pide ingresar', (await pedir('GET', '/cuenta/yo', { slug: B.slug, cookie: ses.cookie })).s === 401);
    const est = await pedir('GET', '/cuenta/estado', { slug: A.slug, cookie: ses.cookie });
    P('Los datos para transferir son los de su clínica', est.s === 200 && est.j.datosPago && est.j.datosPago.banco === 'Banco A', est.j && est.j.datosPago);
    await db.query("INSERT INTO web_cuentas (clinica_id, paciente_id, email, clave_hash) VALUES ($1,$2,'',$3)", [B.id, pB, hash]);
    const sesB = await pedir('POST', '/cuenta/ingresar', { slug: B.slug, body: { usuario: ci, clave: 'Clave1234' } });
    const estB = await pedir('GET', '/cuenta/estado', { cookie: sesB.cookie });
    P('…también para la otra, aun sin código en la dirección', estB.s === 200 && estB.j.datosPago.banco === 'Banco B', estB.j);
    // ---------- enlaces de los mensajes ----------
    process.env.PUBLIC_URL = 'https://prueba.dova';
    const { urlWeb } = require('../src/utils/enlaces');
    P('Los enlaces llevan la dirección de la clínica', (await urlWeb(B.id, 'mi-pago.html#t=x')) === `https://prueba.dova/c/${B.slug}/mi-pago.html#t=x`);
  } catch (e) { P('Sin errores inesperados', false, e.stack); } finally {
    await db.query('UPDATE clinicas SET activa=true WHERE id=$1', [B.id]);
    for (const x of antes) await db.query('UPDATE web_config SET titulo=$2,banco=$3,titular=$4,numero_cuenta=$5,qr=$6,qr_mime=$7,pagos_activos=$8,cuentas_activas=$9,reservas_activas=$10 WHERE clinica_id=$1', [x.clinica_id, x.titulo, x.banco, x.titular, x.numero_cuenta, x.qr, x.qr_mime, x.pagos_activos, x.cuentas_activas, x.reservas_activas]);
    await db.query('DELETE FROM web_cuentas WHERE paciente_id = ANY($1)', [limpiar]);
    await db.query("UPDATE turnos SET estado='cancelado' WHERE paciente_id = ANY($1)", [limpiar]); await db.query('UPDATE pacientes SET activo=false WHERE id = ANY($1)', [limpiar]);
    await db.end(); await require('../src/config/db').pool.end().catch(() => {});
  }
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`); process.exit(ok === res.length ? 0 : 1);
})();
