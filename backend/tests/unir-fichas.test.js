// Cédula sin puntos (0094) y unir fichas repetidas (0095): todo pasa a la ficha que queda, la plata cierra y se puede deshacer.
//   DOVA_URL=… DATABASE_URL=… node tests/unir-fichas.test.js
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = `${process.env.DOVA_URL || 'http://localhost:4000'}/api`;
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 600)); };
const q = async (s, p) => (await db.query(s, p)).rows; const q1 = async (s, p) => (await q(s, p))[0];
const req = async (m, r, b, T) => { const x = await fetch(B + r, { method: m, headers: { 'Content-Type': 'application/json', ...(T ? { Authorization: `Bearer ${T}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); const t = await x.text(); let j; try { j = JSON.parse(t); } catch (_e) { j = t; } return { s: x.status, j }; };
const FIRMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

(async () => {
  await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
  const login = async (d) => (await req('POST', '/auth/login', d)).j;
  const l = await login({ username: 'admin', password: 'admin', clinicaSlug: 'dova' }); const A = l.accessToken || (await login({ username: 'admin', password: 'admin' })).accessToken;
  const suf = String(Date.now()).slice(-7); const N = `Unida${suf}`;
  const crear = async (d) => req('POST', '/pacientes', { nombre: 'Lía', apellido: N, ...d }, A);
  const saldo = async (id) => Number((await q1('SELECT COALESCE(sum(debe-haber),0) AS s FROM dova_cuenta WHERE paciente_id=$1', [id])).s);
  try {
    // ---- Cédula ----
    const conPuntos = `${suf[0]}.${suf.slice(1, 4)}.${suf.slice(4)}`;
    const a = await crear({ ci: conPuntos, telefono: `0981${suf.slice(1)}`, alergias: 'Penicilina', observaciones: 'Prefiere la mañana' });
    P('la cédula con puntos se guarda sin puntos', a.s === 201 && a.j.ci === suf, a);
    P('la misma cédula sin puntos ya existe', (await crear({ ci: suf })).s === 409);
    P('la misma cédula con espacios ya existe', (await crear({ ci: suf.split('').join(' ') })).s === 409);
    P('editar con la cédula escrita con puntos no choca con sí mismo', (await req('PUT', `/pacientes/${a.j.id}`, { ci: conPuntos, ciudad: 'Lambaré' }, A)).s === 200);
    const directa = await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES (1,'Directa',$1,$2) RETURNING ci", [N, `9.${suf}`]);
    P('la base también la limpia', directa.ci === `9${suf}`, directa);
    const busca = await req('GET', `/pacientes?q=${encodeURIComponent(conPuntos)}`, undefined, A);
    P('se encuentra buscando con puntos', (busca.j.data || busca.j).some((p) => p.id === a.j.id), busca.j);

    // ---- Dos fichas con de todo ----
    const b = await crear({ telefono: `0981 ${suf.slice(1)}`, alergias: 'Látex', email: 'lia@ejemplo.com', medicamentos: 'Enalapril' });
    const X = a.j.id; const Y = b.j.id;
    const odo = (await q1('SELECT id FROM odontologos WHERE clinica_id=1 AND activo ORDER BY id LIMIT 1')).id;
    const trat = (await q1("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES (1,$1,200000) RETURNING id", [`Trat ${N}`])).id;
    const pago = async (id, monto) => req('POST', '/pagos', { pacienteId: id, monto, metodo: 'efectivo', concepto: 'Unir' }, A);
    const pres = async (id) => { const r = await req('POST', '/presupuestos', { pacienteId: id, pacienteCi: id === Y ? `8${suf}` : undefined, odontologoId: odo, items: [{ tratamientoId: trat, descripcion: 'x', cantidad: 1, precioUnitario: 200000 }] }, A); const u = await db.query("UPDATE presupuestos SET estado='aceptado' WHERE id=$1", [r.j.id]); return u.rowCount ? r.j.id : r; };
    const pX = await pres(X); const pY = await pres(Y); await pago(X, 50000); await pago(Y, 120000);
    await db.query("INSERT INTO ajustes_cuenta (clinica_id, paciente_id, tipo, monto, motivo) VALUES (1,$1,'recargo',30000,'Saldo anterior')", [Y]);
    await db.query('INSERT INTO historia_clinica (clinica_id, paciente_id, fecha, procedimiento) VALUES (1,$1,current_date,$2)', [Y, 'Control']);
    await db.query("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, fecha, hora_inicio, duracion_minutos, estado, motivo) VALUES (1,$1,$2,current_date + 200,'07:00',30,'reservado','Unir')", [Y, odo]);
    // Odontograma: la misma cara en las dos (más nueva la de Y) y una pieza que solo tiene Y.
    await db.query("INSERT INTO odontograma_piezas (clinica_id, paciente_id, pieza, superficie, estado, actualizado_en) VALUES (1,$1,'16','oclusal_incisal','caries',now() - interval '30 days'), (1,$2,'16','oclusal_incisal','restauracion',now()), (1,$2,'26','general','ausente',now()), (1,$1,'11','general','corona',now())", [X, Y]);
    const rt = (await q('SELECT id FROM recall_tipos WHERE clinica_id=1 ORDER BY id LIMIT 2')).map((x) => x.id);
    if (rt.length === 2) await db.query("INSERT INTO paciente_recalls (clinica_id, paciente_id, recall_tipo_id, intervalo_meses, ultima_fecha, proxima_fecha, estado) VALUES (1,$1,$3,6,'2025-01-10','2025-07-10','activo'),(1,$2,$3,6,'2026-06-10','2026-12-10','activo'),(1,$2,$4,12,'2026-05-01','2027-05-01','activo')", [X, Y, ...rt]);
    const k = (await req('POST', '/clinico/consentimientos', { pacienteId: Y, procedimiento: 'Extracción', texto: 'Autorizo la extracción de la pieza indicada.' }, A)).j;
    const firma = await req('POST', `/clinico/consentimientos/${k.id}/firmar`, { firmaPaciente: FIRMA, acepta: true }, A);
    P('hay un consentimiento firmado en la que se une', firma.s < 300, firma);
    await db.query("INSERT INTO web_cuentas (clinica_id, paciente_id, email, clave_hash, activa) VALUES (1,$1,$2,'x',true)", [Y, `u${suf}@ejemplo.com`]);
    const hijo = (await crear({ nombre: 'Hijo', responsablePacienteId: Y })).j.id;
    const foto = async (id) => ({ saldo: await saldo(id), t: Object.fromEntries((await q("SELECT 'pagos' t, count(*)::int n FROM pagos WHERE paciente_id=$1 UNION ALL SELECT 'turnos', count(*)::int FROM turnos WHERE paciente_id=$1 UNION ALL SELECT 'historia', count(*)::int FROM historia_clinica WHERE paciente_id=$1 UNION ALL SELECT 'odo', count(*)::int FROM odontograma_piezas WHERE paciente_id=$1 UNION ALL SELECT 'recalls', count(*)::int FROM paciente_recalls WHERE paciente_id=$1 UNION ALL SELECT 'consent', count(*)::int FROM consentimientos WHERE paciente_id=$1 UNION ALL SELECT 'web', count(*)::int FROM web_cuentas WHERE paciente_id=$1", [id])).map((x) => [x.t, x.n])), f: await q1('SELECT ci, telefono, email, alergias, medicamentos, observaciones, activo, unida_a FROM pacientes WHERE id=$1', [id]), odo: await q('SELECT pieza, superficie, estado FROM odontograma_piezas WHERE paciente_id=$1 ORDER BY 1,2', [id]), rec: await q('SELECT recall_tipo_id, ultima_fecha::text, proxima_fecha::text FROM paciente_recalls WHERE paciente_id=$1 ORDER BY 1', [id]) });
    const fx = await foto(X); const fy = await foto(Y);
    P('cada ficha con su deuda', fx.saldo === 150000 && fy.saldo === 110000, [fx.saldo, fy.saldo, pX, pY]);

    // ---- Detectar ----
    const rep = await req('GET', '/pacientes/repetidos', undefined, A);
    P('con cédulas distintas no se propone sola', rep.s === 200 && !rep.j.pares.some((p) => [p.a.id, p.b.id].includes(Y) && [p.a.id, p.b.id].includes(X)), rep.j.pares);
    const c1 = await crear({ nombre: 'Rosa', telefono: `0971${suf.slice(1)}` }); const c2 = await crear({ nombre: 'rosa ', telefono: `+595 971 ${suf.slice(1)}` });
    const rep2 = (await req('GET', '/pacientes/repetidos', undefined, A)).j.pares.find((p) => [p.a.id, p.b.id].includes(c1.j.id) && [p.a.id, p.b.id].includes(c2.j.id));
    P('mismo nombre y teléfono escritos distinto: se propone', rep2 && rep2.motivo === 'Mismo nombre y teléfono', rep2);
    await req('POST', '/pacientes/repetidos/distintos', { a: c2.j.id, b: c1.j.id }, A);
    P('«no son la misma persona» no se vuelve a proponer', !(await req('GET', '/pacientes/repetidos', undefined, A)).j.pares.some((p) => p.a.id === c1.j.id && p.b.id === c2.j.id));

    // ---- Vista previa y unión ----
    const v = await req('GET', `/pacientes/${X}/unir/${Y}`, undefined, A);
    P('la vista previa dice cuánto va a deber', v.s === 200 && v.j.saldoFinal === 260000 && v.j.cedulasDistintas === true, v.j);
    P('con cédulas distintas pide confirmar', (await req('POST', `/pacientes/${X}/unir`, { otroId: Y }, A)).s === 409);
    P('no se une consigo misma', (await req('POST', `/pacientes/${X}/unir`, { otroId: X }, A)).s === 400);
    const u = await req('POST', `/pacientes/${X}/unir`, { otroId: Y, cedulasDistintas: true }, A); const gx = await foto(X); const gy = await foto(Y);
    P('une las fichas', u.s === 200 && u.j.registros > 5, u);
    P('la deuda es la suma exacta', gx.saldo === 260000 && gy.saldo === 0, [gx.saldo, gy.saldo]);
    P('la ficha muestra ese saldo', Number((await req('GET', `/pagos/paciente/${X}/resumen`, undefined, A)).j.saldoPendiente) === 260000);
    P('pasan cobros, turnos e historia', gx.t.pagos === 2 && gx.t.turnos === 1 && gx.t.historia === fx.t.historia + fy.t.historia && gy.t.pagos === 0 && gy.t.turnos === 0, [gx.t, gy.t]);
    P('odontograma: vale lo último y no se pierde nada', JSON.stringify(gx.odo) === JSON.stringify([{ pieza: '11', superficie: 'general', estado: 'corona' }, { pieza: '16', superficie: 'oclusal_incisal', estado: 'restauracion' }, { pieza: '26', superficie: 'general', estado: 'ausente' }]), gx.odo);
    if (rt.length === 2) P('controles: uno por tipo, con la última fecha', gx.rec.length === 2 && gx.rec[0].ultima_fecha === '2026-06-10' && gx.rec[0].proxima_fecha === '2026-12-10', gx.rec);
    P('las alergias se suman', /Penicilina/.test(gx.f.alergias) && /Látex/.test(gx.f.alergias) && gx.f.medicamentos === 'Enalapril', gx.f);
    P('completa lo que faltaba y conserva lo suyo', gx.f.email === 'lia@ejemplo.com' && gx.f.ci === suf && gx.f.observaciones === 'Prefiere la mañana', gx.f);
    const ks = (await req('GET', `/clinico/consentimientos/paciente/${X}`, undefined, A)).j;
    P('el consentimiento firmado pasa y su firma sigue siendo válida', Array.isArray(ks) && ks.length === 1 && ks[0].verificado === true, ks);
    P('sin unir, un consentimiento firmado no se puede mover', await db.query('UPDATE consentimientos SET paciente_id=$1 WHERE id=$2', [Y, k.id]).then(() => false, () => true));
    P('la cuenta web pasa', gx.t.web === 1 && gy.t.web === 0);
    P('el hijo queda a cargo de la ficha que queda', (await q1('SELECT responsable_paciente_id AS r FROM pacientes WHERE id=$1', [hijo])).r === X);
    const lista = await req('GET', `/pacientes?q=${N}&pageSize=50`, undefined, A);
    P('la unida ya no aparece en Pacientes ni en eliminados', !(lista.j.data || lista.j).some((p) => p.id === Y) && !((await req('GET', `/pacientes?q=${N}&eliminados=true`, undefined, A)).j.data || []).some((p) => p.id === Y));
    P('la ficha unida avisa cuál es la actual', (await req('GET', `/pacientes/${Y}`, undefined, A)).j.unida_a === X);
    P('no se puede restaurar por fuera', (await req('POST', `/pacientes/${Y}/restaurar`, {}, A)).s === 409);
    P('no se une dos veces', (await req('POST', `/pacientes/${X}/unir`, { otroId: Y, cedulasDistintas: true }, A)).s === 409);

    // ---- Después de unir se sigue trabajando y se deshace ----
    await pago(X, 10000); await req('PUT', `/pacientes/${X}`, { email: 'nuevo@ejemplo.com' }, A);
    const z = await req('POST', `/pacientes/uniones/${u.j.unionId}/deshacer`, {}, A); const hx = await foto(X); const hy = await foto(Y);
    P('se deshace', z.s === 200, z);
    P('cada una recupera su deuda (el cobro nuevo queda en la principal)', hx.saldo === 140000 && hy.saldo === 110000, [hx.saldo, hy.saldo]);
    P('la que se había unido vuelve igual', JSON.stringify({ ...hy, f: { ...hy.f } }) === JSON.stringify(fy), [hy, fy]);
    P('la principal recupera lo suyo', JSON.stringify(hx.odo) === JSON.stringify(fx.odo) && JSON.stringify(hx.rec) === JSON.stringify(fx.rec) && hx.f.alergias === 'Penicilina' && !hx.f.medicamentos, hx);
    P('lo que se cambió después no se pisa', hx.f.email === 'nuevo@ejemplo.com', hx.f);
    const ky = (await req('GET', `/clinico/consentimientos/paciente/${Y}`, undefined, A)).j;
    P('el consentimiento vuelve con su firma válida', ky.length === 1 && ky[0].verificado === true, ky);
    P('el hijo vuelve a su responsable', (await q1('SELECT responsable_paciente_id AS r FROM pacientes WHERE id=$1', [hijo])).r === Y);
    P('no se deshace dos veces', (await req('POST', `/pacientes/uniones/${u.j.unionId}/deshacer`, {}, A)).s === 409);
    P('queda en auditoría', Number((await q1("SELECT count(*) n FROM auditoria WHERE accion IN ('unir_fichas','separar_fichas') AND entidad_id::text=$1", [String(X)])).n) === 2);

    // ---- A la vez ----
    const dos = await Promise.all([req('POST', `/pacientes/${X}/unir`, { otroId: Y, cedulasDistintas: true }, A), req('POST', `/pacientes/${Y}/unir`, { otroId: X, cedulasDistintas: true }, A), pago(Y, 5000)]);
    P('dos personas uniendo al revés: una sola gana', dos.slice(0, 2).filter((x) => x.s === 200).length === 1, dos.map((x) => x.s));
    P('y la plata sigue cerrando', (await saldo(X)) + (await saldo(Y)) === 250000 - (dos[2].s < 300 ? 5000 : 0), [await saldo(X), await saldo(Y), dos[2].s]);

    // ---- Otra clínica ----
    const otra = (await q1('SELECT id FROM pacientes WHERE clinica_id<>1 AND activo LIMIT 1'));
    if (otra) P('no se une con un paciente de otra clínica', (await req('POST', `/pacientes/${c1.j.id}/unir`, { otroId: otra.id }, A)).s === 404 && (await req('GET', `/pacientes/${c1.j.id}/unir/${otra.id}`, undefined, A)).s === 404);
    P('sin sesión: 401', (await req('GET', '/pacientes/repetidos')).s === 401);
    P('datos raros: 400', (await req('POST', `/pacientes/${c1.j.id}/unir`, { otroId: '1; DROP' }, A)).s === 400);
  } catch (e) { P('error inesperado', false, e.stack || e.message); } finally { await db.end(); }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
