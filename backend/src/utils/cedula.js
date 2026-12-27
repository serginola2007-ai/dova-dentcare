// La cédula se guarda sin puntos ni espacios: «4.567.890» y «4567890» son la misma persona.
// La base hace lo mismo con el disparador `dova_pacientes_ci` (migración 0094), por si algún camino no pasa por acá.
const limpiarCi = (v) => (v === null || v === undefined ? v : String(v).replace(/[.,\s]/g, ''));
module.exports = { limpiarCi };
