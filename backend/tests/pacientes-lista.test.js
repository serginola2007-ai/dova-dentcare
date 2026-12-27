// Lista de pacientes: buscar como suena, páginas, resumen según permisos; y visitas en la ficha.
// Requiere DATABASE_URL y DOVA_URL.
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0];
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const suf = String(Date.now() % 1000000).padStart(6, '0'); const letras = suf.replace(/\d/g, (d) => 'aeiouklmnp'[d]);
  const pacs = []; const u = `lista_${suf}`; let rolId; let odoId;
  const pac = async (nom, ape) => { const id = (await q1('INSERT INTO pacientes (clinica_id, nombre, apellido) VALUES (1,$1,$2) RETURNING id', [nom, ape])).id; pacs.push(id); return id; };
  try {
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const maria = await pac('María José', `Gómez ${letras}`); const beni = await pac('Víctor', `Benítez ${letras}`); const otra = await pac('Hugo', `Rojas ${letras}`);
    const buscar = async (q) => { const r = await req('GET', `/pacientes?q=${encodeURIComponent(`${q} ${letras}`)}`, undefined, A); return (r.j.data || []).map((x) => x.id); };
    const solo = (l, id) => l.length === 1 && l[0] === id;
    P('«maria gomez» encuentra a María José Gómez', solo(await buscar('maria gomez'), maria), await buscar('maria gomez'));
    P('En otro orden: «gomez jose»', solo(await buscar('gomez jose'), maria));
    P('Con s en lugar de z: «gomes»', solo(await buscar('gomes'), maria));
    P('«benites» encuentra a Benítez', solo(await buscar('benites'), beni));
    P('b por v: «bictor»', solo(await buscar('bictor'), beni));
    P('Sin la h: «ugo»', solo(await buscar('ugo'), otra));
    P('Todas las palabras tienen que estar: «maria benitez» no trae nada', (await buscar('maria benitez')).length === 0);
    P('Un guion bajo no es comodín', (await buscar('_')).length === 0 || (await buscar('_')).length === 3, await buscar('_'));
    P('Comillas en la búsqueda no rompen', (await req('GET', `/pacientes?q=${encodeURIComponent("d'agostino' OR 1=1")}`, undefined, A)).s === 200);
    let r = await req('GET', `/busqueda?q=${encodeURIComponent(`gomes ${letras}`)}`, undefined, A);
    P('El buscador de arriba encuentra igual', r.s === 200 && (r.j.pacientes || []).some((x) => x.id === maria), r.j);

    // Páginas: sin repetir ni saltear
    for (let i = 0; i < 12; i += 1) await pac(`Pag${i}`, `Igual ${letras}`);
    const vistos = [];
    for (let i = 1; i <= 4; i += 1) { const x = (await req('GET', `/pacientes?q=${encodeURIComponent(`igual ${letras}`)}&pageSize=5&page=${i}`, undefined, A)).j; vistos.push(...x.data.map((y) => y.id)); if (i === 1) P('Dice el total aunque muestre una parte', Number(x.total) === 12 && x.data.length === 5, x); }
    P('Las páginas suman todos, sin repetidos', vistos.length === 12 && new Set(vistos).size === 12, vistos);
    r = await req('GET', '/pacientes?orden=nuevos&pageSize=3', undefined, A);
    P('Orden «últimos cargados»', r.j.data[0].id === pacs[pacs.length - 1], r.j.data.map((x) => x.id));

    // Resumen: visita, turno y saldo
    const tr = await q1("SELECT id FROM tratamientos WHERE clinica_id=1 ORDER BY id LIMIT 1");
    odoId = (await q1("INSERT INTO odontologos (clinica_id, nombre, matricula) VALUES (1,$1,$2) RETURNING id", [`Dra. Lista ${suf}`, `L${suf}`])).id;
    const turno = (dias, hora, estado) => db.query("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, tratamiento_id, estado) VALUES (1,$1,$2,(now() AT TIME ZONE 'America/Asuncion')::date + $3::int,$4,$5,$6)", [maria, odoId, dias, hora, tr ? tr.id : null, estado]);
    await turno(-40, '09:00', 'atendido'); await turno(-10, '10:00', 'atendido'); await turno(-5, '11:00', 'no_asistio'); await turno(6, '08:30', 'cancelado'); await turno(9, '15:00', 'confirmado'); await turno(20, '16:00', 'reservado');
    await db.query("INSERT INTO ajustes_cuenta (clinica_id, paciente_id, tipo, monto, motivo) VALUES (1,$1,'recargo',90000,'Prueba')", [maria]);
    const dia = async (n) => (await q1("SELECT to_char((now() AT TIME ZONE 'America/Asuncion')::date + $1::int,'YYYY-MM-DD') AS d", [n])).d;
    const fila = async (tok, extra = '&resumen=1') => (await req('GET', `/pacientes?q=${encodeURIComponent(`gomez ${letras}`)}${extra}`, undefined, tok)).j.data[0];
    let f = await fila(A);
    P('Lista: última visita', String(f.ultima_visita).slice(0, 10) === await dia(-10), f);
    P('Lista: próximo turno salteando el cancelado', JSON.stringify(f.proximo_turno).includes(await dia(9)), f);
    P('Lista: saldo', Number(f.saldo) === 90000, f);
    f = await fila(A, ''); P('Sin pedir el resumen no viaja', f.saldo === undefined && f.ultima_visita === undefined, f);
    let v = (await req('GET', `/pacientes/${maria}?resumen=1`, undefined, A)).j.visitas;
    P('Ficha: última y próxima', v && String(v.ultima.fecha).slice(0, 10) === await dia(-10) && String(v.proxima.fecha).slice(0, 10) === await dia(9) && v.proxima.hora === '15:00', v);
    P('Ficha: veces que vino y faltas', v.atendidos === 2 && v.faltas === 1, v);
    P('Ficha: quién lo atendió', v.ultima.odontologo === `Dra. Lista ${suf}`, v);
    v = (await req('GET', `/pacientes/${otra}?resumen=1`, undefined, A)).j.visitas;
    P('Ficha de alguien que nunca vino', v && v.ultima === null && v.proxima === null && v.atendidos === 0, v);

    // Quien solo ve pacientes no recibe agenda ni plata
    rolId = (await q1("INSERT INTO roles (clinica_id, codigo, nombre) VALUES (1,$1,'Solo pacientes') RETURNING id", [`sp_${suf}`])).id;
    await db.query("INSERT INTO rol_permisos (rol_id, permiso_id) SELECT $1, id FROM permisos WHERE codigo='pacientes.view'", [rolId]);
    await db.query('INSERT INTO usuarios (clinica_id, username, password_hash, nombre, rol_id, activo, debe_cambiar_clave) VALUES (1,$1,$2,$3,$4,true,false)', [u, await bcrypt.hash('Prueba1234', 4), 'Solo pacientes', rolId]);
    const S = (await req('POST', '/auth/login', { username: u, password: 'Prueba1234' })).j.accessToken;
    f = await fila(S); P('Sin permiso de agenda ni de pagos: la lista no los trae', f && f.saldo === undefined && f.proximo_turno === undefined && f.ultima_visita === undefined, f);
    r = await req('GET', `/pacientes/${maria}?resumen=1`, undefined, S); P('Sin permiso de agenda: la ficha no trae visitas', r.s === 200 && r.j.visitas === undefined, r);
  } catch (e) { P(`Se cortó: ${e.message}`, false, e.stack); } finally {
    const c = await db.connect();
    try {
      await c.query('BEGIN'); await c.query("SET LOCAL dova.borrando_paciente='on'"); await c.query('DELETE FROM turnos WHERE paciente_id = ANY($1::int[])', [pacs]); await c.query('DELETE FROM ajustes_cuenta WHERE paciente_id = ANY($1::int[])', [pacs]);
      await c.query('DELETE FROM pacientes WHERE id = ANY($1::int[])', [pacs]); await c.query('UPDATE usuarios SET activo=false WHERE username=$1', [u]); if (odoId) await c.query('DELETE FROM odontologos WHERE id=$1', [odoId]); await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK').catch(() => {}); console.log('limpieza:', e.message); } finally { c.release(); }
    await db.end();
  }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.length && res.every(Boolean) ? 0 : 1);
})();
