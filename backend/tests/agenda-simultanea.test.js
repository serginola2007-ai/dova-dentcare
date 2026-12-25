// Agenda bajo presión: recepción da, mueve, cancela y reactiva turnos mientras los pacientes reservan, confirman y cancelan
// desde la página web, todo a la vez y sobre los mismos horarios. Al final, nunca hay dos turnos en el mismo lugar.
// Requiere DATABASE_URL, DOVA_URL (con WEB_LIMITE_POR_MINUTO alto) y la clínica de ejemplo (SLUG, PREFIJO, CLAVE). PASOS y SEMILLA opcionales.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const PASOS = Number(process.env.PASOS) || 600; const SEMILLA = Number(process.env.SEMILLA) || Date.now() % 1e6;
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 600)); };
let sem = SEMILLA; const azar = () => { sem = (sem + 0x6D2B79F5) | 0; let t = Math.imul(sem ^ (sem >>> 15), 1 | sem); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const uno = (l) => l[Math.floor(azar() * l.length)]; const ent = (a, b) => a + Math.floor(azar() * (b - a + 1));
const filas = async (s, p) => (await db.query(s, p)).rows;

(async () => {
  let cid; let pacs = []; let previo; let desde; const errores5 = []; const cuenta = {};
  try {
    await db.query('DELETE FROM login_intentos');
    cid = (await filas('SELECT id FROM clinicas WHERE slug=$1', [SLUG]))[0].id;
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: `${process.env.PREFIJO || 'm_'}admin`, password: process.env.CLAVE || 'admin', clinicaSlug: SLUG }) })).json()).accessToken;
    const pedir = async (m, u, b, web) => {
      const r = await fetch(B + u, { method: m, headers: { 'content-type': 'application/json', ...(web ? { 'x-dova-clinica': SLUG, 'x-forwarded-for': `10.${ent(0, 255)}.${ent(0, 255)}.${ent(1, 254)}` } : { authorization: `Bearer ${tok}` }) }, body: b === undefined ? undefined : JSON.stringify(b) }); const j = await r.json().catch(() => null);
      if (r.status >= 500) errores5.push([m, u, b, j]); return { s: r.status, j };
    };
    previo = (await filas('SELECT reservas_activas, max_turnos_por_persona, dias_adelante FROM web_config WHERE clinica_id=$1', [cid]))[0];
    await db.query('UPDATE web_config SET reservas_activas=true, max_turnos_por_persona=3, dias_adelante=60 WHERE clinica_id=$1', [cid]);
    desde = (await filas('SELECT COALESCE(max(id),0) id FROM turnos'))[0].id;
    pacs = (await filas("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) SELECT $1,'Agenda','S'||i, ($2::int*10+i)::text, true FROM generate_series(1,8) i RETURNING id", [cid, 800000 + (Date.now() % 90000)])).map((x) => x.id);
    const ods = (await filas('SELECT id FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY id LIMIT 2', [cid])).map((x) => x.id); const sil = (await filas('SELECT id FROM sillones WHERE clinica_id=$1 AND activo ORDER BY id LIMIT 2', [cid])).map((x) => x.id);
    // Dos días hábiles próximos con pocos turnos y pocas horas: así se pisan seguido.
    const dias = (await filas("SELECT to_char(d,'YYYY-MM-DD') d FROM generate_series(current_date+7, current_date+40, '1 day') d WHERE extract(dow FROM d) BETWEEN 1 AND 5 ORDER BY (SELECT count(*) FROM turnos t WHERE t.clinica_id=$1 AND t.fecha=d::date), d LIMIT 2", [cid])).map((x) => x.d);
    const hora = () => `${String(ent(8, 11)).padStart(2, '0')}:${uno(['00', '15', '30', '45'])}`; const enlaces = []; let ci = 700000 + (Date.now() % 90000);
    const cual = async (cond) => { const l = await filas(`SELECT id FROM turnos WHERE clinica_id=$1 AND id>$2 AND ${cond} ORDER BY id`, [cid, desde]); return l.length ? uno(l).id : null; };
    const ops = {
      dar: () => pedir('POST', '/agenda', { pacienteId: uno(pacs), odontologoId: uno(ods), fecha: uno(dias), horaInicio: hora(), duracionMinutos: uno([15, 30, 60]), sillonId: uno([null, ...sil]) || undefined }),
      mover: async () => { const id = await cual("estado IN ('reservado','confirmado')"); return id && pedir('PUT', `/agenda/${id}`, uno([{ horaInicio: hora() }, { fecha: uno(dias), horaInicio: hora() }, { odontologoId: uno(ods) }, { duracionMinutos: uno([15, 45, 90]) }, { sillonId: uno(sil) }])); },
      cancelar: async () => { const id = await cual("estado IN ('reservado','confirmado')"); return id && pedir('PATCH', `/agenda/${id}/estado`, { estado: uno(['cancelado', 'no_asistio', 'reprogramado']) }); },
      reactivar: async () => { const id = await cual("estado IN ('cancelado','no_asistio','reprogramado')"); return id && pedir('PATCH', `/agenda/${id}/estado`, { estado: uno(['reservado', 'confirmado']) }); },
      reservarWeb: async () => { ci += 1; const n = uno([ci, 600001, 600002]); const r = await pedir('POST', '/web/publico/reservar', { nombre: 'Web', apellido: 'Simulada', ci: String(n), telefono: '0900111222', acepta: true, fecha: uno(dias), hora: hora(), odontologoId: uno([undefined, ...ods]) }, true); if (r.s === 201) enlaces.push(r.j.token); return r; },
      cancelarWeb: () => (enlaces.length ? pedir('POST', `/web/publico/turno/${uno(enlaces)}/cancelar`, {}, true) : null),
      confirmarWeb: () => (enlaces.length ? pedir('POST', `/web/publico/turno/${uno(enlaces)}/confirmar`, {}, true) : null),
    };
    const nombres = Object.keys(ops);
    for (let i = 0; i < PASOS; i += 8) {
      const tanda = Array.from({ length: 8 }, () => uno(nombres)); const rs = await Promise.all(tanda.map((k) => ops[k]()));
      rs.forEach((r, j) => { if (r) { const c = (cuenta[tanda[j]] = cuenta[tanda[j]] || { ok: 0, no: 0 }); if (r.s < 300) c.ok += 1; else c.no += 1; } });
    }
    console.log(`Semilla ${SEMILLA}, ${PASOS} operaciones: ${Object.entries(cuenta).map(([k, v]) => `${k} ${v.ok}/${v.ok + v.no}`).join(', ')}`);
    P('Todas las operaciones se probaron con éxito al menos una vez', nombres.every((k) => cuenta[k] && cuenta[k].ok), cuenta);
    P('Ninguna operación dio error interno', !errores5.length, errores5.slice(0, 3));
    const pisados = (col) => filas(`SELECT a.id, b.id otro, a.fecha, a.hora_inicio, b.hora_inicio h2, a.estado, b.estado e2, a.origen, b.origen o2 FROM turnos a JOIN turnos b ON b.clinica_id=a.clinica_id AND b.fecha=a.fecha AND b.${col}=a.${col} AND b.id>a.id
      WHERE a.clinica_id=$1 AND b.id>$2 AND a.estado NOT IN ('cancelado','no_asistio','reprogramado') AND b.estado NOT IN ('cancelado','no_asistio','reprogramado')
        AND a.hora_inicio < b.hora_inicio + b.duracion_minutos*interval '1 minute' AND b.hora_inicio < a.hora_inicio + a.duracion_minutos*interval '1 minute'`, [cid, desde]);
    let l = await pisados('odontologo_id'); P('Ningún odontólogo tiene dos turnos a la misma hora', !l.length, l.slice(0, 3));
    l = await pisados('sillon_id'); P('Ningún sillón tiene dos turnos a la misma hora', !l.length, l.slice(0, 3));
    l = await filas("SELECT ci, count(*) FROM pacientes WHERE clinica_id=$1 AND ci IS NOT NULL GROUP BY ci HAVING count(*)>1", [cid]); P('Reservar varias veces con la misma cédula no duplica al paciente', !l.length, l);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    if (desde !== undefined) await db.query("UPDATE turnos SET estado='cancelado' WHERE clinica_id=$1 AND id>$2", [cid, desde]);
    if (pacs.length) await db.query("UPDATE pacientes SET activo=false WHERE clinica_id=$1 AND (id = ANY($2) OR (nombre='Web' AND apellido='Simulada'))", [cid, pacs]);
    if (previo) await db.query('UPDATE web_config SET reservas_activas=$2, max_turnos_por_persona=$3, dias_adelante=$4 WHERE clinica_id=$1', [cid, previo.reservas_activas, previo.max_turnos_por_persona, previo.dias_adelante]);
    await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}${res.every(Boolean) ? '' : ` (SEMILLA=${SEMILLA})`}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
