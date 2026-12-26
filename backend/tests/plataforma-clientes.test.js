// Panel de plataforma como gestión de clientes: resumen, ficha de cada clínica,
// datos de contacto y notas, nueva clave del admin y cierre de sesiones.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. El admin de la clínica 1 es proveedor.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const login = async (u, p, slug) => { await db.query('DELETE FROM login_intentos'); return req('POST', '/auth/login', { username: u, password: p, ...(slug ? { clinicaSlug: slug } : {}) }); };
const SLUG = `cliente-${Date.now() % 100000000}`;

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  let id;
  try {
    const A = (await login('admin', 'admin')).j.accessToken;
    const R = (await login('recep1', 'clave123')).j.accessToken;

    // Permisos: solo el proveedor
    P('recepción no ve el resumen', (await req('GET', '/plataforma/resumen', undefined, R)).s === 403);
    P('recepción no ve la ficha de una clínica', (await req('GET', '/plataforma/clinicas/1', undefined, R)).s === 403);
    P('recepción no puede pedir clave nueva', (await req('POST', '/plataforma/clinicas/1/clave-admin', {}, R)).s === 403);
    P('sin sesión no entra al resumen', (await req('GET', '/plataforma/resumen')).s === 401);

    const alta = await req('POST', '/plataforma/clinicas', { nombre: 'Cliente de Prueba', slug: SLUG, plan: 'base', mensualidad: 290000 }, A);
    id = alta.j && alta.j.id;
    P('alta de clínica para la prueba', alta.s === 200 && id, alta);

    // Resumen
    const r1 = (await req('GET', '/plataforma/resumen', undefined, A)).j;
    P('resumen con totales', r1 && Number.isInteger(r1.clinicas) && Number.isInteger(r1.activas) && typeof r1.mensualEsperado === 'number' && Array.isArray(r1.porPlan) && r1.porPlan.length === 4, r1);
    P('la clínica nueva (sin pagos) figura con deuda o al día según su alta', r1.conDeuda.every((c) => c.deuda > 0));

    // Datos del cliente
    P('teléfono inválido se rechaza', (await req('PUT', `/plataforma/clinicas/${id}`, { contactoTelefono: 'llamame<script>' }, A)).s === 400);
    P('correo inválido se rechaza', (await req('PUT', `/plataforma/clinicas/${id}`, { contactoCorreo: 'no-es-correo' }, A)).s === 400);
    P('fecha de prueba inválida se rechaza', (await req('PUT', `/plataforma/clinicas/${id}`, { pruebaHasta: '2026-13-40' }, A)).s === 400);
    const finPrueba = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const ed = await req('PUT', `/plataforma/clinicas/${id}`, { contactoNombre: 'Dra. Ana Prueba', contactoTelefono: '0981 123 456', contactoCorreo: 'ana@ejemplo.com', notas: 'Paga por transferencia los días 5.', pruebaHasta: finPrueba }, A);
    P('guarda contacto, notas y prueba', ed.s === 200 && ed.j.contactoNombre === 'Dra. Ana Prueba' && ed.j.enPrueba === true, ed);

    // Las fechas vuelven tal como se cargaron (antes salían un día antes y cada guardado le sacaba un día a la prueba).
    P('el fin de la prueba vuelve igual', ed.j.pruebaHasta === finPrueba, ed.j.pruebaHasta);
    const otra = await req('PUT', `/plataforma/clinicas/${id}`, { contactoNombre: 'Dra. Ana Prueba', pruebaHasta: ed.j.pruebaHasta }, A);
    P('guardar de nuevo no le saca días', otra.j.pruebaHasta === finPrueba && (await db.query('SELECT prueba_hasta::text AS f FROM clinicas WHERE id=$1', [id])).rows[0].f === finPrueba, otra.j.pruebaHasta);
    const hoyPy = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.DOVA_TZ || 'America/Asuncion' }).format(new Date());
    const ultimo = await req('PUT', `/plataforma/clinicas/${id}`, { pruebaHasta: hoyPy }, A);
    P('el último día todavía está en prueba', ultimo.j.enPrueba === true && ultimo.j.pruebaHasta === hoyPy, ultimo.j);
    const pg = await req('POST', `/plataforma/clinicas/${id}/pagos`, { periodo: hoyPy.slice(0, 7), monto: 190000, fechaPago: hoyPy }, A);
    const cm = (await req('GET', `/plataforma/cobros?mes=${hoyPy.slice(0, 7)}`, undefined, A)).j; const fila = (cm.clinicas || cm.filas || cm.lista || []).find((x) => x.id === id);
    P('el pago figura con la fecha en que se hizo', pg.s < 300 && fila && fila.pago && fila.pago.fechaPago === hoyPy, { pg, fila });
    await db.query('DELETE FROM suscripcion_pagos WHERE clinica_id=$1', [id]);
    await req('PUT', `/plataforma/clinicas/${id}`, { pruebaHasta: finPrueba }, A);

    // Ficha
    const f = await req('GET', `/plataforma/clinicas/${id}`, undefined, A);
    P('ficha de la clínica', f.s === 200 && f.j.nombre === 'Cliente de Prueba' && f.j.notas.includes('transferencia') && f.j.contactoCorreo === 'ana@ejemplo.com', f);
    P('la ficha trae uso en números', f.j.uso && Number.isInteger(f.j.uso.pacientes) && Number.isInteger(f.j.uso.turnos30), f.j.uso);
    P('la ficha trae usuarios con su rol', Array.isArray(f.j.usuarios) && f.j.usuarios.some((u) => u.principal && u.usuario === 'admin' && u.rol), f.j.usuarios);
    P('la ficha trae el historial del panel', f.j.historial.some((h) => h.accion === 'clinica_creada') && f.j.historial.some((h) => h.accion === 'clinica_editada'), f.j.historial);
    P('la auditoría no guarda las notas completas', !JSON.stringify(f.j.historial).includes('transferencia'));
    P('la ficha no trae datos de pacientes', !JSON.stringify(f.j).match(/"(ci|apellido|fecha_nacimiento|telefono_paciente)"/));
    P('ficha de clínica inexistente: 404', (await req('GET', '/plataforma/clinicas/999999', undefined, A)).s === 404);
    P('id que no es número: 404', (await req('GET', '/plataforma/clinicas/abc', undefined, A)).s === 404);
    const r2 = (await req('GET', '/plataforma/resumen', undefined, A)).j;
    P('el resumen cuenta la prueba por vencer', r2.pruebaPorVencer.some((c) => c.id === id), r2.pruebaPorVencer);

    // Nueva clave del admin principal
    const c1 = await req('POST', `/plataforma/clinicas/${id}/clave-admin`, {}, A);
    P('genera clave temporal para el admin', c1.s === 200 && /^Dova-/.test(c1.j.claveTemporal) && c1.j.usuario === 'admin', c1);
    P('la clave vieja deja de andar', (await login('admin', alta.j.claveTemporal, SLUG)).s === 401);
    const L = await login('admin', c1.j.claveTemporal, SLUG);
    P('entra con la clave nueva', L.s === 200 && L.j.accessToken, L);
    const quedo = (await db.query("SELECT debe_cambiar_clave FROM usuarios WHERE clinica_id=$1 AND username='admin'", [id])).rows[0];
    P('le pide cambiarla al entrar', quedo.debe_cambiar_clave === true);
    P('no se puede blanquear la propia clave desde el panel', (await req('POST', '/plataforma/clinicas/1/clave-admin', {}, A)).s === 404);

    // Cerrar sesiones de la clínica
    await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE clinica_id=$1", [id]);
    const T = (await login('admin', c1.j.claveTemporal, SLUG)).j.accessToken;
    P('antes de cerrar, la sesión del cliente anda', (await req('GET', '/clinica/plan', undefined, T)).s === 200);
    const cs = await req('POST', `/plataforma/clinicas/${id}/cerrar-sesiones`, {}, A);
    P('cierra las sesiones de la clínica', cs.s === 200 && cs.j.usuarios >= 1, cs);
    P('la sesión del cliente queda cortada', (await req('GET', '/clinica/plan', undefined, T)).s === 401);
    P('la sesión del proveedor sigue andando', (await req('GET', '/plataforma/resumen', undefined, A)).s === 200);
  } catch (e) { P('error inesperado', false, e.message); } finally {
    // La auditoría es inmutable: la clínica de prueba no se puede borrar. Queda suspendida y como
    // demostración para que no cuente en los números del panel (igual que plataforma.test.js).
    if (id) await db.query("UPDATE clinicas SET activa=false, suspendida_motivo='prueba', config=jsonb_set(COALESCE(config,'{}'),'{demo}','true') WHERE id=$1", [id]).catch(() => {});
    const ok = res.filter(Boolean).length; console.log(`\n${ok}/${res.length}`);
    await db.end(); process.exit(ok === res.length ? 0 : 1);
  }
})();
