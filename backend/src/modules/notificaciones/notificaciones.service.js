const repo = require('./notificaciones.repository');
const push = require('../push/push.service');
const { alConfirmar } = require('../../config/db');

async function notificar(clinicaId, usuarioId, datos) {
  // La notificación nunca debe tumbar el flujo principal que la dispara.
  // El aviso al celular sale recién cuando lo que avisa quedó guardado (si la operación se deshace, no sale).
  try { await repo.crear(clinicaId, usuarioId, datos); alConfirmar(() => { push.enviar(clinicaId, usuarioId, datos).catch(() => {}); }); }
  catch (err) { console.error('[notificaciones] error al crear', err.message); }
}

async function listar(clinicaId, usuarioId, opciones) { return repo.listarPorUsuario(clinicaId, usuarioId, opciones); }
async function contarNoLeidas(clinicaId, usuarioId) { return repo.contarNoLeidas(clinicaId, usuarioId); }
async function marcarLeida(clinicaId, usuarioId, id) { return repo.marcarLeida(clinicaId, usuarioId, id); }
async function marcarTodasLeidas(clinicaId, usuarioId) { return repo.marcarTodasLeidas(clinicaId, usuarioId); }

module.exports = { notificar, listar, contarNoLeidas, marcarLeida, marcarTodasLeidas };
