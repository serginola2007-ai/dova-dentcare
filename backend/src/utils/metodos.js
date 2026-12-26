/* Cómo se llama cada forma de pago en informes, reportes y mensajes: los nombres que la clínica puso en Facturación → Configuración
   y, para lo demás, los de siempre. «tarjeta» es el código viejo de la tarjeta de crédito: se muestra y se filtra junto con ella. */
const { query } = require('../config/db');
const BASE = { efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta_debito: 'Tarjeta de débito', tarjeta_credito: 'Tarjeta de crédito', qr: 'QR', otro: 'Otro' };
const codigo = (m) => (m === 'tarjeta' ? 'tarjeta_credito' : m);
async function nombres(clinicaId) {
  const l = (await query('SELECT metodos_pago AS m FROM facturacion_config WHERE clinica_id=$1', [clinicaId])).rows[0]; const n = { ...BASE };
  const lista = (l && Array.isArray(l.m) ? l.m : []).filter((x) => x && x.codigo && x.nombre);
  for (const x of lista) if (x.codigo !== 'tarjeta' || !lista.some((y) => y.codigo === 'tarjeta_credito')) n[codigo(x.codigo)] = x.nombre;
  return n;
}
const nombre = (n, m) => n[codigo(m)] || m;
// Los códigos guardados que corresponden a uno elegido en un filtro.
const codigos = (m) => (codigo(m) === 'tarjeta_credito' ? ['tarjeta', 'tarjeta_credito'] : [m]);
// Junta las filas { metodo, cantidad, total } de un mismo método y les pone nombre.
function agrupar(filas, n) {
  const g = new Map(); for (const f of filas) { const k = nombre(n, f.metodo); const x = g.get(k) || { metodo: k, cantidad: 0, total: 0 }; x.cantidad += Number(f.cantidad); x.total += Number(f.total); g.set(k, x); }
  return [...g.values()].sort((a, b) => b.total - a.total);
}
module.exports = { nombres, nombre, codigos, codigo, agrupar };
