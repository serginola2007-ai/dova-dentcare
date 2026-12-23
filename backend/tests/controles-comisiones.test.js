// Controles periódicos que funcionan solos y comisiones de los odontólogos:
// sugerencia de control al crear o importar tratamientos (sin pisar lo que eligió la clínica),
// controles de atenciones anteriores (vista previa, aplicar, sin duplicar), puesta en marcha
// y % de comisión general desde el odontólogo.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. Usa la clínica 1 (admin/admin).
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const subir = async (tok, buf, nombre, campos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('archivo', new Blob([buf]), nombre);
  const r = await fetch(`${B}/tratamientos/importar`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: fd });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
const codigoDe = async (tratId) => (await db.query('SELECT rt.codigo FROM tratamientos t LEFT JOIN recall_tipos rt ON rt.id=t.recall_tipo_id WHERE t.id=$1', [tratId])).rows[0].codigo;

(async () => {
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const suf = Date.now() % 1000000;
    await db.query("UPDATE turnos SET estado='cancelado' WHERE clinica_id=1 AND fecha=current_date AND paciente_id IN (SELECT id FROM pacientes WHERE clinica_id=1 AND nombre='Control' AND apellido LIKE 'Prueba %')");
    const crear = (nombre, extra = {}) => req('POST', '/tratamientos', { nombre: `${nombre} ${suf}`, categoria: 'Prueba', precio: 100000, duracionMinutos: 30, ...extra }, A);

    // 1) Sugerencia al crear
    const limp = (await crear('Limpieza dental')).j;
    P('limpieza nueva queda con control y limpieza', await codigoDe(limp.id) === 'profilaxis', await codigoDe(limp.id));
    const endo = (await crear('Endodoncia molar')).j;
    P('endodoncia nueva queda con control de endodoncia', await codigoDe(endo.id) === 'control_endodoncia');
    const brack = (await crear('Retiro de brackets y contención')).j;
    P('retiro de brackets queda con contención', await codigoDe(brack.id) === 'contencion_ortodoncia', await codigoDe(brack.id));
    const cons = (await crear('Consulta y diagnóstico')).j;
    P('consulta no programa control', await codigoDe(cons.id) === null);
    const ctrl = (await crear('Control de implante')).j;
    P('un «control de…» no se programa a sí mismo', await codigoDe(ctrl.id) === null);
    const elegido = (await crear('Limpieza elegida', { recallTipoId: null })).j;
    P('si la clínica eligió «ninguno», no se sugiere', await codigoDe(elegido.id) === null);
    const flu = (await db.query("SELECT id FROM recall_tipos WHERE clinica_id=1 AND codigo='fluor'")).rows[0].id;
    const otro = (await crear('Limpieza con flúor', { recallTipoId: flu })).j;
    P('si eligió otro control, se respeta', await codigoDe(otro.id) === 'fluor');

    // 2) Sugerencia al importar
    const csv = Buffer.from(`Tratamiento;Precio\nProfilaxis importada ${suf};150000\nCarilla importada ${suf};900000\nExtracción importada ${suf};200000\n`, 'utf8');
    const imp = await subir(A, csv, 't.csv', { modo: 'importar' });
    const imps = (await db.query('SELECT t.nombre, rt.codigo FROM tratamientos t LEFT JOIN recall_tipos rt ON rt.id=t.recall_tipo_id WHERE t.clinica_id=1 AND t.nombre LIKE $1', [`% importada ${suf}`])).rows;
    const cod = (n) => (imps.find((x) => x.nombre.startsWith(n)) || {}).codigo;
    P('al importar también sugiere el control', imp.s === 200 && cod('Profilaxis') === 'profilaxis' && cod('Carilla') === 'control_protesis' && cod('Extracción') === null, { s: imp.s, imps });

    // 3) Puesta en marcha: una limpieza sin control la marca; la elegida como «ninguno», no
    const sinCtrl = (await db.query("INSERT INTO tratamientos (clinica_id, nombre, precio, activo) VALUES (1, $1, 1000, true) RETURNING id", [`Destartraje viejo ${suf}`])).rows[0].id;
    let pm = (await req('GET', '/clinica/puesta-en-marcha', undefined, A)).j;
    let it = pm.items.find((i) => i.id === 'controles');
    P('puesta en marcha avisa de tratamientos de rutina sin control', it && !it.ok && /sin control/.test(it.detalle), it);
    P('puesta en marcha tiene comisiones (opcional)', !!pm.items.find((i) => i.id === 'comisiones' && i.opcional));
    await req('PUT', `/tratamientos/${sinCtrl}`, { recallTipoId: null }, A);
    const marcado = (await db.query('SELECT recall_elegido FROM tratamientos WHERE id=$1', [sinCtrl])).rows[0].recall_elegido;
    P('elegir «ninguno» al editar queda como decisión de la clínica', marcado === true);

    // 4) Controles de atenciones anteriores
    const pac = (await req('POST', '/pacientes', { nombre: 'Control', apellido: `Prueba ${suf}`, ci: String(8300000 + suf), telefono: '0900 333 555' }, A)).j;
    const od = (await req('GET', '/odontologos', undefined, A)).j.find((o) => o.activo !== false);
    const viejo = (await crear('Limpieza sin vincular', { recallTipoId: null })).j;
    const t = (await req('POST', '/agenda', { pacienteId: pac.id, odontologoId: od.id, fecha: hoy(), horaInicio: '05:30', duracionMinutos: 30, tratamientoId: viejo.id, forzar: true }, A)).j;
    await req('PATCH', `/agenda/${t.id}/estado`, { estado: 'atendido' }, A);
    P('atendido sin control vinculado no programa nada', (await db.query('SELECT count(*)::int n FROM paciente_recalls WHERE paciente_id=$1', [pac.id])).rows[0].n === 0);
    const prof = (await db.query("SELECT id FROM recall_tipos WHERE clinica_id=1 AND codigo='profilaxis'")).rows[0].id;
    await req('PUT', `/tratamientos/${viejo.id}`, { recallTipoId: prof }, A);
    const prev = await req('GET', '/recalls/anteriores', undefined, A);
    P('vista previa cuenta los controles pendientes', prev.s === 200 && prev.j.controles >= 1 && prev.j.porTipo, prev.j);
    const ap = await req('POST', '/recalls/anteriores', undefined, A);
    const rec = (await db.query('SELECT ultima_fecha::text f, proxima_fecha::text p FROM paciente_recalls WHERE paciente_id=$1 AND recall_tipo_id=$2', [pac.id, prof])).rows;
    P('aplicar programa el control desde la última atención', ap.s === 200 && ap.j.programados >= 1 && rec.length === 1 && rec[0].f === hoy(), { ap: ap.j, rec });
    const prev2 = (await req('GET', '/recalls/anteriores', undefined, A)).j;
    P('después no queda nada pendiente (no duplica)', prev2.controles === 0, prev2);
    await req('POST', '/recalls/anteriores', undefined, A);
    P('aplicar dos veces no duplica', (await db.query('SELECT count(*)::int n FROM paciente_recalls WHERE paciente_id=$1', [pac.id])).rows[0].n === 1);

    // 5) Comisión general desde el odontólogo
    const nuevo = await req('POST', '/odontologos', { nombre: `Dra. Comisión ${suf}`, comisionPorcentaje: 40 }, A);
    const reglas = async (id) => (await db.query('SELECT porcentaje::float p FROM comision_reglas WHERE odontologo_id=$1 AND tratamiento_id IS NULL AND activa', [id])).rows;
    P('al crear el odontólogo con % se crea su regla general', nuevo.s === 201 && (await reglas(nuevo.j.id)).length === 1 && (await reglas(nuevo.j.id))[0].p === 40, { s: nuevo.s, r: await reglas(nuevo.j.id) });
    await req('PUT', `/odontologos/${nuevo.j.id}`, { comisionPorcentaje: 35 }, A);
    P('al editar se actualiza la misma regla (no duplica)', (await reglas(nuevo.j.id)).length === 1 && (await reglas(nuevo.j.id))[0].p === 35);
    await req('PUT', `/odontologos/${nuevo.j.id}`, { telefono: '0900 1' }, A);
    P('editar sin el campo no toca la comisión', (await reglas(nuevo.j.id))[0].p === 35);
    P('porcentaje fuera de rango da 400', (await req('PUT', `/odontologos/${nuevo.j.id}`, { comisionPorcentaje: 150 }, A)).s === 400);
    const sinPct = (await req('POST', '/odontologos', { nombre: `Dr. Sin comisión ${suf}` }, A)).j;
    P('sin % no se inventa ninguna regla', (await reglas(sinPct.id)).length === 0);
    pm = (await req('GET', '/clinica/puesta-en-marcha', undefined, A)).j;
    it = pm.items.find((i) => i.id === 'comisiones');
    P('puesta en marcha cuenta odontólogos sin comisión', it && !it.ok && /sin porcentaje/.test(it.detalle), it);

    // Limpieza: odontólogos de prueba inactivos
    await db.query('UPDATE odontologos SET activo=false WHERE id = ANY($1)', [[nuevo.j.id, sinPct.id]]);
    await db.query('UPDATE tratamientos SET activo=false WHERE clinica_id=1 AND nombre LIKE $1', [`% ${suf}`]);
  } catch (e) { console.error(e); res.push(false); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
