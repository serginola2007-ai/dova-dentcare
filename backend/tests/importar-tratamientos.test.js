// Importar tratamientos y precios desde Excel/CSV: revisión, errores, existentes
// (saltar / actualizar precio), permisos y transacción.
// Requiere DATABASE_URL (dova_sim) y DOVA_URL.
const ExcelJS = require('exceljs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const B = (process.env.DOVA_URL || 'http://localhost:4500') + '/api'; const res = [];
const P = (n, ok, d) => { res.push(!!ok); console.log(ok ? 'OK  ' : 'MAL ', n, ok ? '' : String(JSON.stringify(d)).slice(0, 400)); };
const login = async (u, c) => { await db.query('DELETE FROM login_intentos'); return (await (await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: c }) })).json()).accessToken; };
const subir = async (tok, buf, nombre, campos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('archivo', new Blob([buf]), nombre);
  const r = await fetch(`${B}/tratamientos/importar`, { method: 'POST', headers: tok ? { authorization: `Bearer ${tok}` } : {}, body: fd });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const xlsx = async (filas) => { const wb = new ExcelJS.Workbook(); const h = wb.addWorksheet('Hoja1'); filas.forEach((f) => h.addRow(f)); return Buffer.from(await wb.xlsx.writeBuffer()); };

(async () => {
  await db.query("UPDATE usuarios SET debe_cambiar_clave=false WHERE username IN ('admin','recep1') AND clinica_id=1");
  try {
    const A = await login('admin', 'admin');
    const R = await login('recep1', 'clave123');
    const suf = `T${Date.now() % 100000}`;
    await db.query("INSERT INTO tratamientos (clinica_id, nombre, precio, activo) VALUES (1, $1, 100000, true)", [`Limpieza ${suf}`]);
    const buf = await xlsx([
      ['Prestación', 'Arancel', 'Especialidad', 'Minutos', 'Detalle'],
      [`limpieza ${suf}`, '150.000', 'Prevención', 45, ''],
      [`Resina ${suf}`, 'Gs. 250.000', 'Operatoria', '60 min', 'Una cara'],
      [`Endo ${suf}`, 900000, 'Endodoncia', 999, ''],
      [`Sin precio ${suf}`, '', '', '', ''],
      [`Resina ${suf}`, 260000, '', '', ''],
      ['', 5000, '', '', ''],
    ]);
    P('sin sesión: 401', (await subir(null, buf, 't.xlsx')).s === 401);
    P('sin permiso (recepción): 403', (await subir(R, buf, 't.xlsx', { modo: 'importar' })).s === 403);
    const pl = await fetch(`${B}/tratamientos/importar/plantilla`, { headers: { authorization: `Bearer ${A}` } });
    P('planilla modelo .xlsx', pl.status === 200 && /spreadsheetml/.test(pl.headers.get('content-type')));
    P('la ruta del tratamiento por id sigue andando', (await fetch(`${B}/tratamientos/999999`, { headers: { authorization: `Bearer ${A}` } })).status === 404);

    const rev = await subir(A, buf, 't.xlsx', { modo: 'revisar', existentes: 'actualizar' });
    P('reconoce columnas con otros nombres', rev.s === 200 && ['nombre', 'precio', 'categoria', 'duracion', 'descripcion'].every((c) => rev.j.columnas.some((x) => x.campo === c)), rev.j && rev.j.columnas);
    P('nuevos y existentes (sin importar mayúsculas)', rev.j.nuevos === 2 && rev.j.yaExisten === 1, rev.j);
    P('errores: sin precio, repetido y sin nombre', rev.j.conErrores === 3, rev.j.errores);
    P('duración fuera de rango: aviso', rev.j.avisos.some((a) => a.avisos.some((x) => /Duración/.test(x))), rev.j.avisos);
    P('muestra el cambio de precio', rev.j.cambiosPrecio.length === 1 && rev.j.cambiosPrecio[0].antes === 100000 && rev.j.cambiosPrecio[0].despues === 150000, rev.j.cambiosPrecio);
    P('revisar no guarda', (await db.query('SELECT count(*)::int n FROM tratamientos WHERE clinica_id=1 AND nombre=$1', [`Resina ${suf}`])).rows[0].n === 0);

    const salta = await subir(A, buf, 't.xlsx', { modo: 'importar', existentes: 'saltar' });
    P('importa los nuevos y salta el existente', salta.s === 200 && salta.j.creados === 2 && salta.j.omitidos === 1 && salta.j.actualizados === 0, salta.j);
    const resina = (await db.query('SELECT precio::int, categoria, duracion_minutos, descripcion FROM tratamientos WHERE clinica_id=1 AND nombre=$1', [`Resina ${suf}`])).rows[0];
    P('guarda precio, categoría, duración y descripción', resina && resina.precio === 250000 && resina.categoria === 'Operatoria' && resina.duracion_minutos === 60 && resina.descripcion === 'Una cara', resina);
    P('el existente no cambió', (await db.query('SELECT precio::int p FROM tratamientos WHERE clinica_id=1 AND nombre=$1', [`Limpieza ${suf}`])).rows[0].p === 100000);

    const act = await subir(A, buf, 't.xlsx', { modo: 'importar', existentes: 'actualizar' });
    P('actualizar: cambia precios de los que ya existen y no duplica', act.s === 200 && act.j.creados === 0 && act.j.actualizados === 3, act.j);
    P('el precio quedó actualizado', (await db.query('SELECT precio::int p FROM tratamientos WHERE clinica_id=1 AND nombre=$1', [`Limpieza ${suf}`])).rows[0].p === 150000);
    P('sin duplicados por nombre', (await db.query('SELECT count(*)::int n FROM tratamientos WHERE clinica_id=1 AND nombre ILIKE $1', [`%${suf}`])).rows[0].n === 3);

    const csv = Buffer.from(`Tratamiento;Precio\nCSV ${suf};"1.200.000"\n`, 'utf8');
    const rc = await subir(A, csv, 't.csv', { modo: 'importar' });
    P('también lee CSV con punto y coma', rc.s === 200 && rc.j.creados === 1, rc.j);
    const sinCols = await subir(A, await xlsx([['Algo', 'Otra'], ['x', 'y']]), 't.xlsx', { modo: 'revisar' });
    P('sin columnas de tratamiento y precio: 400 claro', sinCols.s === 400 && /Tratamiento.*Precio/.test(sinCols.j.error.message), sinCols.j);
    const vacio = await subir(A, await xlsx([['Tratamiento', 'Precio']]), 't.xlsx', { modo: 'revisar' });
    P('planilla vacía: mensaje de tratamientos', vacio.s === 400 && /un tratamiento/.test(vacio.j.error.message), vacio.j);
    const aud = (await db.query("SELECT count(*)::int n FROM auditoria WHERE clinica_id=1 AND modulo='tratamientos' AND accion='importar' AND creado_en > now() - interval '5 minutes'")).rows[0].n;
    P('queda en la auditoría', aud >= 3, aud);
  } catch (e) { P('sin errores', false, e.stack); }
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} pruebas OK`);
  await db.end();
  process.exit(ok === res.length ? 0 : 1);
})();
