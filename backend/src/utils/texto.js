/* Convierte a texto un dato que llega del pedido. Un objeto o una lista
   (que ninguna pantalla manda) se rechaza: antes terminaba guardado como
   "[object Object]". */
const { ApiError } = require('../middlewares/error.middleware');

function str(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'object') throw new ApiError(400, 'Algún dato tiene un formato inválido');
  return String(v);
}

/* Celda para un CSV. Un texto que Excel tomaría como fórmula (empieza con = + - @ o tabulador) sale con un
   apóstrofo adelante: un paciente puede escribir su nombre en la página web y no tiene que poder ejecutar nada
   en la computadora de la clínica. Los números y teléfonos (+595…, -5000) quedan igual. */
function celdaCsv(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?[\d\s.,()-]+$/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}

module.exports = { str, celdaCsv };
