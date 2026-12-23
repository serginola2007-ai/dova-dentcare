/* Importar la lista de tratamientos y precios desde Excel (.xlsx) o CSV, para
   empezar a usar DOVA sin cargar los precios uno por uno.
   - GET  /tratamientos/importar/plantilla → planilla modelo
   - POST /tratamientos/importar           → multipart: archivo, modo=revisar|importar, existentes=saltar|actualizar
   Un tratamiento "ya existe" si tiene el mismo nombre (sin importar tildes ni
   mayúsculas). "actualizar" cambia su precio (y lo que traiga la planilla);
   "saltar" no lo toca. Todo se guarda en una sola transacción. */
const express = require('express');
const multer = require('multer');
const ExcelJS = require('exceljs');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const { getClient } = require('../../config/db');
const auditoria = require('../../utils/auditoria');
const { leerArchivo, valorCelda, normalizar, limpio, montoGs, MAX_BYTES } = require('../pacientes/pacientes.importar')._internos;

const COLUMNAS = {
  nombre: ['tratamiento', 'nombre', 'nombre del tratamiento', 'prestacion', 'servicio', 'procedimiento', 'descripcion del tratamiento'],
  precio: ['precio', 'precio gs', 'arancel', 'valor', 'costo', 'monto', 'importe', 'precio de lista'],
  categoria: ['categoria', 'especialidad', 'area', 'rubro', 'tipo'],
  duracion: ['duracion', 'duracion min', 'duracion minutos', 'minutos', 'tiempo', 'tiempo min'],
  descripcion: ['descripcion', 'detalle', 'observaciones', 'nota', 'notas'],
};
const ETIQUETAS = { nombre: 'Tratamiento', precio: 'Precio', categoria: 'Categoría', duracion: 'Duración', descripcion: 'Descripción' };

function detectar(encabezados) {
  const mapa = {}; const ignoradas = [];
  encabezados.forEach((h, i) => {
    const n = normalizar(h);
    if (!n) return;
    const campo = Object.keys(COLUMNAS).find((k) => COLUMNAS[k].includes(n));
    if (campo && mapa[campo] === undefined) mapa[campo] = i; else ignoradas.push(limpio(h));
  });
  return { mapa, ignoradas };
}

function convertir(celdas, mapa) {
  const tomar = (k) => (mapa[k] === undefined ? '' : valorCelda(celdas[mapa[k]]));
  const d = {}; const errores = []; const avisos = [];
  d.nombre = limpio(tomar('nombre')).slice(0, 151);
  if (!d.nombre) errores.push('Falta el nombre del tratamiento');
  else if (d.nombre.length > 150) errores.push('Nombre demasiado largo (máximo 150)');
  const p = montoGs(tomar('precio'));
  if (p.error) errores.push(p.error.replace('Saldo', 'Precio'));
  else if (p.valor === null) errores.push('Falta el precio');
  else if (p.valor < 0) errores.push('El precio no puede ser negativo');
  else if (p.valor > 1000000000) errores.push('Precio demasiado alto: revisá el número');
  else d.precio = p.valor;
  const cat = limpio(tomar('categoria'));
  if (cat) d.categoria = cat.slice(0, 80);
  const dur = tomar('duracion');
  if (dur !== '' && dur !== null) {
    const m = Number(String(dur).replace(/min(utos)?|\s/gi, ''));
    if (Number.isInteger(m) && m >= 5 && m <= 480) d.duracion = m;
    else avisos.push(`Duración "${limpio(dur).slice(0, 15)}" no válida (de 5 a 480 minutos): queda vacía`);
  }
  const desc = limpio(tomar('descripcion'));
  if (desc) d.descripcion = desc.slice(0, 2000);
  return { datos: d, errores, avisos };
}

async function analizar(cliente, clinicaId, filas) {
  const { mapa, ignoradas } = detectar(filas[0].map((h) => valorCelda(h)));
  if (mapa.nombre === undefined || mapa.precio === undefined) {
    throw new ApiError(400, 'No encontré las columnas "Tratamiento" y "Precio". La primera fila tiene que tener los títulos. Descargá la planilla modelo.');
  }
  const existentes = new Map((await cliente.query('SELECT id, nombre, precio, activo FROM tratamientos WHERE clinica_id=$1', [clinicaId])).rows.map((t) => [normalizar(t.nombre), t]));
  const vistos = new Map();
  const out = filas.slice(1).map((celdas, i) => {
    const r = convertir(celdas, mapa);
    r.fila = celdas.nro || i + 2;
    const clave = normalizar(r.datos.nombre);
    if (clave) {
      if (vistos.has(clave)) r.errores.push(`Tratamiento repetido en la planilla (también en la fila ${vistos.get(clave)})`);
      else vistos.set(clave, r.fila);
      const ex = existentes.get(clave);
      if (ex) r.existente = { id: ex.id, nombre: ex.nombre, precio: Number(ex.precio) };
    }
    return r;
  });
  return { columnas: Object.entries(mapa).map(([campo, i]) => ({ campo, etiqueta: ETIQUETAS[campo], columna: limpio(valorCelda(filas[0][i])) })), ignoradas, filas: out };
}

function resumen(a) {
  const validas = a.filas.filter((r) => !r.errores.length);
  return {
    total: a.filas.length,
    nuevos: validas.filter((r) => !r.existente).length,
    yaExisten: validas.filter((r) => r.existente).length,
    conErrores: a.filas.filter((r) => r.errores.length).length,
    columnas: a.columnas, ignoradas: a.ignoradas,
    errores: a.filas.filter((r) => r.errores.length).slice(0, 200).map((r) => ({ fila: r.fila, errores: r.errores })),
    avisos: a.filas.filter((r) => r.avisos.length).slice(0, 200).map((r) => ({ fila: r.fila, avisos: r.avisos })),
    cambiosPrecio: validas.filter((r) => r.existente && r.existente.precio !== r.datos.precio).slice(0, 200)
      .map((r) => ({ fila: r.fila, nombre: r.existente.nombre, antes: r.existente.precio, despues: r.datos.precio })),
    muestra: validas.slice(0, 20).map((r) => ({ fila: r.fila, ...r.datos, existente: !!r.existente })),
  };
}

async function importar(cliente, clinicaId, a, existentes) {
  let creados = 0; let actualizados = 0; let omitidos = 0;
  for (const r of a.filas) {
    if (r.errores.length) continue;
    const d = r.datos;
    if (r.existente) {
      if (existentes !== 'actualizar') { omitidos += 1; continue; }
      await cliente.query(`UPDATE tratamientos SET precio=$3, categoria=COALESCE($4, categoria), duracion_minutos=COALESCE($5, duracion_minutos),
        descripcion=COALESCE($6, descripcion) WHERE clinica_id=$1 AND id=$2`, [clinicaId, r.existente.id, d.precio, d.categoria || null, d.duracion || null, d.descripcion || null]);
      actualizados += 1;
      continue;
    }
    const recall = await require('../recalls/sugerencias').tipoSugerido(clinicaId, d.nombre, d.categoria, cliente);
    await cliente.query('INSERT INTO tratamientos (clinica_id, nombre, precio, categoria, duracion_minutos, descripcion, activo, recall_tipo_id) VALUES ($1,$2,$3,$4,$5,$6,true,$7)',
      [clinicaId, d.nombre, d.precio, d.categoria || null, d.duracion || null, d.descripcion || null, recall]);
    creados += 1;
  }
  return { creados, actualizados, omitidos };
}

const router = express.Router();
const subir = (req, res, next) => multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1, fields: 5 } }).single('archivo')(req, res, (err) => {
  if (err) return next(new ApiError(400, err.code === 'LIMIT_FILE_SIZE' ? 'El archivo pesa más de 5 MB' : 'No se pudo recibir el archivo'));
  return next();
});

router.get('/importar/plantilla', requirePermiso('tratamientos.manage'), async (req, res, next) => {
  try {
    const wb = new ExcelJS.Workbook(); wb.creator = 'DOVA';
    const h = wb.addWorksheet('Tratamientos');
    h.columns = [{ header: 'Tratamiento', width: 36 }, { header: 'Precio', width: 14 }, { header: 'Categoría', width: 18 }, { header: 'Duración (min)', width: 15 }, { header: 'Descripción', width: 40 }];
    h.getRow(1).font = { bold: true };
    h.addRow(['Limpieza dental', 180000, 'Prevención', 45, 'Ejemplo: borrar esta fila']);
    h.addRow(['Restauración con resina', 250000, 'Operatoria', 45, '']);
    const a = wb.addWorksheet('Cómo llenarla');
    [['Obligatorio: Tratamiento y Precio (en guaraníes, solo el número: 180000).'], ['Categoría, Duración (en minutos) y Descripción son opcionales.'],
      ['Si un tratamiento ya existe en DOVA con el mismo nombre, podés elegir no tocarlo o actualizar su precio.'],
      ['Antes de guardar, DOVA muestra una revisión con los errores para corregirlos.']].forEach((f) => a.addRow(f));
    a.getColumn(1).width = 100;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="DOVA-planilla-tratamientos.xlsx"');
    await wb.xlsx.write(res); res.end();
  } catch (e) { next(e); }
});

router.post('/importar', requirePermiso('tratamientos.manage'), subir, async (req, res, next) => {
  const modo = req.body && req.body.modo === 'importar' ? 'importar' : 'revisar';
  const existentes = req.body && req.body.existentes === 'actualizar' ? 'actualizar' : 'saltar';
  let cliente;
  try {
    const filas = await leerArchivo(req.file, { cosa: 'un tratamiento', cosas: 'tratamientos' });
    cliente = await getClient();
    if (modo === 'revisar') return res.json({ modo, ...resumen(await analizar(cliente, req.clinicaId, filas)) });
    await cliente.query('BEGIN');
    await cliente.query("SELECT pg_advisory_xact_lock(hashtext('dova:importar-tratamientos:' || $1::text))", [req.clinicaId]);
    const a = await analizar(cliente, req.clinicaId, filas);
    const r = await importar(cliente, req.clinicaId, a, existentes);
    await cliente.query('COMMIT');
    await auditoria.registrar({
      clinicaId: req.clinicaId, usuarioId: req.usuario.id, usuarioNombre: req.usuario.nombre, accion: 'importar', modulo: 'tratamientos',
      detalle: { archivo: limpio(req.file.originalname || '').slice(0, 120), filas: a.filas.length, ...r, existentes },
    });
    return res.json({ modo, ...resumen(a), ...r });
  } catch (e) {
    if (cliente && modo === 'importar') await cliente.query('ROLLBACK').catch(() => {});
    return next(e);
  } finally { if (cliente) cliente.release(); }
});

module.exports = router;
