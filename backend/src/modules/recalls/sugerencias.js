/* Control periódico sugerido para un tratamiento, por su nombre y categoría.
   Se usa al crear o importar un tratamiento (si no se eligió nada) y en la migración 0070 para
   completar los tratamientos que nunca tuvieron control. Devuelve el código del tipo de control o null. */
const REGLAS = [
  // [patrón sobre "nombre categoría", código]. Orden: lo más específico primero.
  [/retiro de brackets|contenci[oó]n|retenedor/i, 'contencion_ortodoncia'],
  [/mantenimiento periodontal|raspaje|alisado radicular|periodon/i, 'perio_mantenimiento'],
  [/limpieza|profilaxis|tartrectom|destartraje/i, 'profilaxis'],
  [/fl[uú]or/i, 'fluor'],
  [/sellante/i, 'sellantes'],
  [/endodoncia|conducto|pulpectom/i, 'control_endodoncia'],
  [/implante/i, 'control_implante'],
  [/corona|pr[oó]tesis|puente|incrustaci[oó]n|carilla/i, 'control_protesis'],
];

function codigoSugerido(nombre, categoria) {
  const texto = `${nombre || ''} ${categoria || ''}`;
  // Controles de ortodoncia o urgencias no generan otro control.
  if (/control de|urgencia|consulta|diagn[oó]stico/i.test(nombre || '')) return null;
  const r = REGLAS.find(([re]) => re.test(texto));
  return r ? r[1] : null;
}

// Id del tipo de control sugerido en esa clínica (activo), o null.
async function tipoSugerido(clinicaId, nombre, categoria, cliente) {
  const codigo = codigoSugerido(nombre, categoria);
  if (!codigo) return null;
  const q = cliente || require('../../config/db');
  const r = await q.query('SELECT id FROM recall_tipos WHERE clinica_id=$1 AND codigo=$2 AND activo LIMIT 1', [clinicaId, codigo]);
  return r.rows[0] ? r.rows[0].id : null;
}

module.exports = { REGLAS, codigoSugerido, tipoSugerido };
