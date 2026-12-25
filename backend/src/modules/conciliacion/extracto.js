/* Lectura del extracto del banco (.csv o .xlsx). Cada banco lo arma distinto, así que se reconoce solo:
   - la fila de títulos puede venir después de unos renglones con los datos de la cuenta;
   - el importe puede estar en una columna con signo o separado en crédito y débito;
   - separador y números: 1.234.567 · 1,234,567.00 · (150.000) · 150.000- */
const ExcelJS = require('exceljs');
const { ApiError } = require('../../middlewares/error.middleware');
const { _internos: I } = require('../pacientes/pacientes.importar');

const MAX = 5000;
const TITULOS = {
  fecha: ['fecha', 'fecha movimiento', 'fecha operacion', 'fecha de operacion', 'fecha mov', 'fecha transaccion', 'fecha valor', 'fecha contable', 'dia'],
  descripcion: ['descripcion', 'concepto', 'detalle', 'movimiento', 'descripcion movimiento', 'transaccion', 'observacion', 'glosa'],
  referencia: ['referencia', 'nro comprobante', 'n comprobante', 'comprobante', 'nro operacion', 'numero de operacion', 'nro documento', 'documento', 'nro referencia', 'numero', 'nro'],
  credito: ['credito', 'creditos', 'haber', 'ingreso', 'ingresos', 'deposito', 'depositos', 'abono', 'importe credito', 'monto credito'],
  debito: ['debito', 'debitos', 'debe', 'egreso', 'egresos', 'extraccion', 'cargo', 'importe debito', 'monto debito'],
  importe: ['importe', 'monto', 'valor', 'importe gs', 'monto gs', 'importe pyg'],
  origen: ['ordenante', 'remitente', 'origen', 'nombre', 'titular origen', 'beneficiario', 'contraparte'],
};

function importe(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 100) / 100 : NaN;
  let t = String(v).replace(/gs\.?|pyg|₲|[\s\u00a0]/gi, '');
  if (!t || t === '-') return null;
  const neg = /^-|-$|^\(.*\)$/.test(t); t = t.replace(/^[+-]|-$|[()]/g, '');
  const dec = (t.match(/[.,](\d{1,2})$/) || [])[1];
  t = (dec ? t.slice(0, -(dec.length + 1)) : t).replace(/[.,]/g, '');
  if (!/^\d{1,13}$/.test(t)) return NaN;
  const n = Number(dec ? `${t}.${dec}` : t);
  return neg ? -n : n;
}
function columnas(fila) {
  const t = fila.map((c) => I.normalizar(I.valorCelda(c))); const m = {};
  for (const [k, nombres] of Object.entries(TITULOS)) { for (const n of nombres) { const i = t.indexOf(n); if (i >= 0 && !Object.values(m).includes(i)) { m[k] = i; break; } } }
  return m.fecha !== undefined && (m.importe !== undefined || m.credito !== undefined) ? m : null;
}
function filasCsv(buf) {
  if (buf.includes(0)) throw new ApiError(400, 'El archivo no parece una planilla de texto (CSV)');
  let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (_e) { t = new TextDecoder('windows-1252').decode(buf); }
  const renglones = t.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  // Los renglones de arriba (cuenta, titular) confunden al separador: se empieza a leer desde los títulos.
  for (let i = 0; i < Math.min(renglones.length, 40); i += 1) {
    const una = I.leerCsv(renglones[i]);
    if (una[0] && columnas(una[0])) return I.leerCsv(renglones.slice(i).join('\n')).map((f, k) => Object.assign(f, { nro: i + k + 1 }));
  }
  return [];
}
async function filasXlsx(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch (_e) { throw new ApiError(400, 'No se pudo leer el archivo de Excel. Guardalo como .xlsx (o como CSV) y probá de nuevo.'); }
  for (const h of wb.worksheets) {
    const filas = [];
    if (h.rowCount <= MAX + 60) h.eachRow({ includeEmpty: false }, (row) => { const f = []; for (let c = 1; c <= Math.min(row.cellCount, 60); c += 1) f.push(I.valorCelda(row.getCell(c).value)); f.nro = row.number; filas.push(f); });
    else throw new ApiError(400, `El extracto tiene más de ${MAX} movimientos. Descargalo por períodos más cortos.`);
    const i = filas.slice(0, 40).findIndex(columnas);
    if (i >= 0) return filas.slice(i);
  }
  return [];
}

// → { movimientos: [{ fecha, descripcion, referencia, importe }], errores: [{ fila, mensaje }] }
async function leer(archivo) {
  if (!archivo || !archivo.buffer || !archivo.buffer.length) throw new ApiError(400, 'Elegí el extracto (.csv o .xlsx)');
  const nombre = String(archivo.originalname || '').toLowerCase(); const zip = archivo.buffer.slice(0, 2).toString('latin1') === 'PK';
  if (nombre.endsWith('.pdf')) throw new ApiError(400, 'El extracto en PDF no se puede leer con seguridad: descargalo del banco como Excel o CSV');
  if (nombre.endsWith('.xls') && !zip) throw new ApiError(400, 'Formato .xls viejo: abrilo en Excel y guardalo como .xlsx o como CSV');
  const filas = zip ? await filasXlsx(archivo.buffer) : filasCsv(archivo.buffer);
  if (!filas.length) throw new ApiError(400, 'No encontré los títulos del extracto. Tiene que haber una columna «Fecha» y otra «Importe» (o «Crédito» y «Débito»).');
  const m = columnas(filas[0]); const movimientos = []; const errores = [];
  const dato = (f, k) => (m[k] === undefined || f[m[k]] === undefined ? '' : I.valorCelda(f[m[k]]));
  for (const f of filas.slice(1)) {
    if (!f.some((v) => String(v).trim() !== '')) continue;
    let imp;
    if (m.importe !== undefined && m.credito === undefined) imp = importe(dato(f, 'importe'));
    else { const c = importe(dato(f, 'credito')); const d = importe(dato(f, 'debito')); imp = Number.isNaN(c) || Number.isNaN(d) ? NaN : (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0); }
    const celda = dato(f, 'fecha'); const fe = I.fechaIso(typeof celda === 'string' ? celda.trim().replace(/\s+\d{1,2}:\d{2}.*$/, '') : celda);
    // Totales, saldos y renglones del pie: sin fecha.
    if (!fe.valor && !fe.error) continue;
    if (fe.error) { if (imp) errores.push({ fila: f.nro, mensaje: `Fecha no válida: «${I.limpio(celda).slice(0, 30)}»` }); continue; }
    if (Number.isNaN(imp)) { errores.push({ fila: f.nro, mensaje: 'El importe no se entiende' }); continue; }
    if (!imp) continue;
    movimientos.push({ fila: f.nro, fecha: fe.valor, importe: imp, descripcion: I.limpio([dato(f, 'descripcion'), dato(f, 'origen')].filter(Boolean).join(' · ')).slice(0, 300), referencia: I.limpio(dato(f, 'referencia')).slice(0, 80) || null });
    if (movimientos.length > MAX) throw new ApiError(400, `El extracto tiene más de ${MAX} movimientos. Descargalo por períodos más cortos.`);
  }
  if (!movimientos.length) throw new ApiError(400, errores.length ? `No se pudo leer ningún movimiento. Fila ${errores[0].fila}: ${errores[0].mensaje}` : 'El extracto no tiene movimientos');
  return { movimientos, errores };
}
module.exports = { leer, importe, columnas };
