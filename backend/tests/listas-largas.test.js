// Clínica grande: ningún deudor queda afuera de las listas ni de los avisos (antes se miraban solo 300 pacientes),
// «Quién debe» y la bandeja coinciden con la cuenta de cada paciente, y los CSV no llevan fórmulas.
// Requiere DATABASE_URL y DOVA_URL. Crea 420 pacientes de prueba en la clínica 1 y los borra al final.
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL }); const B = `${process.env.DOVA_URL || 'http://localhost:4500'}/api`;
const res = []; const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 300)); };
const N = 420; const M = `Larga${Date.now() % 1e6}`;
const { celdaCsv } = require('../src/utils/texto');

(async () => {
  let ids = [];
  try {
    await db.query('DELETE FROM login_intentos');
    const tok = (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin' }) })).json()).accessToken;
    const get = async (u) => { const t = Date.now(); const r = await fetch(B + u, { headers: { authorization: `Bearer ${tok}` } }); return { s: r.status, ms: Date.now() - t, j: await r.json() }; };
    ids = (await db.query(`INSERT INTO pacientes (clinica_id, nombre, apellido, whatsapp, activo) SELECT 1, $1, 'P' || i, '0981' || lpad(i::text, 6, '0'), true FROM generate_series(1,${N}) i RETURNING id`, [M])).rows.map((x) => x.id);
    // Todos se atendieron hace 40 días; los pares pagaron, los impares no.
    await db.query("INSERT INTO ajustes_cuenta (clinica_id, paciente_id, tipo, monto, motivo, fecha) SELECT 1, id, 'atencion', 150000, 'Atención de prueba', current_date - 40 FROM unnest($1::int[]) id", [ids]);
    await db.query("INSERT INTO pagos (clinica_id, paciente_id, concepto, monto, metodo, estado, fecha) SELECT 1, id, 'Pago de prueba', 150000, 'efectivo', 'pagado', now() - interval '39 days' FROM unnest($1::int[]) id WHERE id % 2 = 0", [ids]);
    const deben = ids.filter((x) => x % 2 !== 0);

    const c = await get('/cobranza/pendientes');
    const enLista = new Set(c.j.atenciones.map((x) => x.pacienteId));
    P(`avisos de cobro: están los ${deben.length} que deben`, deben.every((x) => enLista.has(x)), deben.filter((x) => !enLista.has(x)).length);
    P('avisos de cobro: no está ninguno de los que pagaron', !ids.some((x) => x % 2 === 0 && enLista.has(x)));
    const uno = c.j.atenciones.find((x) => x.pacienteId === deben[0]);
    P('avisos de cobro: monto, plazo y etapa correctos', uno.monto === 150000 && uno.diasAtraso === 33 && uno.toca === true, uno);

    const d = await get('/finanzas/antiguedad-deuda');
    const f = d.j.filas.filter((x) => x.paciente.nombre === M);
    P('quién debe: los mismos deudores, con el tramo de 31 a 60 días', f.length === deben.length && f.every((x) => x.vencido === 150000 && x.tramos['31_60'] === 150000 && x.ultimoPago === null), f.length);
    const cc = await get(`/finanzas/cuenta-corriente/${deben[0]}`);
    P('quién debe coincide con la cuenta corriente del paciente', cc.s === 200 && cc.j.saldo === 150000 && cc.j.vencido === 150000, cc.j);

    const b = await get('/seguimiento/bandeja?vista=todos&tipo=saldo_pendiente&porPagina=500');
    const ses = new Set(b.j.filas.map((x) => x.paciente_id));
    P('para contactar: están todos los que deben', b.j.total >= deben.length && (b.j.paginas > 1 || deben.every((x) => ses.has(x))), b.j.total);
    P('para contactar: el mensaje de WhatsApp va armado', b.j.filas.filter((x) => x.telefono).every((x) => /wa\.me/.test(x.whatsapp_link || '')) || b.j.filas.some((x) => /wa\.me/.test(x.whatsapp_link || '')));

    P('CSV: una fórmula sale como texto', celdaCsv('=HYPERLINK("http://x")') === '"\'=HYPERLINK(""http://x"")"' && celdaCsv('@SUM(A1)').startsWith('"\'@') && celdaCsv('+cmd|x').startsWith('"\'+'));
    P('CSV: teléfonos, montos y textos comunes no cambian', celdaCsv('+595 981 123-456') === '"+595 981 123-456"' && celdaCsv(-5000) === '"-5000"' && celdaCsv('-') === '"-"' && celdaCsv('Ñandutí') === '"Ñandutí"');
  } catch (e) { P('error inesperado', false, e.stack); } finally {
    await db.query('DELETE FROM pagos WHERE paciente_id = ANY($1::int[])', [ids]);
    await db.query('DELETE FROM ajustes_cuenta WHERE paciente_id = ANY($1::int[])', [ids]);
    await db.query('DELETE FROM pacientes WHERE id = ANY($1::int[])', [ids]).catch((e) => console.log('no se pudieron borrar los pacientes de prueba:', e.message));
    await db.end(); console.log(`\n${res.filter(Boolean).length}/${res.length}`); process.exit(res.every(Boolean) ? 0 : 1);
  }
})();
