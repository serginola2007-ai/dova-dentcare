// Dos cosas que se cruzan en el mismo instante: estados de un turno, insumos, factura y nota de crédito, pase de pacientes,
// códigos de la web y avisos al celular. La prueba toma el candado para decidir el orden: no depende de la suerte.
// Requiere DATABASE_URL, DOVA_URL y la clínica de ejemplo.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const SLUG = process.env.SLUG || 'san-roque'; const U = `${process.env.PREFIJO || 'm_'}admin`; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const q1 = async (s, p) => (await db.query(s, p)).rows[0]; const n = async (s, p) => Number((await q1(s, p)).n); const espera = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Mientras otra persona tiene tomado `candado` y hace `sql`, arranca `fn`; recién después se guarda lo primero.
async function mientras(candado, sql, params, fn) {
  const c = await db.connect();
  try { await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [candado]); const van = fn(); await espera(600); await c.query(sql, params); await c.query('COMMIT'); return await van; } finally { c.release(); }
}
(async () => {
  try {
    await db.query('DELETE FROM login_intentos');
    const cid = (await q1('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).id;
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: U, password: CLAVE, clinicaSlug: SLUG }) })).json()).accessToken;
    const req = async (m, u, b) => { const r = await fetch(B + u, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) }); return { s: r.status, j: await r.json().catch(() => null) }; };
    const marca = String(Date.now()).slice(-7);
    const pac = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, activo) VALUES ($1,'Cruce','Prueba',$2,true) RETURNING id", [cid, marca])).id;
    const od = async (k) => (await q1('INSERT INTO odontologos (clinica_id, nombre, activo) VALUES ($1,$2,true) RETURNING id', [cid, `Dr. ${k} ${marca}`])).id;
    const o1 = await od('Uno'); const o2 = await od('Dos');
    const ins = (await req('POST', '/inventario/insumos', { nombre: `Cruce ${marca}`, stockActual: 500 })).j.id;
    const trat = (await q1('INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES ($1,$2,50000) RETURNING id', [cid, `Cruce ${marca}`])).id;
    await req('PUT', `/inventario/kits/${trat}`, { items: [{ insumoId: ins, cantidad: 2 }] });
    let hora = 0; const turno = async () => { hora += 1; return (await q1("INSERT INTO turnos (clinica_id, paciente_id, odontologo_id, tratamiento_id, fecha, hora_inicio, duracion_minutos, estado) VALUES ($1,$2,$3,$4,'2031-03-03'::date + $5::int,'09:00',30,'reservado') RETURNING id", [cid, pac, o1, trat, hora])).id; };
    const estado = (id, e) => req('PATCH', `/agenda/${id}/estado`, { estado: e });
    const cargos = (id) => n("SELECT count(*) n FROM ajustes_cuenta WHERE turno_id=$1 AND tipo='atencion' AND NOT anulado", [id]);
    const usado = (id) => n("SELECT COALESCE(sum(CASE WHEN origen='devolucion' THEN -cantidad ELSE cantidad END),0) n FROM consumos_turno WHERE turno_id=$1 AND insumo_id=$2", [id, ins]);

    // ---------- turno ----------
    const t1 = await turno();
    const c1 = await mientras(`turno:mover:${t1}`, "UPDATE turnos SET estado='atendido' WHERE id=$1", [t1], () => estado(t1, 'cancelado'));
    P('No se cancela un turno que otra persona acaba de atender', c1.s === 409 && (await q1('SELECT estado FROM turnos WHERE id=$1', [t1])).estado === 'atendido', c1);
    let mal = []; for (let i = 0; i < 12; i += 1) {
      const t = await turno(); const r = await Promise.all([estado(t, 'atendido'), estado(t, 'cancelado'), estado(t, 'atendido')]); await espera(60);
      const e = (await q1('SELECT estado FROM turnos WHERE id=$1', [t])).estado; const at = e === 'atendido' ? 1 : 0;
      if (await cargos(t) !== at || await usado(t) !== at * 2) mal.push([e, await cargos(t), await usado(t), r.map((x) => x.s)]);
    }
    P('Atender y cancelar a la vez: el cargo y los insumos siempre coinciden con el estado', !mal.length, mal);
    const t2 = await turno(); const dobles = await Promise.all([1, 2, 3, 4].map(() => estado(t2, 'atendido')));
    P('Cuatro toques en «Atendido»: un cargo, un descuento y una línea en el historial', dobles.every((x) => x.s === 200) && await cargos(t2) === 1 && await usado(t2) === 2 && await n('SELECT count(*) n FROM turno_historial WHERE turno_id=$1', [t2]) === 1, dobles.map((x) => x.s));
    const corr = await Promise.all([1, 2, 3, 4, 5].map(() => req('PUT', `/inventario/consumos/turno/${t2}`, { items: [{ insumoId: ins, cantidad: 7 }] })));
    P('Cinco correcciones iguales a la vez no descuentan de más', corr.every((x) => x.s === 200) && await usado(t2) === 7, [corr.map((x) => x.s), await usado(t2)]);
    mal = []; for (let i = 0; i < 6; i += 1) { const t = await turno(); await estado(t, 'atendido'); await Promise.all([estado(t, 'confirmado'), req('PUT', `/inventario/consumos/turno/${t}`, { items: [{ insumoId: ins, cantidad: 9 }] })]); if (await usado(t) !== 0) mal.push(await usado(t)); }
    P('Deshacer la atención mientras se corrigen los insumos devuelve todo', !mal.length, mal);
    const stock = Number((await q1('SELECT stock_actual s FROM insumos WHERE id=$1', [ins])).s); const neto = await n("SELECT COALESCE(sum(CASE WHEN origen='devolucion' THEN -cantidad ELSE cantidad END),0) n FROM consumos_turno WHERE insumo_id=$1", [ins]);
    P('El stock cierra con lo usado', stock === 500 - neto, { stock, neto });

    // ---------- factura y nota de crédito ----------
    const f = (await req('POST', '/facturacion', { pacienteId: pac, items: [{ descripcion: 'Cruce', cantidad: 1, precioUnitario: 80000, iva: 10 }], metodoPago: 'efectivo' })).j;
    const nc = f && f.id ? await mientras(`factura:${f.id}`, "UPDATE facturas SET estado='anulada', anulada_en=now(), anulada_por=(SELECT min(id) FROM usuarios), motivo_anulacion='Prueba de cruce' WHERE id=$1", [f.id], () => req('POST', `/facturacion/${f.id}/notas-credito`, { monto: 1000, motivo: 'Justo al anular' })) : f;
    P('No se emite una nota de crédito sobre una factura que se está anulando', nc && nc.s === 409 && await n("SELECT count(*) n FROM notas_credito WHERE factura_id=$1 AND estado='emitida'", [f.id]) === 0, { f, nc });

    // ---------- pasar pacientes ----------
    const plan = (await q1("INSERT INTO planes_tratamiento (clinica_id, paciente_id, odontologo_id, tratamiento_id, nombre, sesiones_totales, estado) VALUES ($1,$2,$3,$4,'Plan',2,'en_curso') RETURNING id", [cid, pac, o1, trat])).id;
    await db.query("INSERT INTO lista_espera (clinica_id, paciente_id, odontologo_id, estado) VALUES ($1,$2,$3,'esperando')", [cid, pac, o1]);
    await db.query(`CREATE OR REPLACE FUNCTION prueba_corte() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN IF NEW.odontologo_id=${Number(o2)} THEN RAISE EXCEPTION 'corte de prueba'; END IF; RETURN NEW; END $f$`);
    await db.query('CREATE TRIGGER prueba_corte BEFORE UPDATE ON lista_espera FOR EACH ROW EXECUTE FUNCTION prueba_corte()');
    const cuerpo = { odontologoId: o1, origenId: o1, desde: '2031-01-01', hasta: '2031-01-02', asignaciones: [], pacientesA: o2 };
    let pp; try { pp = await req('POST', '/agenda/pasar', cuerpo); } finally { await db.query('DROP TRIGGER prueba_corte ON lista_espera'); await db.query('DROP FUNCTION prueba_corte()'); }
    const de = async () => (await q1('SELECT odontologo_id o FROM planes_tratamiento WHERE id=$1', [plan])).o;
    P('Si pasar los pacientes se corta, no queda la mitad con cada odontólogo', pp.s === 500 && await de() === o1, { pp, de: await de() });
    const pb = await req('POST', '/agenda/pasar', cuerpo); P('Al repetirlo pasan todos', pb.s === 200 && await de() === o2 && pb.j.pacientes.listaEspera === 1, pb);

    // ---------- código de la web ----------
    const ruta = `/web/pacientes/${pac}/codigo`; const cod = await Promise.all([1, 2, 3, 4, 5, 6].map(() => req('POST', ruta, {})));
    P('Seis códigos pedidos a la vez: vale uno solo', cod.every((x) => x.s < 300) && await n('SELECT count(*) n FROM web_codigos WHERE paciente_id=$1 AND NOT usado', [pac]) === 1, cod.map((x) => x.s));

    // ---------- aviso al celular ----------
    const push = require('../src/modules/push/push.service'); const real = push.enviar; let salieron = 0; push.enviar = async () => { salieron += 1; };
    const { conCandado } = require('../src/config/db'); const { notificar } = require('../src/modules/notificaciones/notificaciones.service'); const uid = (await q1('SELECT id FROM usuarios WHERE clinica_id=$1 LIMIT 1', [cid])).id;
    const aviso = { tipo: 'prueba', titulo: `Cruce ${marca}`, mensaje: 'x' };
    await conCandado('prueba:aviso', async () => { await notificar(cid, uid, aviso); throw new Error('se deshizo'); }).catch(() => {}); await espera(50);
    P('Si lo que avisa se deshace, no sale nada al celular', salieron === 0 && await n('SELECT count(*) n FROM notificaciones WHERE titulo=$1', [aviso.titulo]) === 0, { salieron });
    let adentro; await conCandado('prueba:aviso', async () => { await notificar(cid, uid, aviso); adentro = salieron; }); await espera(50); await notificar(cid, uid, aviso); await espera(50);
    P('Si se guarda, sale después de guardar', adentro === 0 && salieron === 2, { adentro, salieron }); push.enviar = real;
    await db.query('DELETE FROM notificaciones WHERE titulo=$1', [aviso.titulo]); await db.query('UPDATE odontologos SET activo=false WHERE id = ANY($1::int[])', [[o1, o2]]);
  } catch (e) { P('La prueba terminó', false, e.stack); } finally { await db.end(); }
  console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
})();
