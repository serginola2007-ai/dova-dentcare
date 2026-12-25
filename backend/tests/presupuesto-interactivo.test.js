/* Presupuesto interactivo: opciones, versiones, aceptación por ítem desde el enlace del paciente, imágenes, cuotas y concurrencia. */
const { Pool } = require('pg'); const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`; const SLUG = process.env.SLUG || 'san-roque'; const PRE = process.env.PREFIJO || 'm_'; const CLAVE = process.env.CLAVE || 'admin';
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const req = async (m, u, b, t) => { const r = await fetch(B + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: b === undefined ? undefined : JSON.stringify(b) }); const ct = r.headers.get('content-type') || ''; return { s: r.status, ct, j: ct.includes('json') ? await r.json() : await r.arrayBuffer() }; };
const q1 = async (s, p) => (await db.query(s, p)).rows[0]; const entrar = async (u) => (await req('POST', '/auth/login', { username: PRE + u, password: CLAVE, clinicaSlug: SLUG })).j.accessToken;
(async () => {
  try {
    await db.query('DELETE FROM login_intentos'); const cid = (await q1('SELECT id FROM clinicas WHERE slug=$1', [SLUG])).id;
    const A = await entrar('admin'); const R = await entrar('recepcion'); const AS = await entrar('asistente'); const suf = Date.now() % 1e7;
    const pid = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, telefono, web_verificado) VALUES ($1,'Elige',$2,$3,'0900111333',true) RETURNING id", [cid, `Prueba${suf}`, `PI${suf}`])).id;
    const otro = (await q1("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES ($1,'Otro',$2,$3) RETURNING id", [cid, `Prueba${suf}`, `PO${suf}`])).id;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
    const est = (await q1("INSERT INTO estudios (clinica_id, paciente_id, tipo, archivo, mime) VALUES ($1,$2,'periapical',$3,'image/png') RETURNING id", [cid, pid, png])).id; const estOtro = (await q1("INSERT INTO estudios (clinica_id, paciente_id, tipo, archivo, mime) VALUES ($1,$2,'periapical',$3,'image/png') RETURNING id", [cid, otro, png])).id;
    const items = [{ descripcion: 'Limpieza', precioUnitario: 200000 }, { descripcion: 'Implante', pieza: '16', precioUnitario: 4000000, alternativa: 1 }, { descripcion: 'Puente', pieza: '16', precioUnitario: 2500000, alternativa: 1 }, { descripcion: 'Restauración', pieza: '24', cantidad: 2, precioUnitario: 150000 }];
    const crear = async (x = {}) => (await req('POST', '/presupuestos', { pacienteId: pid, items, descuento: 10, ...x }, A));
    let r = await crear({ imagenes: [{ tipo: 'estudio', id: est }] }); const p = r.j;
    P('Con opciones, el total suma solo la recomendada', r.s === 201 && Number(p.total) === (200000 + 4000000 + 300000) * 0.9, p);
    P('No se puede mostrar una imagen de otro paciente', (await crear({ imagenes: [{ tipo: 'estudio', id: estOtro }] })).s === 404);
    P('Recepción (sin permiso clínico) no puede adjuntar imágenes', (await req('POST', '/presupuestos', { pacienteId: pid, items, imagenes: [{ tipo: 'estudio', id: est }] }, R)).s === 403);
    P('Desde DOVA, aceptar sin elegir la opción avisa', (await req('PATCH', `/presupuestos/${p.id}/estado`, { estado: 'aceptado' }, A)).j.error.details.codigo === 'ELEGIR_ALTERNATIVA');
    r = await req('PUT', `/presupuestos/${p.id}`, { items: [...items, { descripcion: 'Blanqueamiento', precioUnitario: 900000 }], descuento: 10, version: 1, imagenes: [{ tipo: 'estudio', id: est }] }, A);
    P('Editar crea la versión 2 y recalcula', r.s === 200 && r.j.version === 2 && Number(r.j.total) === 5400000 * 0.9 && r.j.items.length === 5, r.j);
    P('Editar sobre una versión vieja: 409', (await req('PUT', `/presupuestos/${p.id}`, { items, version: 1 }, A)).s === 409);
    P('Sin permiso no se edita ni se ve el historial', (await req('PUT', `/presupuestos/${p.id}`, { items }, AS)).s === 403 && (await req('GET', `/presupuestos/${p.id}/versiones`, undefined, AS)).s === 403);
    P('Cuotas: valida las opciones', (await req('PUT', '/presupuestos/financiacion', { activa: true, cuotas: [1] }, A)).s === 400 && (await req('PUT', '/presupuestos/financiacion', { activa: true, cuotas: [3, 6], entrega: 20 }, R)).s === 403);
    r = await req('PUT', '/presupuestos/financiacion', { activa: true, cuotas: [6, 3, 3], entrega: 20 }, A); P('Cuotas: se guardan ordenadas y sin repetir', r.j.cuotas.join() === '3,6', r.j);
    r = await req('POST', `/presupuestos/${p.id}/enlace`, {}, R); const tk = /#t=([\w-]+)$/.exec(r.j.enlace || '')[1]; P('Enlace para el paciente: pasa a enviado y arma el WhatsApp', r.s === 200 && /wa\.me/.test(r.j.whatsapp) && (await q1('SELECT estado FROM presupuestos WHERE id=$1', [p.id])).estado === 'enviado', r.j);
    const pub = `/web/publico/pago/${tk}`; const ver = async () => (await req('GET', pub)).j; let v = await ver(); let pp = v.presupuestos.find((x) => x.id === p.id);
    P('El paciente ve ítems, opciones, imagen y cuotas', pp.items.length === 5 && pp.items.filter((i) => i.alternativa).length === 2 && pp.imagenes === 1 && v.financiacion.cuotas.length === 2 && pp.version === 2, pp);
    r = await req('GET', `${pub}/presupuesto/${p.id}/imagen/0`); P('La imagen se ve con el enlace', r.s === 200 && r.ct === 'image/png' && Buffer.from(r.j).equals(png)); P('Otra imagen: 404', (await req('GET', `${pub}/presupuesto/${p.id}/imagen/1`)).s === 404);
    const de = (n) => pp.items.find((i) => i.descripcion === n).id; const env = (x) => req('POST', `${pub}/presupuesto/${p.id}`, { respuesta: 'aceptar', version: 2, nombre: 'Elige Prueba', acepta: true, ...x });
    P('Sin nombre completo o sin marcar el acuerdo no acepta', (await env({ items: [de('Limpieza')], nombre: 'Eli' })).s === 400 && (await env({ items: [de('Limpieza')], acepta: false })).s === 400);
    P('No se pueden elegir las dos opciones', (await env({ items: [de('Implante'), de('Puente')] })).s === 400); P('Ítem que no es del presupuesto: 409', (await env({ items: [1] })).s === 409); P('Cuotas que no se ofrecen: 400', (await env({ items: [de('Limpieza')], cuotas: 24 })).s === 400);
    // La clínica lo modifica mientras el paciente lo mira.
    await req('PUT', `/presupuestos/${p.id}`, { items, descuento: 10, version: 2 }, A); r = await env({ items: [de('Limpieza')] }); P('Si la clínica lo cambió, el paciente tiene que volver a revisarlo', r.s === 409 && /actualiz/i.test(r.j.error.message), r.j);
    v = await ver(); pp = v.presupuestos.find((x) => x.id === p.id); P('Al editar sin tocar las imágenes, se conservan', pp.imagenes === 1, pp);
    // Doble envío simultáneo: dos aceptaciones distintas y una cancelación.
    const eleg = [de('Limpieza'), de('Puente')]; const t = await Promise.all([env({ version: 3, items: eleg, cuotas: 6, nota: 'De mañana' }), env({ version: 3, items: eleg, cuotas: 6, nota: 'De mañana' }), env({ version: 3, items: [de('Implante')] })]);
    const f = await q1('SELECT estado, total, version FROM presupuestos WHERE id=$1', [p.id]); P('Tres respuestas a la vez: vale una sola', t.filter((x) => x.s === 200).length === 1 && f.estado === 'aceptado' && f.version === 4, { s: t.map((x) => x.s), f });
    const its = (await db.query('SELECT descripcion, precio_unitario*cantidad AS s FROM presupuesto_items WHERE presupuesto_id=$1', [p.id])).rows; P('Total aceptado = lo elegido con el descuento', Number(f.total) === its.reduce((a, i) => a + Number(i.s), 0) * 0.9, { f, its });
    r = await req('GET', `/presupuestos/${p.id}/versiones`, undefined, R); P('Historial: 4 versiones; la última con lo que no aceptó, firmada por el paciente', r.j.length === 4 && r.j[0].porPaciente && r.j[0].quien === 'Elige Prueba' && r.j[0].contenido.items.some((i) => !i.aceptado) && r.j[3].motivo === 'creado', r.j.map((x) => [x.version, x.motivo]));
    P('La clínica recibe el aviso', (await q1("SELECT count(*)::int n FROM notificaciones WHERE clinica_id=$1 AND entidad='presupuesto' AND entidad_id=$2", [cid, p.id])).n > 0);
    P('Ya respondido: no se edita ni se vuelve a mandar', (await req('PUT', `/presupuestos/${p.id}`, { items }, A)).s === 409 && (await req('POST', `/presupuestos/${p.id}/enlace`, {}, A)).s === 409);
    P('Ya respondido: la imagen deja de estar disponible', (await req('GET', `${pub}/presupuesto/${p.id}/imagen/0`)).s === 404);
    r = await req('POST', `/presupuestos/${p.id}/planes`, {}, A); P('El plan de tratamiento sale solo con lo aceptado', r.j.creados.length === its.length, r.j);
    // Desde la clínica
    const c2 = (await crear()).j; const idp = (n) => c2.items.find((i) => i.descripcion === n).id; r = await req('POST', `/presupuestos/${c2.id}/aceptar`, { items: [idp('Limpieza'), idp('Implante')] }, R); P('Aceptar una parte desde DOVA', r.s === 200 && r.j.estado === 'aceptado' && r.j.items.length === 2 && Number(r.j.total) === 4200000 * 0.9, r.j);
    // Con cobros no se puede achicar por debajo de lo pagado ni editar.
    const c3 = (await crear()).j; await req('PATCH', `/presupuestos/${c3.id}/estado`, { estado: 'enviado' }, A); await db.query("INSERT INTO pagos (clinica_id, paciente_id, presupuesto_id, monto, metodo, estado) VALUES ($1,$2,$3,1000000,'efectivo','pagado')", [cid, pid, c3.id]);
    P('Con cobros: no se edita', (await req('PUT', `/presupuestos/${c3.id}`, { items }, A)).s === 409); P('Con cobros: no se acepta por menos de lo pagado', (await req('POST', `/presupuestos/${c3.id}/aceptar`, { items: [c3.items[0].id] }, A)).s === 409);
    P('Con cobros: el paciente no puede rechazarlo', (await req('POST', `${pub}/presupuesto/${c3.id}`, { respuesta: 'rechazar', version: 1, nombre: 'Elige Prueba' })).s === 409);
    const c4 = (await crear()).j; await req('PATCH', `/presupuestos/${c4.id}/estado`, { estado: 'enviado' }, A); r = await req('POST', `${pub}/presupuesto/${c4.id}`, { respuesta: 'rechazar', version: 1, nombre: 'Elige Prueba', nota: 'Muy caro' }); P('Rechazar desde el enlace', r.s === 200 && (await q1('SELECT estado FROM presupuestos WHERE id=$1', [c4.id])).estado === 'rechazado', r);
    const deOtro = (await req('POST', '/presupuestos', { pacienteId: otro, items }, A)).j; await req('PATCH', `/presupuestos/${deOtro.id}/estado`, { estado: 'enviado' }, A); P('Con su enlace no llega al presupuesto de otro paciente', (await req('POST', `${pub}/presupuesto/${deOtro.id}`, { respuesta: 'rechazar', version: 1, nombre: 'Elige Prueba' })).s === 404);
    const pdf = await fetch(`${B}/comprobantes/presupuesto/${c2.id}`, { headers: { authorization: `Bearer ${A}` } }); P('PDF', pdf.status === 200);
    await req('PUT', '/presupuestos/financiacion', { activa: false, cuotas: [3, 6, 12], entrega: 0 }, A); await db.query('UPDATE pacientes SET activo=false WHERE id = ANY($1::int[])', [[pid, otro]]);
  } catch (e) { P('error inesperado', false, e.stack); } finally { await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1); }
})();
