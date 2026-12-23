// «Quién debe»: un presupuesto financiado vence por partes (entrega el día del plan, cada cuota en
// su fecha). Lo que todavía no vence va en «a vencer», no como deuda atrasada.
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
const sumar = (iso, n) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

(async () => {
  try {
    await db.query("DELETE FROM login_intentos; UPDATE usuarios SET debe_cambiar_clave=false WHERE username='admin' AND clinica_id=1");
    const A = (await req('POST', '/auth/login', { username: 'admin', password: 'admin' })).j.accessToken;
    const trat = (await req('GET', '/tratamientos', undefined, A)).j.find((t) => t.activo !== false);
    const ci = String(7000000 + (Date.now() % 900000));
    const pac = (await req('POST', '/pacientes', { nombre: 'Deuda', apellido: `Prueba ${ci}`, ci, telefono: '0900 111 222' }, A)).j;
    const pr = (await req('POST', '/presupuestos', { pacienteId: pac.id, items: [{ tratamientoId: trat.id, descripcion: 'Trabajo financiado', cantidad: 1, precioUnitario: 1200000 }] }, A)).j;
    await req('PATCH', `/presupuestos/${pr.id}/estado`, { estado: 'aceptado' }, A);
    const plan = await req('POST', '/planes-pago', { pacienteId: pac.id, presupuestoId: pr.id, total: 1200000, entrega: 300000, cantidadCuotas: 3, fechaInicio: sumar(hoy(), 30) }, A);
    P('se arma el plan con entrega y 3 cuotas', plan.s === 201 || plan.s === 200, plan.j);

    let cc = (await req('GET', `/finanzas/cuenta-corriente/${pac.id}`, undefined, A)).j;
    P('la entrega vence hoy y las cuotas van «a vencer»', cc.saldo === 1200000 && cc.vencido === 300000 && cc.aVencer === 900000 && cc.tramos['90_mas'] === 0, { saldo: cc.saldo, vencido: cc.vencido, aVencer: cc.aVencer, tramos: cc.tramos });
    const primera = (await db.query('SELECT vencimiento::text AS v FROM cuotas WHERE plan_pago_id=$1 AND numero=1', [plan.j.id])).rows[0].v;
    P('muestra el próximo vencimiento (la primera cuota)', cc.proximoVencimiento === primera, { proximo: cc.proximoVencimiento, primera });

    await req('POST', '/pagos', { pacienteId: pac.id, monto: 300000, metodo: 'efectivo', concepto: 'Entrega del plan de pago' }, A);
    cc = (await req('GET', `/finanzas/cuenta-corriente/${pac.id}`, undefined, A)).j;
    P('pagada la entrega, no queda nada vencido', cc.vencido === 0 && cc.aVencer === 900000, { vencido: cc.vencido, aVencer: cc.aVencer });
    const rs = (await req('GET', `/pagos/paciente/${pac.id}/resumen`, undefined, A)).j;
    P('el resumen de la ficha separa vencido y a vencer', rs.saldoPendiente === 900000 && rs.saldoVencido === 0 && rs.saldoAVencer === 900000, rs);
    let rep = (await req('GET', '/finanzas/antiguedad-deuda', undefined, A)).j;
    let fila = rep.filas.find((f) => f.paciente.id === pac.id);
    P('en «Quién debe» figura solo como «a vencer»', fila && fila.vencido === 0 && fila.aVencer === 900000, fila);

    // La primera cuota pasa a estar vencida hace 45 días.
    await db.query("UPDATE cuotas SET vencimiento = $2 WHERE plan_pago_id=$1 AND numero=1", [plan.j.id, sumar(hoy(), -45)]);
    rep = (await req('GET', '/finanzas/antiguedad-deuda', undefined, A)).j;
    fila = rep.filas.find((f) => f.paciente.id === pac.id);
    // El pago de 300.000 se imputa a lo más viejo (esa cuota); queda vencida la entrega, de hoy.
    P('una cuota que venció pasa a vencido y el pago se imputa a lo más viejo', fila && fila.vencido === 300000 && fila.tramos['0_30'] === 300000 && fila.aVencer === 600000, fila);
    // Sin ese pago, la cuota de hace 45 días cae en 31–60.
    await db.query("UPDATE pagos SET estado='anulado' WHERE paciente_id=$1", [pac.id]);
    fila = (await req('GET', '/finanzas/antiguedad-deuda', undefined, A)).j.filas.find((f) => f.paciente.id === pac.id);
    P('sin pagos: la cuota de hace 45 días cae en 31–60 y la entrega en 0–30', fila && fila.tramos['31_60'] === 300000 && fila.tramos['0_30'] === 300000 && fila.aVencer === 600000, fila);
    P('los totales suman vencido y a vencer por separado', rep.totales.vencido >= 300000 && rep.totales.aVencer >= 600000 && Math.abs(rep.totales.saldo - (rep.totales.vencido + rep.totales.aVencer)) < 2, rep.totales);

    // Presupuesto aceptado sin plan de cuotas: vence entero el día del presupuesto (como antes).
    const ci2 = String(Number(ci) + 1);
    const pac2 = (await req('POST', '/pacientes', { nombre: 'Deuda', apellido: `Sin plan ${ci2}`, ci: ci2, telefono: '0900 111 223' }, A)).j;
    const pr2 = (await req('POST', '/presupuestos', { pacienteId: pac2.id, items: [{ tratamientoId: trat.id, descripcion: 'Contado', cantidad: 1, precioUnitario: 500000 }] }, A)).j;
    await req('PATCH', `/presupuestos/${pr2.id}/estado`, { estado: 'aceptado' }, A);
    const cc2 = (await req('GET', `/finanzas/cuenta-corriente/${pac2.id}`, undefined, A)).j;
    P('sin plan de cuotas, el presupuesto vence entero', cc2.vencido === 500000 && cc2.aVencer === 0 && cc2.tramos['0_30'] === 500000, { vencido: cc2.vencido, aVencer: cc2.aVencer });

    // Un plan que cubre solo una parte: el resto vence con el presupuesto.
    const ci3 = String(Number(ci) + 2);
    const pac3 = (await req('POST', '/pacientes', { nombre: 'Deuda', apellido: `Parcial ${ci3}`, ci: ci3, telefono: '0900 111 224' }, A)).j;
    const pr3 = (await req('POST', '/presupuestos', { pacienteId: pac3.id, items: [{ tratamientoId: trat.id, descripcion: 'Parcial', cantidad: 1, precioUnitario: 1000000 }] }, A)).j;
    await req('PATCH', `/presupuestos/${pr3.id}/estado`, { estado: 'aceptado' }, A);
    await req('POST', '/planes-pago', { pacienteId: pac3.id, presupuestoId: pr3.id, total: 600000, entrega: 0, cantidadCuotas: 2, fechaInicio: sumar(hoy(), 30) }, A);
    const cc3 = (await req('GET', `/finanzas/cuenta-corriente/${pac3.id}`, undefined, A)).j;
    P('lo que el plan no cubre vence con el presupuesto', cc3.vencido === 400000 && cc3.aVencer === 600000, { vencido: cc3.vencido, aVencer: cc3.aVencer });
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await db.end();
    console.log(`\n${res.filter(Boolean).length}/${res.length}`);
    process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
