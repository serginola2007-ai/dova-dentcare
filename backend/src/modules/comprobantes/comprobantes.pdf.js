/* Recibo, presupuesto, consentimiento, plan de tratamiento y receta. El diseño es el de utils/documento.js; acá solo va qué dice cada uno.
   Todo sale de la base. No son comprobantes fiscales: la factura es otro módulo. */
const documento = require('../../utils/documento');
const { enLetras } = require('../facturacion/facturacion.pdf');
const { estado, dia, momento, gs, num, C } = documento;

const mayus = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const nombre = (p) => `${p.nombre} ${p.apellido}`;
function imagenFirma(dataUrl) { const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || '')); return m ? Buffer.from(m[2], 'base64') : null; }

async function comprobantePago(res, { clinicaId, pago, paciente, metodo, cobro, cuota, saldo }) {
  const anulado = pago.estado === 'anulado';
  const d = await documento.crear(res, { clinicaId, sedeId: pago.sede_id, archivo: `recibo-${pago.id}`, tipo: 'RECIBO DE PAGO', numero: pago.id, lineas: [`Fecha: ${dia(new Date(pago.fecha))}`], corto: nombre(paciente), sello: anulado ? 'ANULADO' : null, leyenda: 'Recibo interno. No reemplaza a la factura.' });
  d.paciente(paciente, [], 'RECIBIMOS DE');
  d.recuadro([['Monto recibido', gs(pago.monto), anulado ? C.gris : C.tinta, true], ['Forma de pago', metodo]]);
  d.campo('Son guaraníes', `${mayus(enLetras(pago.monto))}.`);
  d.campo('En concepto de', `${pago.concepto || 'Servicios odontológicos'}${cuota ? ` (cuota ${cuota.numero} de ${cuota.de})` : ''}`);
  if (pago.presupuesto_id) d.campo('Presupuesto', `N.º ${pago.presupuesto_id}`);
  if (!anulado && saldo !== null && saldo !== undefined) d.campo('Saldo del paciente a hoy', saldo > 0 ? gs(saldo) : 'Sin saldo pendiente');
  if (anulado) { d.doc.moveDown(0.5); d.texto(`Anulado${pago.anulado_en ? ` el ${momento(pago.anulado_en)}` : ''}. Motivo: ${pago.anulado_motivo || 'sin indicar'}.`, { color: C.alerta, fuerte: true }); }
  d.firmas([{ nombre: cobro || 'Recepción', sub: ['Recibió el pago'] }]); d.fin();
}

async function comprobantePresupuesto(res, { clinicaId, presupuesto: p, items, paciente, odontologo }) {
  const abierto = ['borrador', 'enviado'].includes(p.estado);
  const d = await documento.crear(res, { clinicaId, archivo: `presupuesto-${p.id}`, tipo: 'PRESUPUESTO', numero: p.id, corto: nombre(paciente), lineas: [`Fecha: ${dia(p.fecha || p.creado_en)}`, p.vencimiento && abierto ? `Válido hasta el ${dia(p.vencimiento)}` : null, abierto ? null : `Estado: ${estado(p.estado)}`].filter(Boolean), sello: ['cancelado', 'rechazado', 'vencido'].includes(p.estado) ? p.estado.toUpperCase() : null });
  d.paciente(paciente, [odontologo && `Profesional: ${odontologo}`]);
  // Opciones alternativas: suma la primera de cada grupo; las demás se muestran como opción.
  let total = 0; const grupos = new Set();
  const filas = items.map((it) => { const sub = Number(it.cantidad) * Number(it.precio_unitario); const opcion = it.alternativa && grupos.has(it.alternativa); if (it.alternativa) grupos.add(it.alternativa); if (!opcion) total += sub; return { v: [it.descripcion, it.pieza || '-', num(it.cantidad), num(it.precio_unitario), num(sub)], apagada: opcion, nota: opcion ? 'Opción en lugar de la anterior: no está sumada en el total.' : null }; });
  d.tabla([{ t: 'Tratamiento', w: 46 }, { t: 'Pieza', w: 13 }, { t: 'Cant.', w: 9, a: 'right' }, { t: 'Precio (Gs.)', w: 16, a: 'right' }, { t: 'Subtotal (Gs.)', w: 17, a: 'right' }], filas, { vacio: 'Sin tratamientos cargados.' });
  const desc = Number(p.descuento); d.totales([...(desc > 0 ? [['Subtotal', gs(total)], [`Descuento (${num(desc)}%)`, `- ${gs(total * (desc / 100))}`]] : []), ['Total', gs(p.total), true]]);
  d.campo('Son guaraníes', `${mayus(enLetras(p.total))}.`);
  if (p.observaciones) { d.seccion('Observaciones'); d.texto(p.observaciones); }
  if (abierto) d.firmas([{ nombre: nombre(paciente), sub: ['Acepto el presupuesto', 'Firma y fecha'] }, { nombre: odontologo || 'Por la clínica' }]);
  d.fin();
}

async function comprobanteConsentimiento(res, { clinicaId, consentimiento: k, paciente, testigo, verificado, odontologo }) {
  const d = await documento.crear(res, { clinicaId, archivo: `consentimiento-${k.id}`, tipo: 'CONSENTIMIENTO INFORMADO', numero: k.id, corto: nombre(paciente), lineas: [`Fecha: ${dia(k.fecha)}`], sello: k.estado === 'anulado' ? 'ANULADO' : null });
  d.paciente(paciente, [odontologo && `Profesional: ${odontologo}`]); d.campo('Procedimiento', k.procedimiento); d.doc.moveDown(0.5); d.texto(k.texto, { alinear: 'justify' });
  if (k.estado === 'firmado' || (k.estado === 'anulado' && k.firma_paciente)) {
    // Firmas dibujadas en la tablet, con quién firmó y cuándo.
    const fo = imagenFirma(k.firma_odontologo); d.firmas([{ nombre: k.firmante_nombre || nombre(paciente), imagen: imagenFirma(k.firma_paciente), sub: [`${k.firmante_relacion === 'responsable' ? 'Responsable' : 'Paciente'}${k.firmante_documento ? ` · C.I. ${k.firmante_documento}` : ''}`] }, ...(fo ? [{ nombre: odontologo || 'Profesional', imagen: fo, sub: ['Profesional'] }] : [])]);
    d.texto(`Firmado en tablet el ${momento(k.firmado_en)}${testigo ? `, en presencia de ${testigo}` : ''}.`, { chico: true, color: C.gris });
    if (k.hash_documento) { d.texto(`Huella del documento (SHA-256): ${k.hash_documento}`, { chico: true, color: C.gris }); if (verificado === true) d.texto('Verificación: el documento no fue modificado desde la firma.', { chico: true, color: C.gris }); else if (verificado === false) d.texto('ATENCIÓN: el documento NO coincide con su huella.', { color: C.alerta, fuerte: true }); }
  } else if (k.estado !== 'anulado') { d.firmas([{ nombre: nombre(paciente), sub: ['Firma del paciente o responsable'] }, { nombre: odontologo || 'Profesional' }]); d.texto('Pendiente de firma', { color: C.alerta, fuerte: true }); }
  if (k.estado === 'anulado') d.texto(`Anulado${k.anulado_en ? ` el ${momento(k.anulado_en)}` : ''}.${k.anulado_motivo ? ` Motivo: ${k.anulado_motivo}` : ''}`, { color: C.alerta, fuerte: true });
  d.fin();
}

async function comprobantePlanTratamiento(res, { clinicaId, plan, sesiones, etapas, paciente }) {
  const d = await documento.crear(res, { clinicaId, archivo: `plan-tratamiento-${plan.id}`, tipo: 'PLAN DE TRATAMIENTO', numero: plan.id, corto: nombre(paciente), lineas: [`Fecha: ${dia(plan.fecha_inicio || plan.creado_en)}`, `Estado: ${estado(plan.estado)}`] });
  d.paciente(paciente, [plan.odontologo_nombre && `Profesional: ${plan.odontologo_nombre}`]); d.campo('Tratamiento', plan.nombre); d.campo('Pieza', [plan.pieza, plan.superficie && estado(plan.superficie).toLowerCase()].filter(Boolean).join(', ')); d.campo('Diagnóstico', plan.diagnostico); d.campo('Sesiones', `${plan.sesiones_realizadas} de ${plan.sesiones_totales}`); if (plan.fecha_estimada_fin) d.campo('Fin estimado', dia(plan.fecha_estimada_fin)); d.campo('Observaciones', plan.observaciones);
  if (etapas.length) { d.seccion('Etapas'); d.tabla([{ t: 'Etapa', w: 56 }, { t: 'Estado', w: 22 }, { t: 'Fecha', w: 18 }], etapas.map((e) => ({ v: [e.nombre, estado(e.estado), e.fecha ? dia(e.fecha) : '-'], apagada: e.estado === 'cancelado' }))); }
  d.seccion('Sesiones realizadas'); d.tabla([{ t: 'N.º', w: 7 }, { t: 'Fecha', w: 14 }, { t: 'Qué se hizo', w: 50 }, { t: 'Profesional', w: 27 }], sesiones.map((s) => ({ v: [s.numero, dia(s.fecha), s.procedimiento || 'Sesión registrada', s.odontologo_nombre || '-'] })), { vacio: 'Todavía no hay sesiones registradas.' }); d.fin();
}

async function comprobanteReceta(res, { clinicaId, receta: r, paciente }) {
  const d = await documento.crear(res, { clinicaId, archivo: `receta-${r.id}`, tipo: 'RECETA', numero: r.id, corto: nombre(paciente), lineas: [`Fecha: ${dia(r.fecha)}`], sello: r.estado === 'anulada' ? 'ANULADA' : null });
  d.paciente(paciente); d.seccion('Rp/');
  (r.items || []).forEach((it, i) => { d.cabe(46); d.doc.font('Helvetica-Bold').fontSize(11).fillColor(C.tinta).text(`${i + 1}. ${[it.medicamento, it.concentracion, it.presentacion].filter(Boolean).join(' ')}`, { width: d.ancho }); const uso = [it.dosis, it.frecuencia, it.duracion ? `durante ${it.duracion}` : null, it.via ? `vía ${it.via}` : null].filter(Boolean).join(' · '); if (uso) d.texto(uso); if (it.indicaciones) d.texto(it.indicaciones, { color: C.gris }); d.doc.moveDown(0.5); });
  if (r.indicaciones) { d.seccion('Indicaciones'); d.texto(r.indicaciones); }
  if (r.estado === 'anulada') d.texto(`Receta anulada.${r.anulada_motivo ? ` Motivo: ${r.anulada_motivo}` : ''}`, { color: C.alerta, fuerte: true });
  d.firmas([{ nombre: r.odontologo_nombre || 'Profesional', sub: [r.odontologo_matricula && `Matrícula ${r.odontologo_matricula}`, r.odontologo_especialidad] }], { abajo: true }); d.fin();
}

module.exports = { comprobantePago, comprobantePresupuesto, comprobanteConsentimiento, comprobantePlanTratamiento, comprobanteReceta };
