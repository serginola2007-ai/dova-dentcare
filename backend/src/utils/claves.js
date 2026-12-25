/* Cifrado de contraseñas: un solo lugar y un solo costo para personal y portal.
   Si el costo cambia entre cuentas (o con la clave de mentira), la demora del ingreso revela qué usuarios existen. */
const bcrypt = require('bcryptjs');

const RONDAS = 12;
const FALSA = bcrypt.hashSync('no-existe-esta-cuenta', RONDAS);
const costo = (h) => { try { return bcrypt.getRounds(h); } catch (_e) { return 0; } };

const cifrar = (clave) => bcrypt.hash(clave, RONDAS);
// `hash` vacío = la cuenta no existe: se tarda lo mismo y da falso.
async function comparar(clave, hash) {
  const ok = await bcrypt.compare(clave, hash || FALSA);
  if (hash && !ok && costo(hash) < RONDAS) await bcrypt.compare(clave, FALSA);
  return !!hash && ok;
}
// Cuentas cifradas con un costo menor: se actualizan al ingresar bien.
const convieneRecifrar = (hash) => costo(hash) < RONDAS;

module.exports = { cifrar, comparar, convieneRecifrar };
