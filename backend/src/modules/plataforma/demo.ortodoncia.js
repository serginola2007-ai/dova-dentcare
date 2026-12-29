/* Casos de ortodoncia de ejemplo: el tablero, las cuotas mensuales y los controles «vivos».
   Solo lo usa demo.js, en clínicas vacías cuyo plan incluye ortodoncia y que tienen ortodoncista.
   Todo pasa por los servicios de siempre: el plan de cuotas, los pagos y los controles cierran igual que en una clínica real. */
const { query } = require('../../config/db');
const { modulosHabilitados } = require('../../config/planes');

// meses desde la instalación, cuotas sin pagar de las ya vencidas, días desde el último control
const CASOS = [
  { aparato: 'brackets_metalicos', marca: 'Morelli', total: 4800000, entrega: 800000, cuotas: 20, meses: 14, debe: 0, control: 12, clase: ['II', 'I'], apinamiento: 'Moderado', diagnostico: 'Clase II con apiñamiento anteroinferior.' },
  { aparato: 'autoligado', marca: 'Damon', total: 7200000, entrega: 1200000, cuotas: 24, meses: 9, debe: 0, control: 20, clase: ['I', 'I'], apinamiento: 'Leve', diagnostico: 'Clase I con diastemas superiores.' },
  { aparato: 'brackets_metalicos', marca: 'Morelli', total: 4500000, entrega: 500000, cuotas: 20, meses: 7, debe: 2, control: 47, clase: ['II', 'II'], apinamiento: 'Severo', diagnostico: 'Clase II con mordida profunda.' },
  { aparato: 'brackets_esteticos', marca: 'Cerámicos', total: 6000000, entrega: 1000000, cuotas: 20, meses: 5, debe: 1, control: 25, clase: ['I', 'II'], apinamiento: 'Moderado', diagnostico: 'Línea media desviada 2 mm a la izquierda.' },
  { aparato: 'alineadores', marca: 'Alineadores', total: 9600000, entrega: 2400000, cuotas: 12, meses: 4, debe: 0, control: 9, alineadores: 22, clase: ['I', 'I'], apinamiento: 'Leve', diagnostico: 'Recidiva de tratamiento anterior.' },
  { aparato: 'brackets_metalicos', marca: 'Morelli', total: 4800000, entrega: 800000, cuotas: 20, meses: 2, debe: 0, control: 38, clase: ['III', 'III'], apinamiento: 'Leve', diagnostico: 'Clase III leve, mordida borde a borde.' },
  { aparato: 'brackets_metalicos', marca: 'Morelli', total: 4200000, entrega: 600000, cuotas: 18, meses: 22, debe: 0, control: 60, fin: 4, clase: ['I', 'I'], apinamiento: 'Leve', diagnostico: 'Alineación terminada, en contención.' },
];
const ARCOS = ['NiTi 0.014', 'NiTi 0.016', 'NiTi 0.016x0.022', 'NiTi 0.018x0.025', 'Acero 0.017x0.025', 'Acero 0.019x0.025'];

async function cargarOrtodoncia(cid, { pacientes, odontologoId, hoy, sumarDias, usuario, resumen }) {
  const c = (await query('SELECT plan, modulos_extra, modulos_quitar FROM clinicas WHERE id=$1', [cid])).rows[0];
  if (!modulosHabilitados(c).has('ortodoncia')) return 0;
  const orto = require('../ortodoncia/ortodoncia.service'); const pagos = require('../pagos/pagos.service'); const recalls = require('../recalls/recalls.service');
  const tz = process.env.DOVA_TZ || 'America/Asuncion'; let n = 0;
  const cobrar = async (pacienteId, monto, fecha, concepto, cuotaId) => {
    const p = await pagos.crear(cid, { pacienteId, monto, metodo: 'transferencia', concepto, ...(cuotaId ? { cuotaId } : {}) }, usuario);
    await query("UPDATE pagos SET fecha = ($3::date + time '16:20') AT TIME ZONE $4 WHERE clinica_id=$1 AND id=$2", [cid, p.id, fecha, tz]); resumen.pagos += 1;
  };
  for (const [i, x] of CASOS.entries()) {
    const paciente = pacientes[i]; if (!paciente) break;
    const inicio = sumarDias(hoy, -Math.round(30.4 * x.meses) - 3); const ultimo = sumarDias(hoy, -x.control); const retiro = x.fin ? sumarDias(hoy, -30 * x.fin) : null;
    const caso = (await query(`INSERT INTO orto_casos (clinica_id, paciente_id, odontologo_id, clase_molar_derecha, clase_molar_izquierda, apinamiento, diagnostico, objetivos, tipo_aparatologia, marca,
        total_alineadores, dias_por_alineador, fecha_instalacion, fecha_retiro_estimada, fecha_retiro_real, honorario_total, entrega_inicial, cuota_mensual, fase, contencion_superior, contencion_inferior)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'Alinear, nivelar y lograr clase I canina.',$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
    [cid, paciente.id, odontologoId, x.clase[0], x.clase[1], x.apinamiento, x.diagnostico, x.aparato, x.marca, x.alineadores || null, x.alineadores ? 14 : null, inicio,
      sumarDias(inicio, 30 * (x.cuotas + 1)), retiro, x.total, x.entrega, (x.total - x.entrega) / x.cuotas, x.fin ? 'contencion' : 'activa', x.fin ? 'Hawley' : null, x.fin ? 'Fija 3-3' : null])).rows[0].id;
    const plan = await orto.generarCuotas(cid, caso, { cantidad: x.cuotas, primerVencimiento: inicio }, usuario);
    await cobrar(paciente.id, x.entrega, inicio, 'Entrega de la ortodoncia');
    const vencidas = plan.cuotas.filter((q) => q.vencimiento <= hoy); // las que ya vencieron, menos las que debe
    for (const q of vencidas.slice(0, vencidas.length - x.debe)) await cobrar(paciente.id, q.monto, q.vencimiento, `Cuota ${q.numero} de ortodoncia`, q.id);
    // Controles cada 30 días hasta el último
    const fechas = []; for (let f = ultimo; f > inicio && fechas.length < 14; f = sumarDias(f, -30)) { if (!retiro || f <= retiro) fechas.unshift(f); }
    for (const [k, fecha] of fechas.entries()) {
      const arco = ARCOS[Math.min(ARCOS.length - 1, Math.floor(k / 2))]; const al = x.alineadores ? Math.min(x.alineadores, (k + 1) * 2) : null;
      await query(`INSERT INTO orto_visitas (clinica_id, caso_id, fecha, odontologo_id, arco_superior, arco_inferior, alineador_actual, brackets_despegados, higiene, colaboracion, procedimiento, proximo_paso)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [cid, caso, fecha, odontologoId, al ? null : arco, al ? null : arco, al, !al && k % 5 === 3 ? 1 : 0, 3 + (k % 3), 4 + (k % 2), al ? `Entrega de alineadores ${al - 1} y ${al}` : 'Cambio de arco y ligaduras', 'Control en un mes']);
    }
    if (!x.fin) await recalls.asignarPorCodigo(cid, paciente.id, 'control_ortodoncia', { ultimaFecha: ultimo, odontologoId }, usuario);
    n += 1;
  }
  return n;
}

module.exports = { cargarOrtodoncia };
