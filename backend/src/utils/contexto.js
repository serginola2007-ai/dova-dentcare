/* Datos del pedido actual (IP) disponibles en cualquier parte del código sin
   pasarlos a mano: la auditoría los toma de acá. */
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();
const middleware = (req, res, next) => als.run({ ip: req.ip }, next);
const actual = () => als.getStore() || {};
// Ejecuta fn con otro contexto (por ejemplo, otra sucursal) sin tocar el del pedido.
const correr = (datos, fn) => als.run(datos, fn);
module.exports = { middleware, actual, correr };
