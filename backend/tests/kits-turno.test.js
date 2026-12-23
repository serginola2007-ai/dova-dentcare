// Inventario que baja con la atención por turnos: kit del tratamiento + kit base al marcar
// «atendido», una sola vez, sin duplicar con sesiones de plan, devolución al revertir,
// correcciones, faltantes sin stock negativo, consumo por mes y kits sugeridos.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL. Usa la clínica 1 (admin/admin).
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(new Date());
const stock = async (id) => Number((await db.query('SELECT stock_actual FROM insumos WHERE id=$1', [id])).rows[0].stock_actual);

(async () => {
  let baseOriginal = null;
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    baseOriginal = (await db.query('SELECT kit_base FROM clinicas WHERE id=1')).rows[0].kit_base;
    // Si ya se corrió hoy, los turnos de la corrida anterior ocupan el horario: se cancelan.
    await db.query("UPDATE turnos SET estado='cancelado' WHERE clinica_id=1 AND fecha=current_date AND paciente_id IN (SELECT id FROM pacientes WHERE clinica_id=1 AND nombre='Kit' AND apellido LIKE 'Prueba %')");
    const sufijo = Date.now() % 1000000;
    const mk = async (nombre, stockActual) => (await req('POST', '/inventario/insumos', { nombre: `${nombre} ${sufijo}`, categoria: 'Prueba', stockActual, stockMinimo: 1 }, A)).j.id;
    const guantes = await mk('Guantes prueba', 10); const resina = await mk('Resina prueba', 5); const anestesia = await mk('Anestesia prueba', 1);
    const trat = (await req('POST', '/tratamientos', { nombre: `Restauración prueba ${sufijo}`, categoria: 'Operatoria', precio: 100000, duracionMinutos: 30 }, A)).j;
    P('kit del tratamiento', (await req('PUT', `/inventario/kits/${trat.id}`, { items: [{ insumoId: resina, cantidad: 1 }, { insumoId: anestesia, cantidad: 1 }] }, A)).s === 200);
    const kb = await req('PUT', '/inventario/kit-base', { items: [{ insumoId: guantes, cantidad: 2 }] }, A);
    P('kit base', kb.s === 200 && kb.j.items.length === 1 && kb.j.items[0].cantidad === 2, kb.j);
    P('kit base con insumo ajeno o repetido da 400', (await req('PUT', '/inventario/kit-base', { items: [{ insumoId: guantes, cantidad: 1 }, { insumoId: guantes, cantidad: 1 }] }, A)).s === 400);

    const od = (await req('GET', '/odontologos', undefined, A)).j.find((o) => o.activo !== false);
    const ci = String(8100000 + sufijo);
    const pac = (await req('POST', '/pacientes', { nombre: 'Kit', apellido: `Prueba ${sufijo}`, ci, telefono: '0900 333 444' }, A)).j;
    const turno = async (h) => (await req('POST', '/agenda', { pacienteId: pac.id, odontologoId: od.id, fecha: hoy(), horaInicio: h, duracionMinutos: 30, tratamientoId: trat.id, forzar: true }, A)).j;
    const t1 = await turno('06:00');

    // Atender descuenta kit + base
    const at = await req('PATCH', `/agenda/${t1.id}/estado`, { estado: 'atendido' }, A);
    P('al atender descuenta el kit del tratamiento y el kit base', at.s === 200 && await stock(resina) === 4 && await stock(anestesia) === 0 && await stock(guantes) === 8, { s: at.s, resina: await stock(resina), anestesia: await stock(anestesia), guantes: await stock(guantes) });
    let ct = (await req('GET', `/inventario/consumos/turno/${t1.id}`, undefined, A)).j;
    P('el turno muestra lo usado', ct.aplicado && ct.items.length === 3, ct);

    // No descuenta dos veces (otro cambio de datos con estado atendido)
    await req('PUT', `/agenda/${t1.id}`, { observaciones: 'nota', estado: 'atendido' }, A);
    P('no descuenta dos veces', await stock(resina) === 4 && await stock(guantes) === 8);

    // Segundo turno: falta anestesia → registra igual, nunca negativo
    const t2 = await turno('06:30');
    const at2 = await req('PATCH', `/agenda/${t2.id}/estado`, { estado: 'atendido' }, A);
    P('si falta stock la atención se registra igual y nunca queda negativo', at2.s === 200 && await stock(anestesia) === 0 && await stock(resina) === 3 && await stock(guantes) === 6, { s: at2.s, anestesia: await stock(anestesia) });
    const alerta = (await db.query("SELECT count(*)::int n FROM notificaciones WHERE clinica_id=1 AND titulo='Faltó stock en una atención' AND creado_en > now() - interval '5 minutes'")).rows[0].n;
    P('avisa a los admins que faltó stock', alerta >= 1, alerta);

    // Revertir: el turno vuelve a "confirmado" → todo vuelve al stock
    await req('PATCH', `/agenda/${t1.id}/estado`, { estado: 'confirmado' }, A);
    P('si se deshace el atendido, los insumos vuelven', await stock(resina) === 4 && await stock(anestesia) === 1 && await stock(guantes) === 8, { resina: await stock(resina), anestesia: await stock(anestesia), guantes: await stock(guantes) });
    ct = (await req('GET', `/inventario/consumos/turno/${t1.id}`, undefined, A)).j;
    P('queda el historial (consumo y devolución), sin borrar nada', !ct.aplicado && ct.items.length === 0 && ct.historial.filter((h) => h.origen === 'devolucion').length === 3, ct.historial);
    await req('PATCH', `/agenda/${t1.id}/estado`, { estado: 'atendido' }, A);
    P('volver a atender descuenta de nuevo', await stock(resina) === 3 && await stock(anestesia) === 0 && await stock(guantes) === 6);

    // Corrección: se usaron 2 resinas y 0 guantes
    const cor = await req('PUT', `/inventario/consumos/turno/${t1.id}`, { items: [{ insumoId: resina, cantidad: 2 }, { insumoId: anestesia, cantidad: 1 }, { insumoId: guantes, cantidad: 0 }] }, A);
    P('corregir ajusta la diferencia (descuenta y devuelve)', cor.s === 200 && await stock(resina) === 2 && await stock(guantes) === 8 && await stock(anestesia) === 0, { s: cor.s, j: cor.j, resina: await stock(resina), guantes: await stock(guantes) });
    P('corregir un turno no atendido da 409', (await req('PUT', `/inventario/consumos/turno/${(await turno('07:00')).id}`, { items: [] }, A)).s === 409);
    P('corregir con más de lo que hay avisa y no deja negativo', (await req('PUT', `/inventario/consumos/turno/${t1.id}`, { items: [{ insumoId: resina, cantidad: 50 }] }, A)).s === 409 && await stock(resina) >= 0);

    // Sin duplicar con una sesión del plan el mismo día
    const plan = (await req('POST', '/planes-tratamiento', { pacienteId: pac.id, tratamientoId: trat.id, nombre: 'Plan prueba', sesionesTotales: 3, precio: 300000, odontologoId: od.id }, A));
    if (plan.j && plan.j.id) {
      const antes = await stock(resina);
      const ses = await req('POST', `/planes-tratamiento/${plan.j.id}/sesiones`, { fecha: hoy(), odontologoId: od.id, procedimiento: 'Sesión 1' }, A);
      P('la sesión del plan del mismo día no vuelve a descontar el kit', (ses.s === 200 || ses.s === 201) && await stock(resina) === antes, { s: ses.s, j: ses.j, antes, ahora: await stock(resina) });
    } else P('plan de tratamiento creado para la prueba', false, plan);

    // Consumo por mes
    const cons = await req('GET', '/inventario/consumo?meses=3', undefined, A);
    const fr = cons.j && cons.j.insumos.find((x) => x.insumoId === resina);
    P('consumo por mes y días de stock', cons.s === 200 && cons.j.meses.length === 3 && fr && fr.ultimos30 > 0 && fr.diasDeStock !== undefined, fr);

    // Otra clínica no ve el turno
    const otra = (await db.query("SELECT id FROM clinicas WHERE id<>1 AND activa AND NOT es_plataforma ORDER BY id LIMIT 1")).rows[0];
    if (otra) {
      await db.query("UPDATE clinicas SET soporte_hasta=now()+interval '10 minutes' WHERE id=$1", [otra.id]);
      await req('POST', `/soporte/ingresar/${otra.id}`, {}, A);
      P('otra clínica no ve los insumos del turno', (await req('GET', `/inventario/consumos/turno/${t1.id}`, undefined, A)).s === 404);
      await req('POST', '/soporte/salir', {}, A);
      await db.query('UPDATE clinicas SET soporte_hasta=NULL WHERE id=$1', [otra.id]);
    }

    // Kits sugeridos en una clínica que no tiene: crea insumos y no pisa kits existentes
    const sug = await req('POST', '/inventario/kits-sugeridos', {}, A);
    const kitTrat = (await req('GET', `/inventario/kits/${trat.id}`, undefined, A)).j;
    P('kits sugeridos: no pisa un kit ya armado', sug.s === 200 && kitTrat.items.length === 2, { sug: sug.j, kit: kitTrat.items.length });
    P('kits sugeridos: no pisa el kit base ya armado', (await req('GET', '/inventario/kit-base', undefined, A)).j.items[0].insumoId === guantes);
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await db.query('UPDATE clinicas SET kit_base=$1::jsonb WHERE id=1', [JSON.stringify(baseOriginal || [])]).catch(() => {});
    await db.query('UPDATE sesiones SET soporte_clinica_id=NULL WHERE soporte_clinica_id IS NOT NULL').catch(() => {});
    await db.end();
    console.log(`\n${res.filter(Boolean).length}/${res.length}`);
    process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
