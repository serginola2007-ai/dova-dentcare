// Importar pacientes con "Saldo anterior": lectura de montos, revisión, permiso,
// carga en la cuenta del paciente y que reimportar no duplique.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const ExcelJS = require('exceljs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const login = async (u, c) => { await db.query('DELETE FROM login_intentos'); return (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: c }) })).json()).accessToken; };
const subir = async (tok, buf, campos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('archivo', new Blob([buf]), 'saldos.xlsx');
  const r = await fetch(`${B}/pacientes/importar`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: fd });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const xlsx = async (filas) => { const wb = new ExcelJS.Workbook(); const h = wb.addWorksheet('Hoja1'); filas.forEach((f) => h.addRow(f)); return Buffer.from(await wb.xlsx.writeBuffer()); };

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  await db.query('UPDATE clinicas SET fecha_bloqueo_contable=NULL WHERE id=1');
  try {
    const { montoGs, SALDO_MOTIVO } = require('../src/modules/pacientes/pacientes.importar')._internos;
    P('lee 1.500.000', montoGs('1.500.000').valor === 1500000);
    P('lee "Gs. 250.000"', montoGs('Gs. 250.000').valor === 250000);
    P('lee un número de Excel', montoGs(150000).valor === 150000);
    P('lee "1500000,00"', montoGs('1500000,00').valor === 1500000);
    P('lee un saldo negativo', montoGs('-50.000').valor === -50000);
    P('vacío no es error', montoGs('').valor === null && !montoGs('').error);
    P('texto suelto es error', !!montoGs('mucho').error);

    const A = await login('admin', 'admin');
    const R = await login('recep1', 'clave123');
    const suf = String(Date.now() % 100000).padStart(5, '0');
    const ci = (n) => `8${suf}${n}`;
    await db.query("INSERT INTO pacientes (clinica_id, nombre, apellido, ci) VALUES (1,'Ya','Estaba',$1)", [ci(9)]);
    const buf = await xlsx([
      ['Nombre', 'Apellido', 'C.I.', 'Saldo anterior'],
      ['Ana', 'Saldo Uno', ci(1), '1.200.000'],
      ['Beto', 'Saldo Dos', ci(2), 350000],
      ['Caro', 'Sin Saldo', ci(3), ''],
      ['Dani', 'A Favor', ci(4), '-80.000'],
      ['Eli', 'Mal', ci(5), 'mucho'],
      ['Ya', 'Estaba', ci(9), '90.000'],
    ]);
    const rev = await subir(A, buf, { modo: 'revisar' });
    P('la revisión reconoce la columna de saldo', rev.s === 200 && rev.j.columnas.some((c) => c.campo === 'saldo'), rev.j && rev.j.columnas);
    P('la revisión suma los saldos (incluye al que ya existía)', rev.j.saldos.cantidad === 3 && rev.j.saldos.total === 1640000, rev.j.saldos);
    P('saldo con texto: fila con error', rev.j.errores.some((e) => e.errores.some((x) => /Saldo no reconocido/.test(x))), rev.j.errores);
    P('saldo a favor: aviso, no se importa', rev.j.avisos.some((e) => e.avisos.some((x) => /a favor/.test(x))), rev.j.avisos);
    const cuentaAntes = (await db.query("SELECT count(*)::int n FROM ajustes_cuenta WHERE clinica_id=1 AND motivo=$1", [SALDO_MOTIVO])).rows[0].n;
    P('revisar no guarda nada', (await db.query('SELECT count(*)::int n FROM pacientes WHERE clinica_id=1 AND ci=$1', [ci(1)])).rows[0].n === 0);

    const recImp = await subir(R, buf, { modo: 'importar' });
    P('sin permiso de ajustes no se importan saldos (403)', recImp.s === 403 && /saldos anteriores/.test(recImp.j.error.message), recImp);
    P('y no queda nada a medias', (await db.query('SELECT count(*)::int n FROM pacientes WHERE clinica_id=1 AND ci=$1', [ci(1)])).rows[0].n === 0);

    const imp = await subir(A, buf, { modo: 'importar' });
    P('el administrador importa', imp.s === 200 && imp.j.creados === 4 && imp.j.saldosCargados === 3, imp.j);
    const aj = (await db.query(`SELECT p.ci, a.monto::int, a.tipo FROM ajustes_cuenta a JOIN pacientes p ON p.id=a.paciente_id
      WHERE a.clinica_id=1 AND a.motivo=$1 AND p.ci LIKE $2 ORDER BY p.ci`, [SALDO_MOTIVO, `8${suf}%`])).rows;
    P('cada saldo entra como recargo por su monto', aj.length === 3 && aj.every((x) => x.tipo === 'recargo') && aj.map((x) => x.monto).join(',') === '1200000,350000,90000', aj);
    const pid = (await db.query('SELECT id FROM pacientes WHERE clinica_id=1 AND ci=$1', [ci(1)])).rows[0].id;
    const cc = await (await fetch(`${B}/finanzas/cuenta-corriente/${pid}`, { headers: { authorization: `Bearer ${A}` } })).json();
    const saldoCc = cc.saldo !== undefined ? cc.saldo : (cc.resumen && cc.resumen.saldo);
    P('la cuenta del paciente muestra la deuda', Number(saldoCc) === 1200000, cc);
    const re = await subir(A, buf, { modo: 'importar' });
    P('reimportar no duplica los saldos', re.s === 200 && re.j.saldosCargados === 0 && re.j.saldosOmitidos === 3, re.j);
    const cuentaDespues = (await db.query("SELECT count(*)::int n FROM ajustes_cuenta WHERE clinica_id=1 AND motivo=$1", [SALDO_MOTIVO])).rows[0].n;
    P('quedan exactamente 3 saldos nuevos', cuentaDespues - cuentaAntes === 3, { cuentaAntes, cuentaDespues });

    // Período cerrado: no se cargan saldos con fecha de hoy.
    await db.query('UPDATE clinicas SET fecha_bloqueo_contable=CURRENT_DATE WHERE id=1');
    const buf2 = await xlsx([['Nombre', 'Apellido', 'C.I.', 'Deuda'], ['Fede', 'Cerrado', ci(6), '10.000']]);
    const cerr = await subir(A, buf2, { modo: 'importar' });
    P('con el período cerrado no se importan saldos', cerr.s === 409, cerr);
    await db.query('UPDATE clinicas SET fecha_bloqueo_contable=NULL WHERE id=1');

    const pl = await fetch(`${B}/pacientes/importar/plantilla`, { headers: { authorization: `Bearer ${A}` } });
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(Buffer.from(await pl.arrayBuffer()));
    P('la planilla modelo trae la columna Saldo anterior', wb.getWorksheet('Pacientes').getRow(1).values.includes('Saldo anterior'));
  } catch (e) { P('sin errores', false, e.stack); }
  await db.query('UPDATE clinicas SET fecha_bloqueo_contable=NULL WHERE id=1');
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
