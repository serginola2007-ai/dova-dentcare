const { query } = require('../../config/db');

const COLUMNAS = `
  id, clinica_id, nombre, apellido, ci, fecha_nacimiento, sexo, telefono, whatsapp,
  email, direccion, ciudad, ocupacion, contacto_emergencia, alergias, medicamentos,
  antecedentes_medicos, antecedentes_odontologicos, observaciones,
  odontologo_principal_id, activo, creado_en, actualizado_en,
  fuente_referencia, referido_por_paciente_id, responsable_paciente_id, responsable_nombre,
  responsable_parentesco, responsable_telefono, responsable_ci, grupo_familiar,
  acepta_whatsapp, acepta_recordatorios, grupo_sanguineo, lista_precio_id, unida_a
`;

async function listar(clinicaId, { q, page = 1, pageSize = 20, incluirInactivos = false, soloEliminados = false }) {
  const condiciones = ['clinica_id = $1'];
  const params = [clinicaId];

  if (soloEliminados) condiciones.push('activo = false AND unida_a IS NULL');
  else if (!incluirInactivos) condiciones.push('activo = true');
  if (q) {
    // Sin acentos y sin mayúsculas, nombre y apellido juntos ("juan perez" encuentra "Juan Pérez"),
    // C.I. sin puntos y teléfono sin espacios ni prefijo. Los comodines que escribe el usuario no cuentan.
    const ACENTOS = "'áéíóúàèìòùäëïöüâêîôûñ', 'aeiouaeiouaeiouaeioun'";
    const norm = (col) => `translate(LOWER(${col}), ${ACENTOS})`;
    const limpio = String(q).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[%_\\]/g, ' ').replace(/\s+/g, ' ').trim();
    params.push(`%${limpio}%`);
    const pq = params.length;
    const ors = [`${norm("nombre || ' ' || COALESCE(apellido,'')")} LIKE $${pq}`, `${norm("COALESCE(apellido,'') || ' ' || nombre")} LIKE $${pq}`];
    const digitos = /[a-zñ]/.test(limpio) ? '' : limpio.replace(/\D/g, ''); // con letras se busca por nombre, no por números
    if (digitos.length >= 3) {
      params.push(`%${digitos}%`);
      const pd = params.length;
      ors.push(`regexp_replace(COALESCE(ci,''), '\\D', '', 'g') LIKE $${pd}`);
      if (digitos.length >= 6) {
        params.push(`%${digitos.replace(/^(595|0)/, '')}%`);
        ors.push(`regexp_replace(COALESCE(telefono,'') || ' ' || COALESCE(whatsapp,''), '\\D', '', 'g') LIKE $${params.length}`);
      }
    } else {
      ors.push(`LOWER(COALESCE(ci,'')) LIKE $${pq}`);
    }
    condiciones.push(`(${ors.join(' OR ')})`);
  }

  const where = condiciones.join(' AND ');
  const offset = (page - 1) * pageSize;

  const totalRes = await query(`SELECT COUNT(*) FROM pacientes WHERE ${where}`, params);
  const total = parseInt(totalRes.rows[0].count, 10);

  params.push(pageSize, offset);
  const dataRes = await query(
    `SELECT ${COLUMNAS} FROM pacientes WHERE ${where}
     ORDER BY apellido, nombre
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return { data: dataRes.rows, total, page, pageSize };
}

async function obtenerPorId(clinicaId, id) {
  const res = await query(
    `SELECT ${COLUMNAS} FROM pacientes WHERE clinica_id = $1 AND id = $2`,
    [clinicaId, id]
  );
  return res.rows[0] || null;
}

async function obtenerPorCi(clinicaId, ci) {
  if (!ci) return null;
  const res = await query(
    `SELECT id, activo FROM pacientes WHERE clinica_id = $1 AND ci = $2 ORDER BY activo DESC LIMIT 1`,
    [clinicaId, require('../../utils/cedula').limpiarCi(ci)]
  );
  return res.rows[0] || null;
}

async function crear(clinicaId, datos) {
  const res = await query(
    `INSERT INTO pacientes (
       clinica_id, nombre, apellido, ci, fecha_nacimiento, sexo, telefono, whatsapp,
       email, direccion, ciudad, ocupacion, contacto_emergencia, alergias, medicamentos,
       antecedentes_medicos, antecedentes_odontologicos, observaciones, odontologo_principal_id
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
     RETURNING ${COLUMNAS}`,
    [
      clinicaId, datos.nombre, datos.apellido, datos.ci || null, datos.fechaNacimiento || null,
      datos.sexo || null, datos.telefono || null, datos.whatsapp || null, datos.email || null,
      datos.direccion || null, datos.ciudad || null, datos.ocupacion || null,
      datos.contactoEmergencia || null, datos.alergias || null, datos.medicamentos || null,
      datos.antecedentesMedicos || null, datos.antecedentesOdontologicos || null,
      datos.observaciones || null, datos.odontologoPrincipalId || null,
    ]
  );
  return res.rows[0];
}

async function actualizar(clinicaId, id, datos) {
  const mapaColumnas = {
    nombre: 'nombre', apellido: 'apellido', ci: 'ci', fechaNacimiento: 'fecha_nacimiento',
    sexo: 'sexo', telefono: 'telefono', whatsapp: 'whatsapp', email: 'email',
    direccion: 'direccion', ciudad: 'ciudad', ocupacion: 'ocupacion',
    contactoEmergencia: 'contacto_emergencia', alergias: 'alergias', medicamentos: 'medicamentos',
    antecedentesMedicos: 'antecedentes_medicos', antecedentesOdontologicos: 'antecedentes_odontologicos',
    observaciones: 'observaciones', odontologoPrincipalId: 'odontologo_principal_id',
    fuenteReferencia: 'fuente_referencia', referidoPorPacienteId: 'referido_por_paciente_id',
    responsablePacienteId: 'responsable_paciente_id', responsableNombre: 'responsable_nombre',
    responsableParentesco: 'responsable_parentesco', responsableTelefono: 'responsable_telefono',
    responsableCi: 'responsable_ci', grupoFamiliar: 'grupo_familiar', aceptaWhatsapp: 'acepta_whatsapp',
    aceptaRecordatorios: 'acepta_recordatorios', grupoSanguineo: 'grupo_sanguineo', listaPrecioId: 'lista_precio_id',
  };
  const sets = [];
  const params = [clinicaId, id];
  for (const [key, columna] of Object.entries(mapaColumnas)) {
    if (datos[key] !== undefined) {
      params.push(datos[key]);
      sets.push(`${columna} = $${params.length}`);
    }
  }
  if (sets.length === 0) return obtenerPorId(clinicaId, id);

  const res = await query(
    `UPDATE pacientes SET ${sets.join(', ')}, actualizado_en = now()
     WHERE clinica_id = $1 AND id = $2 RETURNING ${COLUMNAS}`,
    params
  );
  return res.rows[0] || null;
}

async function eliminarLogico(clinicaId, id) {
  const res = await query(
    `UPDATE pacientes SET activo = false, actualizado_en = now()
     WHERE clinica_id = $1 AND id = $2 RETURNING id`,
    [clinicaId, id]
  );
  return res.rows[0] || null;
}

module.exports = { listar, obtenerPorId, obtenerPorCi, crear, actualizar, eliminarLogico };
