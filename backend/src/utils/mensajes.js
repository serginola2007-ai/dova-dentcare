/* Mensajes para pacientes (WhatsApp) y normalización de teléfonos de Paraguay.
   DOVA no envía mensajes solo (no hay API de WhatsApp contratada): arma el
   texto y el enlace wa.me para que la recepción lo envíe con un click, y
   deja registrado el contacto en "comunicaciones". */

// 0981 123 456 -> 595981123456 ; +595 981... -> 595981... ; 981123456 -> 595981123456
// Con dos números en el campo se usa el primer celular. Un celular con cifras de más o de menos no sirve: null.
// La misma cuenta está en el front (DovaAyudantes.telWhatsapp); la compara tests/telefonos.test.js.
function normalizarTelefonoPy(tel) {
  if (!tel) return null;
  const numeros = String(tel).replace(/\b(int|interno|ext|extensi[oó]n)\b[.:\s]*\d+/gi, ' ').split(/[/,;|\n]|\s-\s|\s(?:y|o|e)\s/i).map((x) => {
    let d = x.replace(/\D/g, '').replace(/^00/, '');
    if (!d) return null;
    // Dos celulares pegados con un espacio: "0981123456 0971222333".
    const dos = /^(09\d{8})09\d{8}$/.exec(d); if (dos) d = dos[1];
    if (d.startsWith('595')) d = d.slice(3).replace(/^0/, ''); else if (d.startsWith('0')) d = d.slice(1); else if (d.length > 10) return d; // otro país
    if (d.startsWith('9')) return d.length === 9 ? `595${d}` : null; // celular: 9 cifras justas
    return d.length >= 8 && d.length <= 10 ? `595${d}` : null; // línea fija
  }).filter(Boolean);
  return numeros.find((n) => n.startsWith('5959')) || numeros[0] || null;
}

function enlaceWhatsapp(tel, texto) {
  const n = normalizarTelefonoPy(tel);
  if (!n) return null;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

function fmtDia(f) {
  const m = String(f || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

const PLANTILLAS = {
  recall: ({ nombre, clinica, tipo, fecha }) =>
    `Hola ${nombre}, te saludamos de ${clinica}. Te recordamos que te corresponde tu ${tipo.toLowerCase()}${fecha ? ` (desde el ${fmtDia(fecha)})` : ''}. ¿Querés que te reservemos un turno? Respondé a este mensaje y coordinamos el día y horario.`,
  recordatorio_turno: ({ nombre, clinica, fecha, hora, odontologo }) =>
    `Hola ${nombre}, te recordamos tu turno en ${clinica} el ${fmtDia(fecha)} a las ${String(hora || '').slice(0, 5)}${odontologo ? ` con ${odontologo}` : ''}. Por favor confirmá respondiendo SÍ, o avisanos si necesitás reprogramar.`,
  cumpleanos: ({ nombre, clinica }) =>
    `¡Feliz cumpleaños, ${nombre}! Todo el equipo de ${clinica} te desea un excelente día.`,
  reactivacion: ({ nombre, clinica, meses }) =>
    `Hola ${nombre}, te extrañamos en ${clinica}. Hace ${meses} meses de tu última visita: un control a tiempo evita tratamientos más largos. ¿Te reservamos un turno?`,
  tratamiento_pendiente: ({ nombre, clinica, tratamiento }) =>
    `Hola ${nombre}, te escribimos de ${clinica}. Tenés pendiente ${tratamiento}. ¿Querés que coordinemos el turno para continuarlo?`,
  control: ({ nombre, clinica, titulo, fecha }) =>
    `Hola ${nombre}, te escribimos de ${clinica}. Te corresponde tu ${String(titulo).toLowerCase()} el ${fmtDia(fecha)}. ¿Coordinamos el turno?`,
  encuesta: ({ nombre, clinica }) =>
    `Hola ${nombre}, gracias por atenderte en ${clinica}. Del 0 al 10, ¿qué tan probable es que nos recomiendes a un familiar o amigo? Tu opinión nos ayuda a mejorar.`,
  cobranza: ({ nombre, clinica, monto }) =>
    `Hola ${nombre}, te escribimos de ${clinica}. Registramos un saldo pendiente de Gs. ${Number(monto || 0).toLocaleString('es-PY')}. Cualquier consulta sobre formas de pago, estamos a disposición.`,
  laboratorio_listo: ({ nombre, clinica, trabajo }) =>
    `Hola ${nombre}, te avisamos de ${clinica} que tu trabajo (${trabajo}) ya está listo. ¿Coordinamos el turno para colocarlo?`,
  postoperatorio: ({ nombre, clinica }) =>
    `Hola ${nombre}, ¿cómo te sentís después del procedimiento de hoy? Recordá seguir las indicaciones. Ante dolor intenso, sangrado que no para o fiebre, comunicate con ${clinica}.`,
};

module.exports = { normalizarTelefonoPy, enlaceWhatsapp, PLANTILLAS, fmtDia };
