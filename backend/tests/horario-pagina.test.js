// La página no puede contradecirse: avisa si un profesional ofrece turnos con la clínica cerrada. Y las clínicas de ejemplo salen coherentes.
// Requiere DATABASE_URL y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok, extra = {}) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); let cid; const slug = `hor-${suf}`;
  try {
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const c = await req('POST', '/plataforma/clinicas', { nombre: `Horario ${suf}`, slug, plan: 'premium', adminNombre: 'Ada Prueba', adminUsuario: 'admin', demostracion: true }, A);
    cid = c.j.clinica ? c.j.clinica.id : c.j.id; P('Clínica nueva', c.s < 300 && cid, c);
    const d = await req('POST', `/plataforma/clinicas/${cid}/demo`, {}, A); P('Con datos de ejemplo', d.s < 300, d);
    const { cifrar } = require('../src/utils/claves'); await db.query("UPDATE usuarios SET password_hash=$2, debe_cambiar_clave=false WHERE clinica_id=$1 AND username='admin'", [cid, await cifrar('Prueba1234')]);
    const T = (await req('POST', '/auth/login', { username: 'admin', password: 'Prueba1234', clinicaSlug: slug })).j.accessToken;
    let cfg = (await req('GET', '/web/config', undefined, T)).j;
    P('Los profesionales de ejemplo atienden cuando la clínica está abierta', Array.isArray(cfg.fuera_de_horario) && cfg.fuera_de_horario.length === 0, cfg && cfg.fuera_de_horario);
    const fuera = (await db.query("SELECT count(*)::int AS n FROM turnos WHERE clinica_id=$1 AND hora_inicio >= '12:00' AND hora_inicio < '14:00'", [cid])).rows[0].n; P('Ni hay turnos de ejemplo al mediodía', fuera === 0, fuera);
    const pub = await req('GET', '/web/publico/disponibilidad', undefined, undefined, { 'X-DOVA-Clinica': slug }); const f = Object.keys((pub.j && pub.j.dias) || {}).sort()[0];
    const dia = f ? (await req('GET', `/web/publico/disponibilidad?fecha=${f}`, undefined, undefined, { 'X-DOVA-Clinica': slug })).j : null;
    P('La página ofrece horarios y ninguno con la clínica cerrada', dia && dia.horarios.length > 0 && !dia.horarios.some((h) => h >= '12:00' && h < '14:00'), dia || pub);
    // Un profesional con horario corrido
    const o = (await db.query('SELECT id, nombre FROM odontologos WHERE clinica_id=$1 ORDER BY id LIMIT 1', [cid])).rows[0];
    await db.query(`UPDATE odontologos SET horarios='{"0":[],"1":[["08:00","19:00"]],"2":[],"3":[],"4":[],"5":[],"6":[]}' WHERE id=$1`, [o.id]);
    cfg = (await req('GET', '/web/config', undefined, T)).j;
    P('Avisa quién, qué día y desde qué hora', cfg.fuera_de_horario.length === 1 && cfg.fuera_de_horario[0].nombre === o.nombre && cfg.fuera_de_horario[0].dia === 'lunes' && cfg.fuera_de_horario[0].hora === '12:00', cfg.fuera_de_horario);
    const g = await req('PUT', '/web/config', { horarios: { 1: [['08:00', '19:00']] } }, T); P('Al corregir el horario de la clínica, el aviso se va', g.s === 200 && !g.j.fuera_de_horario.some((x) => x.id === o.id), g.j.fuera_de_horario);
    P('La página pública no muestra este dato', !JSON.stringify((await req('GET', '/web/publico/info', undefined, undefined, { 'X-DOVA-Clinica': slug })).j || {}).includes('fuera_de_horario'));
  } catch (e) { P(`Se cortó: ${e.message}`, false, e.stack); } finally { if (cid) await db.query('UPDATE clinicas SET activa=false WHERE id=$1', [cid]); await db.end(); }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.length && res.every(Boolean) ? 0 : 1);
})();
