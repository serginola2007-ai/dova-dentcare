/* Descargar TODOS los datos de la clínica en un Excel (una hoja por tabla).
   Es la salida que prometen los términos (fin del servicio y portabilidad):
   la clínica se lleva sus datos sin depender de DOVA.

   - Se descubren las tablas con clinica_id del propio esquema (nombres de la
     base, nunca del cliente) y sus tablas hijas directas sin clinica_id
     (cuotas, ítems de presupuesto…), filtradas por la clave foránea.
   - Nunca salen contraseñas, claves de dos pasos, tokens ni enlaces privados.
   - Las firmas e imágenes guardadas como texto se reemplazan por una marca:
     el Excel no las puede mostrar y una celda tiene un máximo de 32.767 letras.
   - Se escribe en streaming (no arma todo en memoria) y queda en la auditoría. */
const ExcelJS = require('exceljs');
const { query } = require('../../config/db');
const auditoria = require('../../utils/auditoria');

// Tablas que no son datos de la clínica sino del funcionamiento del sistema.
const EXCLUIR = new Set([
  'api_claves', 'api_registros',
  'sesiones', 'login_intentos', 'push_suscripciones', 'seed_historial', 'pgmigrations',
  'cobranza_enlaces', 'avisos_enlaces', 'turno_enlaces', 'web_codigos', 'refresh_tokens', 'limites_pedidos',
]);
// Columnas que nunca salen (secretos).
const COLUMNA_SECRETA = /(password|clave_hash|_hash$|^hash$|totp|token|secreto|secret|recuperacion|refresh)/i;
// Columnas con imágenes o firmas en texto.
const COLUMNA_IMAGEN = /(firma|imagen_base64|foto_base64|data_url|dataurl)/i;
const MAX_CELDA = 32000;
const MAX_FILAS = 200000;

const NOMBRES = {
  pacientes: 'Pacientes', turnos: 'Turnos', historia_clinica: 'Historia clínica', odontograma_piezas: 'Odontograma',
  presupuestos: 'Presupuestos', presupuesto_items: 'Ítems de presupuestos', planes_pago: 'Planes de pago', cuotas: 'Cuotas',
  pagos: 'Pagos', ajustes_cuenta: 'Cargos y ajustes', tratamientos: 'Tratamientos', odontologos: 'Odontólogos',
  insumos: 'Insumos', usuarios: 'Usuarios', auditoria: 'Auditoría', consentimientos: 'Consentimientos',
};

function valorCelda(col, v) {
  if (v === null || v === undefined) return null;
  if (COLUMNA_IMAGEN.test(col) && typeof v === 'string' && v.length > 200) return '[firma o imagen guardada en DOVA]';
  if (Buffer.isBuffer(v)) return `[archivo de ${v.length} bytes]`;
  if (v instanceof Date) return v;
  if (Array.isArray(v) || typeof v === 'object') v = JSON.stringify(v);
  if (typeof v === 'string' && v.length > MAX_CELDA) return `${v.slice(0, MAX_CELDA)}… [recortado: ${v.length} caracteres]`;
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return `'${v}`; // que Excel no lo tome como fórmula
  return v;
}

async function tablasDeLaClinica() {
  const r = await query(`
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables t ON t.table_name=c.table_name AND t.table_schema=c.table_schema AND t.table_type='BASE TABLE'
    WHERE c.table_schema='public' AND c.column_name='clinica_id' ORDER BY c.table_name`);
  const directas = r.rows.map((x) => x.table_name).filter((t) => /^[a-z0-9_]+$/.test(t) && !EXCLUIR.has(t) && t !== 'clinicas');
  const conClinica = new Set(directas);
  // Hijas directas: tablas SIN clinica_id con una FK hacia una tabla de la clínica.
  const fk = await query(`
    SELECT tc.table_name AS hija, kcu.column_name AS columna, ccu.table_name AS padre
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name=tc.constraint_name AND kcu.table_schema=tc.table_schema
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name=tc.constraint_name AND ccu.table_schema=tc.table_schema
    WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public' AND ccu.column_name='id'
    ORDER BY tc.table_name`);
  // Una fila hija es de la clínica si CUALQUIERA de sus claves foráneas apunta a
  // una fila de la clínica (p. ej. un egreso de caja no tiene pago, pero sí caja).
  const hijas = new Map();
  for (const f of fk.rows) {
    if (conClinica.has(f.hija) || EXCLUIR.has(f.hija) || !conClinica.has(f.padre)) continue;
    if (![f.hija, f.columna, f.padre].every((x) => /^[a-z0-9_]+$/.test(x))) continue;
    if (!hijas.has(f.hija)) hijas.set(f.hija, { hija: f.hija, relaciones: [] });
    const h = hijas.get(f.hija);
    if (!h.relaciones.some((r) => r.columna === f.columna)) h.relaciones.push({ columna: f.columna, padre: f.padre });
  }
  return { directas, hijas: [...hijas.values()] };
}

async function columnas(tabla) {
  const r = await query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position`, [tabla]);
  return r.rows.map((x) => x.column_name).filter((c) => !COLUMNA_SECRETA.test(c) && /^[a-z0-9_]+$/.test(c));
}

/* Escribe el Excel en `res`. */
async function exportar(clinicaId, usuario, res) {
  const cid = Number(clinicaId);
  const cli = (await query('SELECT nombre, slug FROM clinicas WHERE id=$1', [cid])).rows[0] || { nombre: 'Clínica', slug: 'clinica' };
  const { directas, hijas } = await tablasDeLaClinica();
  const fecha = require('../../utils/recurso').hoyIso();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="dova-${String(cli.slug).replace(/[^a-z0-9-]/g, '')}-todos-los-datos-${fecha}.xlsx"`);
  res.setHeader('Cache-Control', 'no-store');

  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
  wb.creator = 'DOVA'; wb.created = new Date();
  const indice = wb.addWorksheet('Índice');
  indice.columns = [{ header: 'Hoja', key: 'hoja', width: 34 }, { header: 'Tabla en DOVA', key: 'tabla', width: 30 }, { header: 'Filas', key: 'filas', width: 10 }];
  const resumen = [];
  const usadas = new Set(['Índice']);
  const nombreHoja = (t) => {
    let base = (NOMBRES[t] || t.replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase())).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
    let n = base; let i = 2;
    while (usadas.has(n)) { n = `${base.slice(0, 28)} ${i}`; i++; }
    usadas.add(n); return n;
  };

  const volcar = async (tabla, sql, params) => {
    const cols = await columnas(tabla);
    if (!cols.length) return;
    const lista = cols.map((c) => `t."${c}"`).join(', ');
    const r = await query(sql.replace('{cols}', lista), params);
    if (!r.rowCount) { resumen.push({ hoja: '-', tabla, filas: 0 }); return; }
    const hoja = nombreHoja(tabla);
    const ws = wb.addWorksheet(hoja);
    ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.min(40, Math.max(10, c.length + 2)) }));
    ws.getRow(1).font = { bold: true };
    for (const row of r.rows.slice(0, MAX_FILAS)) {
      const fila = {};
      for (const c of cols) fila[c] = valorCelda(c, row[c]);
      ws.addRow(fila).commit();
    }
    await ws.commit();
    resumen.push({ hoja, tabla, filas: Math.min(r.rowCount, MAX_FILAS) });
  };

  // Primero las tablas principales, en un orden fácil de leer; después el resto.
  const prioridad = Object.keys(NOMBRES);
  const ordenadas = [...directas].sort((a, b) => ((prioridad.indexOf(a) + 1 || 999) - (prioridad.indexOf(b) + 1 || 999)) || a.localeCompare(b));
  for (const t of ordenadas) {
    const tieneId = (await query(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='id'`, [t])).rowCount;
    // La auditoría puede ser enorme: van los últimos 50.000 registros (lo más reciente primero).
    const orden = t === 'auditoria' ? 'ORDER BY t.id DESC' : (tieneId ? 'ORDER BY t.id' : '');
    await volcar(t, `SELECT {cols} FROM "${t}" t WHERE t.clinica_id=$1 ${orden} LIMIT ${t === 'auditoria' ? 50000 : MAX_FILAS + 1}`, [cid]);
  }
  for (const h of hijas) {
    const donde = h.relaciones.map((r) => `t."${r.columna}" IN (SELECT id FROM "${r.padre}" WHERE clinica_id=$1)`).join(' OR ');
    await volcar(h.hija, `SELECT {cols} FROM "${h.hija}" t WHERE ${donde} LIMIT ${MAX_FILAS + 1}`, [cid]);
  }

  // La clínica misma (sin secretos)
  await volcar('clinicas', 'SELECT {cols} FROM clinicas t WHERE t.id=$1', [cid]);

  indice.addRow({ hoja: `Datos de ${cli.nombre}`, tabla: `Descargado el ${new Date().toLocaleString('es-PY', { timeZone: process.env.DOVA_TZ || 'America/Asuncion', hour12: false })}`, filas: null }).commit();
  indice.addRow({ hoja: 'No incluye contraseñas ni enlaces privados. Las firmas e imágenes se marcan como «guardada en DOVA».', tabla: '', filas: null }).commit();
  indice.addRow({}).commit();
  for (const x of resumen.filter((r) => r.filas > 0)) indice.addRow(x).commit();
  await indice.commit();
  await wb.commit();

  await auditoria.registrar({
    clinicaId: cid, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'exportar_todo', modulo: 'clinica',
    detalle: { hojas: resumen.filter((r) => r.filas > 0).length, filas: resumen.reduce((a, r) => a + r.filas, 0) },
  });
}

module.exports = { exportar, tablasDeLaClinica, COLUMNA_SECRETA, EXCLUIR };
