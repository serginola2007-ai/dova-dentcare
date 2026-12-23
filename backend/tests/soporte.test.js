// Acceso de soporte del dueño de DOVA a una clínica, SOLO con permiso de esa clínica.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. El admin de la clínica 1 es proveedor.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const login = async (u, p, slug) => { await db.query('DELETE FROM login_intentos'); return req('POST', '/auth/login', { username: u, password: p, ...(slug ? { clinicaSlug: slug } : {}) }); };
const SLUG = `soporte-${Date.now() % 100000000}`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  let id;
  try {
    const A = (await login('admin', 'admin')).j.accessToken;
    const R = (await login('recep1', 'clave123')).j.accessToken;
    const alta = await req('POST', '/plataforma/clinicas', { nombre: 'Clínica Soporte Prueba', slug: SLUG, plan: 'base', mensualidad: 290000 }, A);
    id = alta.j && alta.j.id;
    P('alta de clínica para la prueba', alta.s === 200 && id, alta);
    await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE clinica_id=$1 AND username='admin'", [id]);
    await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES ($1, 'Paciente', 'DeLaOtra', '777001')", [id]);
    const CA = (await login('admin', alta.j.claveTemporal, SLUG)).j.accessToken;
    P('el admin de la otra clínica entra', !!CA);

    // Sin permiso de la clínica no se entra
    const sin = await req('POST', `/soporte/ingresar/${id}`, {}, A);
    P('sin permiso de la clínica: no entra', sin.s === 403 && JSON.stringify(sin.j).includes('SOPORTE_NO_HABILITADO'), sin);
    P('la ficha del panel dice que no está habilitado', (await req('GET', `/plataforma/clinicas/${id}`, undefined, A)).j.soporteHasta === null);
    P('recepción no puede habilitar el acceso', (await req('PUT', '/soporte/clinica', { horas: 4 }, R)).s === 403);
    P('horas inválidas se rechazan', (await req('PUT', '/soporte/clinica', { horas: 5 }, CA)).s === 400);
    P('un admin que no es proveedor no puede entrar a otra clínica', (await req('POST', '/soporte/ingresar/1', {}, CA)).s === 403);
    P('id raro: 404', (await req('POST', '/soporte/ingresar/abc', {}, A)).s === 404);
    P('a la cuenta de DOVA no se entra como soporte (no es una clínica)', (await req('POST', '/soporte/ingresar/1', {}, A)).s === 404);

    // La clínica habilita
    const hab = await req('PUT', '/soporte/clinica', { horas: 4 }, CA);
    P('el admin de la clínica habilita 4 horas', hab.s === 200 && hab.j.habilitado && new Date(hab.j.hasta) > new Date(), hab);
    P('el panel ve el permiso', !!(await req('GET', `/plataforma/clinicas/${id}`, undefined, A)).j.soporteHasta);

    const ent = await req('POST', `/soporte/ingresar/${id}`, {}, A);
    P('con permiso entra', ent.s === 200 && ent.j.clinica.id === id && ent.j.soporte.clinicaId === id, ent);
    P('adentro tiene permisos de admin de esa clínica y no los del panel', ent.j.permisos.includes('pacientes.view') && !ent.j.permisos.includes('plataforma.manage'));
    const pac = await req('GET', '/pacientes?pageSize=50', undefined, A);
    const lista = pac.j.data || pac.j.items || pac.j;
    P('ve los pacientes de ESA clínica', pac.s === 200 && lista.some((p) => p.ci === '777001') && lista.every((p) => p.clinica_id === undefined || p.clinica_id === id), pac.s);
    P('adentro no usa el panel de plataforma', (await req('GET', '/plataforma/resumen', undefined, A)).s === 403);
    P('adentro no puede darse más tiempo', (await req('PUT', '/soporte/clinica', { horas: 72 }, A)).s === 403);
    P('estado: está adentro', (await req('GET', '/soporte/estado', undefined, A)).j.soporte.clinicaId === id);
    const aud = (await db.query("SELECT accion, usuario_nombre FROM auditoria WHERE clinica_id=$1 AND accion IN ('soporte_habilitado','soporte_ingreso')", [id])).rows;
    P('queda en el historial de la clínica', aud.some((x) => x.accion === 'soporte_habilitado') && aud.some((x) => x.accion === 'soporte_ingreso' && /soporte de DOVA/.test(x.usuario_nombre)), aud);
    const av = (await db.query("SELECT 1 FROM notificaciones WHERE clinica_id=$1 AND titulo ILIKE '%soporte de DOVA%'", [id]).catch(() => ({ rowCount: -1 }))).rowCount;
    P('se avisa al administrador de la clínica', av > 0, av);
    const cfg = (await req('GET', '/soporte/clinica', undefined, CA)).j;
    P('la clínica ve que el soporte está adentro', cfg.habilitado && cfg.adentro, cfg);

    // La clínica quita el permiso: el soporte vuelve al panel
    P('el admin de la clínica quita el acceso', (await req('PUT', '/soporte/clinica', { horas: 0 }, CA)).s === 200);
    await espera(300);
    const corte = await req('GET', '/pacientes', undefined, A);
    P('al quitarlo, el soporte deja de ver la clínica', corte.s === 403 || (corte.s === 200 && !JSON.stringify(corte.j).includes('777001')), corte.s);
    const sal = await req('POST', '/soporte/salir', {}, A);
    P('volver al panel devuelve su clínica y su panel', sal.s === 200 && sal.j.clinica.id === 1 && sal.j.permisos.includes('plataforma.manage'), sal);
    P('de nuevo en el panel', (await req('GET', '/plataforma/resumen', undefined, A)).s === 200);
    const pac2 = await req('GET', '/pacientes?pageSize=200', undefined, A);
    P('de vuelta no ve pacientes de la otra clínica', !JSON.stringify(pac2.j).includes('777001'));

    // Permiso vencido
    await req('PUT', '/soporte/clinica', { horas: 1 }, CA);
    P('entra de nuevo', (await req('POST', `/soporte/ingresar/${id}`, {}, A)).s === 200);
    await db.query("UPDATE clinicas SET soporte_hasta = now() - interval '1 minute' WHERE id=$1", [id]);
    await espera(10500); // caché de sesiones
    const venc = await req('GET', '/pacientes', undefined, A);
    P('con el permiso vencido no sigue adentro', venc.s === 403 && JSON.stringify(venc.j).includes('SOPORTE_TERMINADO'), venc);
    P('y vuelve a su panel solo', (await req('GET', '/plataforma/resumen', undefined, A)).s === 200);
  } catch (e) { P('error inesperado', false, e.message); } finally {
    await db.query('UPDATE sesiones SET soporte_clinica_id=NULL WHERE soporte_clinica_id=$1', [id || 0]).catch(() => {});
    if (id) await db.query("UPDATE clinicas SET activa=false, soporte_hasta=NULL, suspendida_motivo='prueba', config=jsonb_set(COALESCE(config,'{}'),'{demo}','true') WHERE id=$1", [id]).catch(() => {});
    console.log(`\n${res.filter(Boolean).length}/${res.length}`);
    await db.end();
    process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
