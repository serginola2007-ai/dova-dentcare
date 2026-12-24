// Pasar los turnos de un odontólogo a otros: propuesta (el que ya atendió al paciente,
// la misma especialidad, nadie libre), aplicar con verificación, avisos de WhatsApp,
// pacientes en curso, aviso al desactivar con turnos y permisos.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. Usa la clínica 1 (admin/admin).
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const H = JSON.stringify(Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), [['08:00', '20:00']]])));

(async () => {
  const odos = []; let otros = [];
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const suf = Date.now() % 1000000;
    const fecha = (await db.query('SELECT (current_date + 10)::text d')).rows[0].d;
    const nuevoOdo = async (nombre, esp) => { const o = (await db.query('INSERT INTO odontologos (clinica_id, nombre, especialidad, horarios, activo) VALUES (1,$1,$2,$3::jsonb,true) RETURNING id', [`${nombre} ${suf}`, esp, H])).rows[0].id; odos.push(o); return o; };
    const O = await nuevoOdo('Dra. Se va', 'Endodoncia');
    const D1 = await nuevoOdo('Dr. Misma especialidad', 'Endodoncia');
    const D2 = await nuevoOdo('Dra. Conocida', 'General');
    // Para que el reparto automático no elija odontólogos de otras pruebas, solo estos tres atienden ese día.
    otros = (await db.query('SELECT id, horarios FROM odontologos WHERE clinica_id=1 AND activo AND NOT (id = ANY($1))', [odos])).rows;
    await db.query("UPDATE odontologos SET horarios='{}'::jsonb WHERE id = ANY($1)", [otros.map((o) => o.id)]);
    const pac = async (n) => (await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, telefono, activo) VALUES (1,$1,$2,$3,'0981 555 666',true) RETURNING id", [n, `Pasar ${suf}`, `${n}-${suf}`])).rows[0].id;
    const [P1, P2, P3, P4] = [await pac('Uno'), await pac('Dos'), await pac('Tres'), await pac('Cuatro')];
    const turno = async (odo, p, h, estado = 'reservado', f = fecha) => (await db.query('INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, duracion_minutos, estado) VALUES (1,$1,$2,$3,$4,30,$5) RETURNING id', [p, odo, f, h, estado])).rows[0].id;
    await turno(D2, P1, '09:00', 'atendido', '2026-01-10'); // P1 ya se atendió con D2
    const T1 = await turno(O, P1, '09:00');
    const T2 = await turno(O, P2, '10:00');
    await turno(D1, P3, '10:00'); // D1 ocupado a las 10
    const T3 = await turno(O, P3, '11:00');
    const T4 = await turno(O, P4, '12:00');
    await turno(D1, P2, '12:00'); await turno(D2, P3, '12:15'); // nadie libre a las 12
    await db.query("INSERT INTO lista_espera (clinica_id, paciente_id, odontologo_id, estado) VALUES (1,$1,$2,'esperando')", [P4, O]);

    // Vista previa
    const v = await req('GET', `/agenda/pasar?origenId=${O}&desde=${fecha}&hasta=${fecha}`, undefined, A);
    const de = (id) => v.j.turnos.find((t) => t.turnoId === id);
    P('vista previa con 4 turnos (3 con lugar, 1 sin)', v.s === 200 && v.j.turnos.length === 4 && v.j.conLugar === 3 && v.j.sinLugar === 1, v.j);
    P('propone a quien ya atendió al paciente', de(T1).propuesto && de(T1).propuesto.id === D2, de(T1));
    P('si el de la misma especialidad está ocupado, propone a otro libre', de(T2).propuesto && de(T2).propuesto.id === D2 && !de(T2).libres.some((o) => o.id === D1), de(T2));
    P('prefiere la misma especialidad', de(T3).propuesto && de(T3).propuesto.id === D1, de(T3));
    P('sin nadie libre queda para reprogramar', de(T4).propuesto === null && de(T4).libres.length === 0, de(T4));
    P('cuenta pacientes en curso', v.j.enCurso.listaEspera === 1, v.j.enCurso);
    P('con destino fijo solo lo evalúa a él', (await req('GET', `/agenda/pasar?origenId=${O}&desde=${fecha}&hasta=${fecha}&destinoId=${D1}`, undefined, A)).j.turnos.filter((t) => t.propuesto).every((t) => t.propuesto.id === D1));
    P('destino igual al origen da 400', (await req('GET', `/agenda/pasar?origenId=${O}&destinoId=${O}`, undefined, A)).s === 400);
    P('odontólogo de otra clínica da 404', (await req('GET', '/agenda/pasar?origenId=999999999', undefined, A)).s === 404);

    // Desactivar con turnos por delante
    const des = await req('PUT', `/odontologos/${O}`, { activo: false }, A);
    P('desactivar con turnos pendientes da 409 con aviso', des.s === 409 && /turnos? por delante/.test(des.j.error.message) && des.j.error.details.codigo === 'ODONTOLOGO_CON_TURNOS', des.j);

    // Aplicar (T4 forzado a D1, que está ocupado → no se pasa)
    const ap = await req('POST', '/agenda/pasar', { origenId: O, asignaciones: [{ turnoId: T1, odontologoId: D2 }, { turnoId: T2, odontologoId: D2 }, { turnoId: T3, odontologoId: D1 }, { turnoId: T4, odontologoId: D1 }], pacientesA: D1 }, A);
    const odoDe = async (id) => (await db.query('SELECT odontologo_id FROM turnos WHERE id=$1', [id])).rows[0].odontologo_id;
    P('pasa los que tienen lugar', ap.s === 200 && ap.j.pasados.length === 3 && await odoDe(T1) === D2 && await odoDe(T2) === D2 && await odoDe(T3) === D1, ap.j);
    P('no superpone: el ocupado queda como no pasado', ap.j.fallidos.length === 1 && ap.j.fallidos[0].turnoId === T4 && await odoDe(T4) === O, ap.j.fallidos);
    P('le queda 1 turno por delante', ap.j.quedan === 1);
    const w = ap.j.pasados.find((p) => p.turnoId === T1);
    P('aviso de WhatsApp con el nombre del nuevo odontólogo', w && /^https:\/\/wa\.me\/595/.test(w.whatsapp) && decodeURIComponent(w.whatsapp).includes('Dra. Conocida'), w);
    P('pasa los pacientes en curso', ap.j.pacientes.listaEspera === 1 && (await db.query('SELECT odontologo_id FROM lista_espera WHERE paciente_id=$1', [P4])).rows[0].odontologo_id === D1);
    const hist = (await db.query('SELECT cambio FROM turno_historial WHERE turno_id=$1 ORDER BY id DESC LIMIT 1', [T1])).rows[0];
    P('queda en el historial del turno', hist && JSON.stringify(hist.cambio).includes('Turnos pasados'), hist);
    P('queda en la auditoría', (await db.query("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND accion='turnos_pasados' AND entidad_id=$1", [O])).rows[0].n === 1);
    P('pasar de nuevo el mismo turno no hace nada', (await req('POST', '/agenda/pasar', { origenId: O, asignaciones: [{ turnoId: T1, odontologoId: D1 }] }, A)).j.fallidos.length === 1 && await odoDe(T1) === D2);
    P('destino inactivo da 400', (await (async () => { await db.query('UPDATE odontologos SET activo=false WHERE id=$1', [D1]); const r = await req('POST', '/agenda/pasar', { origenId: O, asignaciones: [{ turnoId: T4, odontologoId: D1 }] }, A); await db.query('UPDATE odontologos SET activo=true WHERE id=$1', [D1]); return r.s; })()) === 400);

    // Sin turnos por delante se desactiva
    await db.query("UPDATE turnos SET estado='cancelado' WHERE id=$1", [T4]);
    P('sin turnos pendientes se puede desactivar', (await req('PUT', `/odontologos/${O}`, { activo: false }, A)).s === 200);

    // Permisos
    const rol = (await db.query("SELECT r.id FROM roles r WHERE r.clinica_id=1 AND NOT EXISTS (SELECT 1 FROM rol_permisos rp JOIN permisos p ON p.id=rp.permiso_id WHERE rp.rol_id=r.id AND p.codigo='agenda.edit') LIMIT 1")).rows[0];
    if (rol) {
      const hash = (await db.query("SELECT password_hash FROM usuarios WHERE username='admin' AND clinica_id=1")).rows[0].password_hash;
      const u = `pasar${suf}`;
      await db.query('INSERT INTO usuarios (clinica_id, username, password_hash, nombre, rol_id, activo, debe_cambiar_clave) VALUES (1,$1,$2,$3,$4,true,false)', [u, hash, 'Sin agenda', rol.id]);
      const S = (await req('POST', '/auth/login', { username: u, password: 'admin' })).j.accessToken;
      P('sin permiso de agenda no puede pasar turnos', (await req('POST', '/agenda/pasar', { origenId: O, asignaciones: [] }, S)).s === 403);
      await db.query('UPDATE usuarios SET activo=false WHERE username=$1', [u]);
    }
  } catch (e) { console.error(e); res.push(false); }
  for (const o of otros) await db.query('UPDATE odontologos SET horarios=$2 WHERE id=$1', [o.id, o.horarios === null ? null : JSON.stringify(o.horarios)]);
  await db.query("UPDATE turnos SET estado='cancelado' WHERE odontologo_id = ANY($1) AND estado IN ('reservado','confirmado')", [odos]);
  await db.query('UPDATE odontologos SET activo=false WHERE id = ANY($1)', [odos]);
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
