// Actualizar precios de a muchos: vista previa, aplicar, redondeo, programado, deshacer
// (respetando cambios posteriores), listas de precios, permisos y que lo ya presupuestado no cambie.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. Usa la clínica 1 (admin/admin).
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const precio = async (id) => Number((await db.query('SELECT precio FROM tratamientos WHERE id=$1', [id])).rows[0].precio);
const { nuevoPrecio } = require('../src/modules/tratamientos/precios');

(async () => {
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const suf = Date.now() % 1000000; const cat = `Precios ${suf}`;
    const t = [];
    for (const [n, p] of [['Limpieza', 150000], ['Resina', 233000], ['Corona', 1200000]]) t.push((await req('POST', '/tratamientos', { nombre: `${n} ${suf}`, categoria: cat, precio: p }, A)).j);
    const [t1, t2, t3] = t;

    // Cálculo
    P('10% con redondeo a 1.000', nuevoPrecio(233000, { tipo: 'porcentaje', valor: 10, redondeo: 1000 }) === 256000);
    P('monto fijo negativo nunca baja de 0', nuevoPrecio(5000, { tipo: 'monto', valor: -10000, redondeo: 0 }) === 0);

    // Vista previa: no cambia nada
    const v = await req('POST', '/tratamientos/precios/vista-previa', { categoria: cat, tipo: 'porcentaje', valor: 10, redondeo: 5000 }, A);
    const f2 = v.j && v.j.filas.find((f) => f.tratamientoId === t2.id);
    P('vista previa lista solo la categoría', v.s === 200 && v.j.filas.length === 3, v.j);
    P('vista previa calcula y redondea (233.000 +10% a 5.000 = 255.000)', f2 && f2.actual === 233000 && f2.nuevo === 255000, f2);
    P('la vista previa no guarda nada', await precio(t2.id) === 233000);
    P('valor 0 da 400', (await req('POST', '/tratamientos/precios/vista-previa', { tipo: 'porcentaje', valor: 0 }, A)).s === 400);
    P('porcentaje absurdo da 400', (await req('POST', '/tratamientos/precios/vista-previa', { tipo: 'porcentaje', valor: 5000 }, A)).s === 400);

    // Presupuesto con el precio viejo
    const pac = (await req('POST', '/pacientes', { nombre: 'Precio', apellido: `Prueba ${suf}`, ci: String(8400000 + suf), telefono: '0900 444 111' }, A)).j;
    const pres = await req('POST', '/presupuestos', { pacienteId: pac.id, items: [{ tratamientoId: t2.id, descripcion: 'Resina', cantidad: 1, precioUnitario: 233000 }] }, A);

    // Aplicar solo a dos (se destildó la corona)
    const ap = await req('POST', '/tratamientos/precios/ajustes', { categoria: cat, tipo: 'porcentaje', valor: 10, redondeo: 5000, tratamientoIds: [t1.id, t2.id], motivo: 'Actualización anual' }, A);
    P('aplicar cambia solo los elegidos', ap.s === 200 && ap.j.cambiados === 2 && await precio(t1.id) === 165000 && await precio(t2.id) === 255000 && await precio(t3.id) === 1200000, { ap: ap.j, p: [await precio(t1.id), await precio(t2.id), await precio(t3.id)] });
    if (pres.s < 300) {
      const items = (await db.query('SELECT precio_unitario::float p FROM presupuesto_items WHERE presupuesto_id=$1', [pres.j.id])).rows;
      P('el presupuesto ya hecho conserva su precio', items[0] && items[0].p === 233000, items);
    } else P('presupuesto de control creado', false, pres);
    const aud = (await db.query("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND accion='precios_actualizados' AND entidad_id=$1", [ap.j.id])).rows[0].n;
    P('queda en la auditoría', aud === 1);
    P('ajeno a la clínica da 400', (await req('POST', '/tratamientos/precios/ajustes', { tipo: 'monto', valor: 1000, tratamientoIds: [999999999] }, A)).s === 400);

    // Deshacer respetando un cambio posterior
    await req('PUT', `/tratamientos/${t1.id}`, { precio: 170000 }, A);
    const dh = await req('POST', `/tratamientos/precios/ajustes/${ap.j.id}/deshacer`, undefined, A);
    P('deshacer vuelve atrás lo que no se tocó y respeta lo cambiado después', dh.s === 200 && dh.j.revertidos === 1 && dh.j.conservados === 1 && await precio(t2.id) === 233000 && await precio(t1.id) === 170000, { dh: dh.j, p1: await precio(t1.id), p2: await precio(t2.id) });
    P('no se deshace dos veces', (await req('POST', `/tratamientos/precios/ajustes/${ap.j.id}/deshacer`, undefined, A)).s === 409);

    // Programado
    const manana = (await db.query("SELECT (current_date + 3)::text d")).rows[0].d;
    const pr = await req('POST', '/tratamientos/precios/ajustes', { tipo: 'monto', valor: 20000, redondeo: 0, tratamientoIds: [t3.id], aplicarEl: manana }, A);
    P('programado no cambia el precio todavía', pr.s === 200 && pr.j.estado === 'programado' && await precio(t3.id) === 1200000, pr.j);
    await db.query("UPDATE ajustes_precios SET aplicar_el = current_date - 1 WHERE id=$1", [pr.j.id]);
    await req('GET', '/tratamientos', undefined, A); // al usar los tratamientos se aplican los que vencieron
    P('llegada la fecha, se aplica solo', await precio(t3.id) === 1220000);
    const { aplicarProgramados } = require('../src/modules/tratamientos/precios');
    P('aplicar programados es idempotente', (await aplicarProgramados()).aplicados === 0 && await precio(t3.id) === 1220000);
    const pr2 = await req('POST', '/tratamientos/precios/ajustes', { tipo: 'porcentaje', valor: 5, tratamientoIds: [t3.id], aplicarEl: manana }, A);
    const canc = await req('POST', `/tratamientos/precios/ajustes/${pr2.j.id}/deshacer`, undefined, A);
    await db.query("UPDATE ajustes_precios SET aplicar_el = current_date - 1 WHERE id=$1", [pr2.j.id]);
    await aplicarProgramados();
    P('un programado cancelado no se aplica', canc.j.estado === 'cancelado' && await precio(t3.id) === 1220000);

    // Lista de precios (convenio)
    const lista = (await req('POST', '/finanzas/listas-precios', { nombre: `Convenio ${suf}` }, A)).j;
    await req('POST', '/finanzas/lista-precio-items', { listaId: lista.id, tratamientoId: t1.id, precio: 100000 }, A);
    const vl = await req('POST', '/tratamientos/precios/vista-previa', { listaId: lista.id, tipo: 'porcentaje', valor: 20, redondeo: 1000 }, A);
    P('en una lista, solo sus tratamientos', vl.s === 200 && vl.j.filas.length === 1 && vl.j.filas[0].nuevo === 120000, vl.j);
    const al = await req('POST', '/tratamientos/precios/ajustes', { listaId: lista.id, tipo: 'porcentaje', valor: 20, redondeo: 1000, tratamientoIds: [t1.id] }, A);
    const enLista = Number((await db.query('SELECT precio FROM lista_precio_items WHERE lista_id=$1 AND tratamiento_id=$2', [lista.id, t1.id])).rows[0].precio);
    P('cambia la lista y no el precio de la clínica', al.s === 200 && enLista === 120000 && await precio(t1.id) === 170000, { enLista });
    P('lista de otra clínica da 404', (await req('POST', '/tratamientos/precios/vista-previa', { listaId: 999999999, tipo: 'porcentaje', valor: 5 }, A)).s === 404);

    // Historial
    const hist = await req('GET', '/tratamientos/precios/ajustes', undefined, A);
    P('historial con estados', hist.s === 200 && ['deshecho', 'aplicado', 'cancelado'].every((e) => hist.j.some((a) => a.estado === e)));
    const det = await req('GET', `/tratamientos/precios/ajustes/${al.j.id}`, undefined, A);
    P('detalle con antes y después', det.s === 200 && det.j[0].antes === 100000 && det.j[0].despues === 120000, det.j);

    // Permisos: odontólogo sin tratamientos.manage
    const rol = (await db.query("SELECT id FROM roles WHERE clinica_id=1 AND nombre ILIKE 'odont%' LIMIT 1")).rows[0];
    if (rol) {
      const hash = (await db.query("SELECT password_hash FROM usuarios WHERE username='admin' AND clinica_id=1")).rows[0].password_hash;
      const u = `precio${suf}`;
      await db.query('INSERT INTO usuarios (clinica_id, username, password_hash, nombre, rol_id, activo, debe_cambiar_clave) VALUES (1,$1,$2,$3,$4,true,false)', [u, hash, 'Odonto precios', rol.id]);
      const O = (await req('POST', '/auth/login', { username: u, password: 'admin' })).j.accessToken;
      P('sin permiso no puede actualizar precios', (await req('POST', '/tratamientos/precios/ajustes', { tipo: 'monto', valor: 1000, tratamientoIds: [t1.id] }, O)).s === 403);
      await db.query('UPDATE usuarios SET activo=false WHERE username=$1', [u]);
    }

    await db.query('UPDATE tratamientos SET activo=false WHERE id = ANY($1)', [t.map((x) => x.id)]);
  } catch (e) { console.error(e); res.push(false); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
