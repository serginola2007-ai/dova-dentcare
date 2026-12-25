require('dotenv').config();
// Mínimo privilegio en la base: si está APP_DATABASE_URL (usuario dova_app, solo
// datos), la aplicación en marcha usa esa conexión. Las migraciones y el seed
// corren aparte con DATABASE_URL / MIGRATION_DATABASE_URL (usuario dueño).
if (process.env.APP_DATABASE_URL) process.env.DATABASE_URL = process.env.APP_DATABASE_URL;
const app = require('./app');
const env = require('./config/env');
const tiempoReal = require('./utils/tiempoReal');

const server = app.listen(env.port, () => {
  console.log(`DOVA backend escuchando en http://localhost:${env.port} (${env.nodeEnv})`);
  tiempoReal.conectar();
  // Credenciales de WhatsApp y Pagopar de cada clínica (cargadas desde el panel).
  require('./utils/integraciones').cargar();
  // Precios programados, SIFEN, recordatorios, avisos de cobro, mensajes y resumen del día.
  require('./utils/tareas').iniciar();
});

// Errores que se escaparon de un pedido: quedan en el registro y en el monitoreo
// (Plataforma → Sistema) en vez de pasar inadvertidos.
process.on('unhandledRejection', (e) => {
  console.error('[error sin capturar] promesa rechazada', e);
  require('./utils/monitoreo').registrarError({ ref: 'proceso', metodo: '-', ruta: 'promesa sin capturar', error: e instanceof Error ? e : new Error(String(e)) });
});
// Las conexiones de tiempo real quedan abiertas: que el servidor no las corte.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

/* Apagado ordenado (cada actualización de Render manda SIGTERM): no entran pedidos nuevos, terminan los que
   están guardando, terminan los envíos en curso y recién ahí se cierran las conexiones con la base. */
let apagando = false;
async function apagar(motivo, codigo = 0) {
  if (apagando) return; apagando = true;
  console.log(`[servidor] apagado ordenado (${motivo})`);
  setTimeout(() => { console.error('[servidor] el apagado tardó demasiado: se cierra igual'); process.exit(codigo || 1); }, 25000).unref();
  const cerrado = new Promise((ok) => { server.close(ok); });
  tiempoReal.apagar();
  server.closeIdleConnections();
  const libres = setInterval(() => server.closeIdleConnections(), 500);
  await Promise.all([cerrado, require('./utils/tareas').detener()]);
  clearInterval(libres);
  await require('./config/db').pool.end().catch(() => {});
  console.log('[servidor] apagado');
  process.exit(codigo);
}
process.on('SIGTERM', () => apagar('SIGTERM'));
process.on('SIGINT', () => apagar('SIGINT'));
// Una excepción que nadie atajó puede dejar el proceso en mal estado: se anota y se reinicia ordenadamente.
process.on('uncaughtException', (e) => {
  console.error('[error sin capturar] excepción', e);
  require('./utils/monitoreo').registrarError({ ref: 'proceso', metodo: '-', ruta: 'excepción sin capturar', error: e });
  apagar('excepción sin capturar', 1);
});
server.on('error', (e) => { console.error('[servidor]', e.message); process.exit(1); });
