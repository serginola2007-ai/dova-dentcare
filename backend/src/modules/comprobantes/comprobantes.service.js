/* Reúne los datos de cada documento y lo manda a dibujar (comprobantes.pdf.js). Lo usan las pantallas y el portal del paciente. */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const formas = require('../../utils/metodos');
const pacientesRepo = require('../pacientes/pacientes.repository');
const presupuestosRepo = require('../presupuestos/presupuestos.repository');
const planesRepo = require('../planes-tratamiento/planes.repository');
const extrasRepo = require('../clinico-extras/extras.repository');
const pdf = require('./comprobantes.pdf');

const odontologoDe = async (clinicaId, id) => (id ? ((await query('SELECT nombre FROM odontologos WHERE clinica_id=$1 AND id=$2', [clinicaId, id])).rows[0] || {}).nombre || null : null);

async function pago(clinicaId, id, res) {
  const p = (await query(`SELECT p.*, u.nombre AS cobro, c.numero AS cuota_numero, pp.cantidad_cuotas FROM pagos p LEFT JOIN usuarios u ON u.id=p.usuario_id LEFT JOIN cuotas c ON c.id=p.cuota_id LEFT JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE p.clinica_id=$1 AND p.id=$2`, [clinicaId, id])).rows[0];
  if (!p) throw new ApiError(404, 'Pago no encontrado');
  const [paciente, nombres, cuenta] = await Promise.all([pacientesRepo.obtenerPorId(clinicaId, p.paciente_id), formas.nombres(clinicaId), require('../pagos/pagos.repository').resumenPaciente(clinicaId, p.paciente_id)]);
  await pdf.comprobantePago(res, { clinicaId, pago: p, paciente, metodo: formas.nombre(nombres, p.metodo), cobro: p.cobro, cuota: p.cuota_numero ? { numero: p.cuota_numero, de: p.cantidad_cuotas } : null, saldo: cuenta.saldoPendiente });
}

async function presupuesto(clinicaId, id, res) {
  const p = await presupuestosRepo.obtenerPorId(clinicaId, id);
  if (!p) throw new ApiError(404, 'Presupuesto no encontrado');
  const [paciente, odontologo] = await Promise.all([pacientesRepo.obtenerPorId(clinicaId, p.paciente_id), odontologoDe(clinicaId, p.odontologo_id)]);
  await pdf.comprobantePresupuesto(res, { clinicaId, presupuesto: p, items: p.items, paciente, odontologo });
}

async function consentimiento(clinicaId, id, res) {
  const k = await extrasRepo.obtenerConsentimiento(clinicaId, id);
  if (!k) throw new ApiError(404, 'Consentimiento no encontrado');
  const [paciente, odontologo, testigo] = await Promise.all([pacientesRepo.obtenerPorId(clinicaId, k.paciente_id), odontologoDe(clinicaId, k.odontologo_id),
    k.testigo_usuario_id ? query('SELECT nombre FROM usuarios WHERE id=$1', [k.testigo_usuario_id]).then((r) => (r.rows[0] || {}).nombre) : null]);
  await pdf.comprobanteConsentimiento(res, { clinicaId, consentimiento: k, paciente, odontologo, testigo, verificado: require('../clinico-extras/extras.service').verificarConsentimiento(k) });
}

async function planTratamiento(clinicaId, id, res) {
  const plan = await planesRepo.obtenerPorId(clinicaId, id);
  if (!plan) throw new ApiError(404, 'Plan de tratamiento no encontrado');
  const [paciente, sesiones, etapas] = await Promise.all([pacientesRepo.obtenerPorId(clinicaId, plan.paciente_id), planesRepo.listarSesiones(id), query('SELECT nombre, estado, fecha FROM etapas_tratamiento WHERE plan_id=$1 ORDER BY orden, id', [plan.id]).then((r) => r.rows)]);
  await pdf.comprobantePlanTratamiento(res, { clinicaId, plan, sesiones, etapas, paciente });
}

async function receta(clinicaId, id, res) {
  const r = await extrasRepo.obtenerReceta(clinicaId, id);
  if (!r) throw new ApiError(404, 'Receta no encontrada');
  await pdf.comprobanteReceta(res, { clinicaId, receta: r, paciente: await pacientesRepo.obtenerPorId(clinicaId, r.paciente_id) });
}

module.exports = { pago, presupuesto, consentimiento, planTratamiento, receta };
