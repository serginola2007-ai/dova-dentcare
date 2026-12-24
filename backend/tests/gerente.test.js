// Rol Gerente: gestiona todo en SU clínica, puede ser además odontólogo, y nunca ve el panel
// de DOVA ni otra clínica. Requiere DATABASE_URL (dova_sim, con seed) y DOVA_URL.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
(async () => {
  const usuarios = [];
  try {
    await db.query('DELETE FROM login_intentos'); await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const suf = Date.now() % 1000000;
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    // Clínica nueva creada desde el panel
    const nueva = (await req('POST', '/plataforma/clinicas', { nombre: `Gerencia ${suf}`, slug: `gerencia-${suf}`, plan: 'premium' }, A)).j;
    const cid = nueva.id; const slug = nueva.slug;
    const hash = (await db.query("SELECT password_hash h FROM usuarios WHERE username='admin' AND clinica_id=1")).rows[0].h;
    await db.query("UPDATE usuarios SET password_hash=$2, debe_cambiar_clave=false WHERE clinica_id=$1 AND username='admin'", [cid, hash]);
    const adm = (await req('POST', '/auth/login', { username: 'admin', password: 'admin', clinicaSlug: slug })).j.accessToken;
    const roles = (await req('GET', '/usuarios/roles', undefined, adm)).j;
    const rol = roles.find((r) => r.codigo === 'gerente');
    P('una clínica nueva ya trae el rol Gerente (de sistema)', rol && rol.es_sistema && rol.nombre === 'Gerente', roles);
    const faltan = (await db.query("SELECT count(*)::int n FROM clinicas c WHERE NOT EXISTS (SELECT 1 FROM roles r WHERE r.clinica_id=c.id AND r.codigo='gerente')")).rows[0].n;
    P('el seed lo agregó a todas las clínicas que ya existían', faltan === 0, faltan);

    // Lo crea el administrador, vinculado a un odontólogo
    const odo = (await req('POST', '/odontologos', { nombre: 'Dra. Dueña' }, adm)).j;
    const otro = (await req('POST', '/odontologos', { nombre: 'Dr. Empleado' }, adm)).j;
    const alta = await req('POST', '/usuarios', { nombre: 'Dra. Dueña', username: 'gerente', password: 'Consultorio#Lapacho27', rolId: rol.id, odontologoId: odo.id }, adm);
    P('se crea un gerente vinculado a un odontólogo', alta.s === 201 || alta.s === 200, alta);
    usuarios.push(alta.j.id);
    await db.query('UPDATE usuarios SET debe_cambiar_clave=false WHERE id=$1', [alta.j.id]);
    const lg = (await req('POST', '/auth/login', { username: 'gerente', password: 'Consultorio#Lapacho27', clinicaSlug: slug })).j;
    const G = lg.accessToken; const permisos = lg.permisos || lg.usuario.permisos;
    const delAdmin = (await req('POST', '/auth/login', { username: 'admin', password: 'admin', clinicaSlug: slug })).j; const pa = delAdmin.permisos || delAdmin.usuario.permisos;
    P('tiene los mismos permisos que el administrador de su clínica', pa.length > 50 && pa.every((x) => permisos.includes(x)) && permisos.length === pa.length, { g: permisos.length, a: pa.length });

    // Gestiona lo administrativo y lo clínico
    for (const u of ['/usuarios', '/usuarios/roles', '/clinica', '/clinica/plan', '/facturacion/config', '/finanzas/antiguedad-deuda', '/finanzas/comision-reglas', '/finanzas/rentabilidad?desde=2026-01-01&hasta=2026-12-31', '/reportes/dashboard/alertas', '/inventario/kits', '/seguimiento/panel', '/pendientes', '/pendientes/mi-dia', '/agenda?desde=2026-12-01&hasta=2026-12-31']) {
      const r = await req('GET', u, undefined, G); P(`entra a ${u.split('?')[0]}`, r.s === 200, r);
    }
    const pac = (await req('POST', '/pacientes', { nombre: 'Paciente', apellido: 'Gerencia', ci: String(8500000 + suf), telefono: '0900 1' }, G)).j;
    const f = (await db.query('SELECT (current_date+7)::text d')).rows[0].d;
    for (const [o, h] of [[odo.id, '09:00'], [otro.id, '10:00']]) await db.query("INSERT INTO turnos (clinica_id,paciente_id,odontologo_id,fecha,hora_inicio,duracion_minutos,estado) VALUES ($1,$2,$3,$4,$5,30,'reservado')", [cid, pac.id, o, f, h]);
    const ag = (await req('GET', `/agenda?desde=${f}&hasta=${f}`, undefined, G)).j; const lista = Array.isArray(ag) ? ag : ag.items;
    P('aunque sea odontólogo, ve los turnos de todos', lista.length === 2, lista.length);
    const fac = await req('POST', '/facturacion', { pacienteId: pac.id, odontologoId: otro.id, condicion: 'contado', metodoPago: 'efectivo', items: [{ descripcion: 'Limpieza', cantidad: 1, precioUnitario: 1000, tasaIva: 10 }] }, G);
    P('ve facturas de otros odontólogos', fac.s === 201 && (await req('GET', `/facturacion/${fac.j.id}`, undefined, G)).s === 200, fac);
    const recep = roles.find((r) => r.codigo === 'recepcion');
    const emp = await req('POST', '/usuarios', { nombre: 'Empleada', username: 'empleada', password: 'Consultorio#Lapacho28', rolId: recep.id }, G);
    P('puede crear usuarios de su equipo', emp.s < 300, emp); if (emp.j) usuarios.push(emp.j.id);

    // Límites
    for (const u of ['/plataforma/clinicas', '/plataforma/resumen', '/plataforma/sistema', `/plataforma/clinicas/${cid}`]) P(`no entra al panel de DOVA (${u})`, (await req('GET', u, undefined, G)).s === 403);
    P('no tiene el permiso del panel', !permisos.includes('plataforma.manage'));
    P('no puede ingresar a otra clínica como soporte', (await req('POST', '/soporte/ingresar/1', {}, G)).s === 403);
    const ajeno = (await db.query('SELECT id FROM pacientes WHERE clinica_id=1 LIMIT 1')).rows[0].id;
    P('no ve pacientes de otra clínica', (await req('GET', `/pacientes/${ajeno}`, undefined, G)).s === 404);
    const idAdm = (await db.query("SELECT id FROM usuarios WHERE clinica_id=$1 AND username='admin'", [cid])).rows[0].id;
    P('no puede tocar al administrador', (await req('PUT', `/usuarios/${idAdm}`, { nombre: 'X' }, G)).s === 403);
    const rolAdm = roles.find((r) => r.codigo === 'admin');
    P('no puede crear administradores', (await req('POST', '/usuarios', { nombre: 'Otro', username: 'otroadm', password: 'Consultorio#Lapacho29', rolId: rolAdm.id }, G)).s === 403);
    P('no puede cambiar su propio rol', (await req('PUT', `/usuarios/${alta.j.id}`, { rolId: rolAdm.id }, G)).s === 403);
    const menos = permisos.filter((x) => x !== 'usuarios.manage');
    P('el administrador le puede recortar permisos al rol', (await req('PUT', `/usuarios/roles/${rol.id}/permisos`, { permisos: menos }, adm)).s < 300 || (await req('PUT', `/usuarios/roles/${rol.id}`, { permisos: menos }, adm)).s < 300);
    await db.query('UPDATE clinicas SET activa=false WHERE id=$1', [cid]);
  } catch (e) { console.error(e); res.push(false); }
  const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length} OK`);
  await db.end(); process.exit(ok === res.length ? 0 : 1);
})();
