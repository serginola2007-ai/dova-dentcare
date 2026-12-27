/* API v1: cada fila es una operación. De acá salen las rutas, la validación, los permisos y la documentación (openapi.json),
   así lo que se documenta es siempre lo que existe. Reglas de la v1:
     - se pueden SUMAR operaciones o campos; quitar o cambiar uno es una v2;
     - nunca salen datos clínicos (historia, odontograma, antecedentes, recetas, estudios) ni datos del personal más allá del nombre;
     - lo que escribe pasa por los mismos servicios que las pantallas (mismas reglas, auditoría y avisos). */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');

const PERMISOS = {
  'catalogo.leer': 'Ver tratamientos con su precio, y profesionales', 'pacientes.leer': 'Ver datos de contacto de los pacientes', 'pacientes.escribir': 'Cargar pacientes nuevos',
  'turnos.leer': 'Ver turnos y horarios libres', 'turnos.escribir': 'Reservar, confirmar y cancelar turnos', 'pagos.leer': 'Ver los cobros registrados', 'interesados.escribir': 'Cargar interesados',
};
const T = {
  id: { type: 'integer', minimum: 1 }, fecha: { type: 'string', format: 'date', example: '2027-03-15' }, hora: { type: 'string', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$', example: '09:30' },
  texto: (max, extra) => ({ type: 'string', maxLength: max, ...extra }), entero: (min, max) => ({ type: 'integer', minimum: min, maximum: max }), lista: (...v) => ({ type: 'string', enum: v }), momento: { type: 'string', format: 'date-time' },
};
const PAG = { limite: { ...T.entero(1, 100), default: 50, description: 'Cuántos traer' }, despues_de: { ...T.id, description: 'El valor «siguiente» de la página anterior' } };
const PACIENTE = { id: T.id, nombre: T.texto(100), apellido: T.texto(100), cedula: T.texto(20), telefono: T.texto(40), correo: T.texto(150), fecha_nacimiento: T.fecha, activo: { type: 'boolean' }, creado_en: T.momento, actualizado_en: T.momento };
const TURNO = { id: T.id, paciente_id: T.id, profesional_id: T.id, tratamiento_id: T.id, fecha: T.fecha, hora: T.hora, duracion_minutos: T.entero(5, 480), estado: T.lista('reservado', 'confirmado', 'atendido', 'cancelado', 'reprogramado', 'no_asistio'), actualizado_en: T.momento };
const COL_PAC = 'id, nombre, apellido, ci AS cedula, telefono, email AS correo, fecha_nacimiento::text, activo, creado_en, actualizado_en';
const COL_TUR = "id, paciente_id, odontologo_id AS profesional_id, tratamiento_id, fecha::text, to_char(hora_inicio,'HH24:MI') AS hora, duracion_minutos, estado, actualizado_en";

// Lista paginada por id: no se saltea ni repite filas aunque se agreguen nuevas mientras se recorre.
async function pagina(cols, tabla, cid, filtros, q) {
  const p = [cid]; const w = ['clinica_id=$1']; for (const [sql, v] of filtros) if (v !== undefined) { p.push(v); w.push(sql.replace('?', `$${p.length}`)); } if (q.despues_de) { p.push(q.despues_de); w.push(`id > $${p.length}`); }
  p.push(q.limite + 1); const r = (await query(`SELECT ${cols} FROM ${tabla} WHERE ${w.join(' AND ')} ORDER BY id LIMIT $${p.length}`, p)).rows; const mas = r.length > q.limite; const datos = mas ? r.slice(0, q.limite) : r;
  return { datos, siguiente: mas ? datos[datos.length - 1].id : null };
}
const uno = async (cols, tabla, cid, id, que) => { const r = (await query(`SELECT ${cols} FROM ${tabla} WHERE clinica_id=$1 AND id=$2`, [cid, id])).rows[0]; if (!r) throw new ApiError(404, `${que} no encontrado`); return r; };
const rango = (q, max) => { if (q.desde && q.hasta && q.desde > q.hasta) throw new ApiError(400, '«desde» tiene que ser anterior a «hasta»'); if (max && (Date.parse(q.hasta) - Date.parse(q.desde)) / 86400000 >= max) throw new ApiError(400, `El período puede ser de hasta ${max} días`); };
// El turno lo mueve otro sistema: solo desde reservado/confirmado. Lo atendido se corrige en DOVA, donde se ve qué más cambia.
async function moverTurno(c, estado) {
  const t = await uno(COL_TUR, 'turnos', c.clinicaId, c.ruta.id, 'Turno'); if (t.estado === estado) return t; if (!['reservado', 'confirmado'].includes(t.estado)) throw new ApiError(409, `El turno está «${t.estado}»: eso se cambia desde DOVA`);
  await require('../agenda/agenda.service').cambiarEstado(c.clinicaId, t.id, estado, c.usuario); return uno(COL_TUR, 'turnos', c.clinicaId, t.id, 'Turno');
}

const OPERACIONES = [
  { metodo: 'get', ruta: '/clinica', resumen: 'La clínica de esta clave', detalle: 'Sirve para comprobar que la clave funciona.', respuesta: { nombre: T.texto(200), zona_horaria: T.texto(60), hoy: T.fecha, permisos: { type: 'array', items: { type: 'string' } } },
    hacer: async (c) => ({ nombre: (await query('SELECT nombre FROM clinicas WHERE id=$1', [c.clinicaId])).rows[0].nombre, zona_horaria: process.env.DOVA_TZ || 'America/Asuncion', hoy: hoyIso(), permisos: c.permisos }) },
  { metodo: 'get', ruta: '/tratamientos', permiso: 'catalogo.leer', resumen: 'Tratamientos activos', query: PAG, lista: { id: T.id, nombre: T.texto(200), categoria: T.texto(100), precio: { type: 'number', description: 'Guaraníes' }, duracion_minutos: T.entero(5, 480) },
    hacer: (c) => pagina('id, nombre, categoria, precio::float8, duracion_minutos', 'tratamientos', c.clinicaId, [['activo=?', true]], c.query) },
  { metodo: 'get', ruta: '/profesionales', permiso: 'catalogo.leer', resumen: 'Profesionales activos', query: PAG, lista: { id: T.id, nombre: T.texto(200), especialidad: T.texto(100) },
    hacer: (c) => pagina('id, nombre, especialidad', 'odontologos', c.clinicaId, [['activo=?', true]], c.query) },
  { metodo: 'get', ruta: '/pacientes', permiso: 'pacientes.leer', resumen: 'Pacientes', detalle: 'Solo datos de contacto; nunca datos clínicos. Con «cambiados_desde» se traen los nuevos y los modificados.', query: { ...PAG, cedula: T.texto(20), telefono: T.texto(40), cambiados_desde: T.momento }, lista: PACIENTE,
    hacer: (c) => pagina(COL_PAC, 'pacientes', c.clinicaId, [['ci=dova_ci(?)', c.query.cedula], ["right(regexp_replace(coalesce(telefono,''),'\\D','','g'),9) = right(regexp_replace(?,'\\D','','g'),9)", c.query.telefono], ['actualizado_en >= ?', c.query.cambiados_desde]], c.query) },
  { metodo: 'get', ruta: '/pacientes/:id', permiso: 'pacientes.leer', resumen: 'Un paciente', respuesta: PACIENTE, hacer: (c) => uno(COL_PAC, 'pacientes', c.clinicaId, c.ruta.id, 'Paciente') },
  { metodo: 'post', ruta: '/pacientes', permiso: 'pacientes.escribir', resumen: 'Cargar un paciente', detalle: 'Si ya hay un paciente con esa cédula responde 409.', requeridos: ['nombre', 'apellido'], cuerpo: { nombre: T.texto(100), apellido: T.texto(100), cedula: T.texto(20), telefono: T.texto(40), correo: T.texto(150, { format: 'email' }), fecha_nacimiento: T.fecha }, respuesta: PACIENTE, estado: 201,
    hacer: async (c) => { const b = c.cuerpo; const p = await require('../pacientes/pacientes.service').crear(c.clinicaId, { nombre: b.nombre, apellido: b.apellido, ci: b.cedula, telefono: b.telefono, whatsapp: b.telefono, email: b.correo, fechaNacimiento: b.fecha_nacimiento }, c.usuario); return uno(COL_PAC, 'pacientes', c.clinicaId, p.id, 'Paciente'); } },
  { metodo: 'get', ruta: '/disponibilidad', permiso: 'turnos.leer', resumen: 'Horarios libres', detalle: 'Los mismos que ofrece la reserva online: respeta el horario de cada profesional, los bloqueos, los turnos y los sillones. Hasta 31 días por pedido.', requeridos: ['desde', 'hasta'], query: { desde: T.fecha, hasta: T.fecha, profesional_id: T.id, duracion_minutos: { ...T.entero(5, 480), default: 30 } },
    respuesta: { datos: { type: 'array', items: { type: 'object', properties: { fecha: T.fecha, profesional_id: T.id, horas: { type: 'array', items: T.hora } } } } },
    hacer: async (c) => {
      rango(c.query, 31); const web = require('../web/web.service'); const odos = (await query('SELECT id FROM odontologos WHERE clinica_id=$1 AND activo AND ($2::int IS NULL OR id=$2)', [c.clinicaId, c.query.profesional_id || null])).rows.map((x) => x.id); if (c.query.profesional_id && !odos.length) throw new ApiError(404, 'Profesional no encontrado');
      const desde = c.query.desde < hoyIso() ? hoyIso() : c.query.desde; if (desde > c.query.hasta) return { datos: [] }; const l = await web.calcularLibres(c.clinicaId, await web.obtenerConfig(c.clinicaId), { desde, hasta: c.query.hasta, duracion: c.query.duracion_minutos, odontologoIds: odos });
      const m = new Map(); for (const [fecha, horas] of Object.entries(l)) for (const [hora, ids] of Object.entries(horas)) for (const id of ids) { const k = `${fecha}|${id}`; if (!m.has(k)) m.set(k, { fecha, profesional_id: id, horas: [] }); m.get(k).horas.push(hora); }
      return { datos: [...m.values()].map((x) => ({ ...x, horas: x.horas.sort() })).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.profesional_id - b.profesional_id) };
    } },
  { metodo: 'get', ruta: '/turnos', permiso: 'turnos.leer', resumen: 'Turnos', query: { ...PAG, desde: T.fecha, hasta: T.fecha, estado: TURNO.estado, paciente_id: T.id, profesional_id: T.id, cambiados_desde: T.momento }, lista: TURNO,
    hacer: (c) => { const q = c.query; rango(q); return pagina(COL_TUR, 'turnos', c.clinicaId, [['fecha >= ?', q.desde], ['fecha <= ?', q.hasta], ['estado=?', q.estado], ['paciente_id=?', q.paciente_id], ['odontologo_id=?', q.profesional_id], ['actualizado_en >= ?', q.cambiados_desde]], q); } },
  { metodo: 'get', ruta: '/turnos/:id', permiso: 'turnos.leer', resumen: 'Un turno', respuesta: TURNO, hacer: (c) => uno(COL_TUR, 'turnos', c.clinicaId, c.ruta.id, 'Turno') },
  { metodo: 'post', ruta: '/turnos', permiso: 'turnos.escribir', resumen: 'Reservar un turno', detalle: 'El profesional tiene que atender a esa hora y estar libre; si no, responde 409 con el motivo.', requeridos: ['paciente_id', 'profesional_id', 'fecha', 'hora'], cuerpo: { paciente_id: T.id, profesional_id: T.id, tratamiento_id: T.id, fecha: T.fecha, hora: T.hora, duracion_minutos: { ...T.entero(5, 480), default: 30 }, motivo: T.texto(300) }, respuesta: TURNO, estado: 201,
    hacer: async (c) => { const b = c.cuerpo; if (b.tratamiento_id) await uno('id', 'tratamientos', c.clinicaId, b.tratamiento_id, 'Tratamiento'); const t = await require('../agenda/agenda.service').crear(c.clinicaId, { pacienteId: b.paciente_id, odontologoId: b.profesional_id, tratamientoId: b.tratamiento_id, fecha: b.fecha, horaInicio: b.hora, duracionMinutos: b.duracion_minutos, motivo: b.motivo, soloDisponible: true }, c.usuario); return uno(COL_TUR, 'turnos', c.clinicaId, t.id, 'Turno'); } },
  { metodo: 'post', ruta: '/turnos/:id/confirmar', permiso: 'turnos.escribir', resumen: 'Confirmar un turno', respuesta: TURNO, hacer: (c) => moverTurno(c, 'confirmado') },
  { metodo: 'post', ruta: '/turnos/:id/cancelar', permiso: 'turnos.escribir', resumen: 'Cancelar un turno', detalle: 'El horario queda libre y se ofrece a la lista de espera, igual que al cancelarlo en DOVA.', respuesta: TURNO, hacer: (c) => moverTurno(c, 'cancelado') },
  { metodo: 'get', ruta: '/pagos', permiso: 'pagos.leer', resumen: 'Cobros', detalle: 'Los anulados siguen apareciendo, con estado «anulado».', query: { ...PAG, desde: T.fecha, hasta: T.fecha, paciente_id: T.id }, lista: { id: T.id, paciente_id: T.id, fecha: T.momento, monto: { type: 'number', description: 'Guaraníes' }, metodo: T.texto(20), concepto: T.texto(200), estado: T.lista('pagado', 'pendiente', 'anulado') },
    hacer: (c) => { const q = c.query; rango(q); const z = `'${(process.env.DOVA_TZ || 'America/Asuncion').replace(/[^\w/+-]/g, '')}'`; return pagina('id, paciente_id, fecha, monto::float8, metodo, concepto, estado', 'pagos', c.clinicaId, [[`(fecha AT TIME ZONE ${z})::date >= ?`, q.desde], [`(fecha AT TIME ZONE ${z})::date <= ?`, q.hasta], ['paciente_id=?', q.paciente_id]], q); } },
  { metodo: 'post', ruta: '/interesados', permiso: 'interesados.escribir', resumen: 'Cargar un interesado', detalle: 'Hace falta un teléfono o un correo. Si ya está cargado, o ya es paciente, responde 409.', requeridos: ['nombre'], cuerpo: { nombre: T.texto(200), telefono: T.texto(40), correo: T.texto(150, { format: 'email' }), origen: T.lista('pagina_web', 'whatsapp', 'instagram', 'facebook', 'tiktok', 'google', 'campana', 'otro'), interes: T.texto(200), nota: T.texto(1000) }, respuesta: { id: T.id }, estado: 201,
    // El 409 no dice de quién es el teléfono: esta clave puede no tener permiso para ver pacientes.
    hacer: async (c) => { const b = c.cuerpo; try { const x = await require('../interesados/interesados.service').crear(c.clinicaId, { nombre: b.nombre, telefono: b.telefono, email: b.correo, origen: b.origen || 'otro', interes: b.interes, nota: b.nota }, c.usuario); return { id: x.id }; } catch (e) { if (e.status === 409) throw new ApiError(409, 'Ese contacto ya está cargado en la clínica', { codigo: (e.details || {}).codigo }); throw e; } } },
];
module.exports = { PERMISOS, OPERACIONES };
