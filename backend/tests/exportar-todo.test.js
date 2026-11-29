// Descargar todos los datos de la clínica (Configuración → Tus datos).
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const ExcelJS = require('exceljs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 500)); };
const req = async (m, url, body, tok) => {
  const r = await fetch(B + url, { method: m, headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { s: r.status, h: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
};
const login = async (u, p) => {
  await db.query('DELETE FROM login_intentos');
  const r = await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: p }) });
  return (await r.json()).accessToken;
};

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  try {
    const A = await login('admin', 'admin');
    const R = await login('recep1', 'clave123');
    P('sin sesión no descarga', (await req('GET', '/clinica/exportar-todo?formato=xlsx')).s === 401);
    P('recepción no descarga todo', (await req('GET', '/clinica/exportar-todo?formato=xlsx', undefined, R)).s === 403);
    const antes = (await db.query("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND accion='exportar_todo'")).rows[0].n;
    const t0 = Date.now();
    const r = await req('GET', '/clinica/exportar-todo?formato=xlsx', undefined, A);
    P('el administrador descarga el Excel', r.s === 200 && /spreadsheetml/.test(r.h.get('content-type')) && /attachment; filename="dova-dova-todos-los-datos-\d{4}-\d{2}-\d{2}\.xlsx"/.test(r.h.get('content-disposition')), { s: r.s, ct: r.h.get('content-type'), cd: r.h.get('content-disposition') });
    P('tarda menos de 60 segundos', Date.now() - t0 < 60000, Date.now() - t0);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(r.buf);
    const hojas = wb.worksheets.map((w) => w.name);
    P('trae Índice, Pacientes, Turnos, Pagos, Cuotas y Presupuestos', ['Índice', 'Pacientes', 'Turnos', 'Pagos', 'Cuotas', 'Presupuestos', 'Ítems de presupuestos'].every((h) => hojas.includes(h)), hojas);
    P('muchas hojas (todas las tablas con datos)', hojas.length >= 20, hojas.length);
    const encabezados = new Set();
    wb.worksheets.forEach((w) => w.getRow(1).eachCell((c) => encabezados.add(String(c.value))));
    const secretas = [...encabezados].filter((c) => /password|totp|token|_hash$|^hash$|clave_hash|refresh/.test(c));
    P('ninguna columna secreta (contraseñas, 2 pasos, tokens)', secretas.length === 0, secretas);
    P('no incluye tablas de sesiones ni enlaces privados', !hojas.some((h) => /sesiones|login|enlaces|push|refresh/i.test(h)) || hojas.includes('Sesiones tratamiento'), hojas);
    const hp = wb.getWorksheet('Pacientes');
    const enDb = (await db.query('SELECT count(*)::int n FROM pacientes WHERE clinica_id=1')).rows[0].n;
    P('todos los pacientes de la clínica', hp.rowCount - 1 === enDb, { excel: hp.rowCount - 1, enDb });
    const idsExcel = []; const colId = hp.getRow(1).values.indexOf('id'); const colCli = hp.getRow(1).values.indexOf('clinica_id');
    hp.eachRow((row, i) => { if (i > 1) idsExcel.push([row.getCell(colId).value, row.getCell(colCli).value]); });
    P('ningún paciente de otra clínica', idsExcel.every(([, c]) => Number(c) === 1), idsExcel.filter(([, c]) => Number(c) !== 1).slice(0, 3));
    const hu = wb.getWorksheet('Usuarios');
    P('usuarios sin contraseña', hu && !hu.getRow(1).values.includes('password_hash') && hu.getRow(1).values.includes('username'), hu && hu.getRow(1).values);
    // Hijas: los egresos de caja (sin pago) también salen.
    const egresosDb = (await db.query(`SELECT count(*)::int n FROM caja_movimientos m JOIN caja_aperturas a ON a.id=m.caja_apertura_id WHERE a.clinica_id=1 AND m.pago_id IS NULL`)).rows[0].n;
    const hc = wb.worksheets.find((w) => /caja movimientos/i.test(w.name));
    let egresosExcel = 0;
    if (hc) { const col = hc.getRow(1).values.indexOf('pago_id'); hc.eachRow((row, i) => { if (i > 1 && (row.getCell(col).value === null || row.getCell(col).value === undefined || row.getCell(col).value === '')) egresosExcel++; }); }
    P('movimientos de caja sin pago (egresos) incluidos', egresosDb === 0 || egresosExcel === egresosDb, { egresosDb, egresosExcel, hoja: hc && hc.name });
    const cuotasDb = (await db.query('SELECT count(*)::int n FROM cuotas c JOIN planes_pago p ON p.id=c.plan_pago_id WHERE p.clinica_id=1')).rows[0].n;
    P('todas las cuotas de la clínica', wb.getWorksheet('Cuotas').rowCount - 1 === cuotasDb, { excel: wb.getWorksheet('Cuotas').rowCount - 1, cuotasDb });
    const despues = (await db.query("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND accion='exportar_todo'")).rows[0].n;
    P('queda en la auditoría', despues === antes + 1, { antes, despues });

    // Celdas peligrosas o enormes
    const { exportar } = require('../src/modules/clinica/exportar-todo'); void exportar;
    const mod = require('../src/modules/clinica/exportar-todo');
    P('excluye tablas del sistema', mod.EXCLUIR.has('sesiones') && mod.EXCLUIR.has('refresh_tokens') && mod.EXCLUIR.has('web_codigos'));
    P('reconoce columnas secretas', ['password_hash', 'totp_secreto', 'token_hash', 'clave_hash', 'web_token_hash'].every((c) => mod.COLUMNA_SECRETA.test(c)) && !mod.COLUMNA_SECRETA.test('hash_documento') && !mod.COLUMNA_SECRETA.test('nombre'));
  } catch (e) { P('sin errores', false, e.stack); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
