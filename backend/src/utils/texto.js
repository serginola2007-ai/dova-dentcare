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

// «1 turno», «3 turnos»: cant(n, 'turno(s) pendiente(s)'). Nunca mostrar «(s)» a una persona.
function cant(n, texto) {
  const uno = Number(n) === 1;
  const t = texto.replace(/ón\(es\)/g, uno ? 'ón' : 'ones').replace(/\((s|es)\)/g, (_t, fin) => (uno ? '' : fin));
  return `${Number(n).toLocaleString('es-PY')} ${t}`;
}

module.exports = { cant, str, celdaCsv };
