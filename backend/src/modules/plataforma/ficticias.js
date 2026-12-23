/* Clínicas ficticias para mostrar DOVA con el panel y las clínicas "vivas".
   Cada una es una clínica completa (odontólogos, pacientes, agenda, cobros, presupuestos,
   cuotas, odontogramas, inventario y caja) armada con los servicios de siempre por demo.js.
   - Todo es inventado; teléfonos 0900 y correos .invalid: nunca se manda nada.
   - Figuran en el panel como clientes (cuentan en el resumen) con la etiqueta «Ficticia»
     (clinicas.config.ficticia = true).
   - El acceso de soporte queda habilitado por un año para poder mostrarlas por dentro. */
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const demo = require('./demo');
const plataforma = require('./plataforma.service');

const PRECIO = { esencial: 190000, base: 290000, completo: 450000, premium: 690000 };

/* pagos: 'al_dia' | número de meses que debe. desdeMeses: hace cuánto es cliente. */
const PERFILES = [
  {
    nombre: 'Clínica Odontológica San Roque', slug: 'san-roque', plan: 'premium', desdeMeses: 9, pagos: 'al_dia',
    contacto: ['Dra. Carolina Ruiz Díaz', '0900 410 001', 'administracion@sanroque.dova.invalid'],
    direccion: 'Avda. Santa Teresa 2450 c/ Aviadores del Chaco, Asunción', ciudades: ['Asunción', 'Asunción', 'Lambaré', 'Fernando de la Mora', 'San Lorenzo'],
    horario: 'Lunes a viernes de 07:30 a 20:00. Sábados de 08:00 a 13:00.', pacientes: 60, turnosPorDia: [3, 5], ultimoIngreso: 0,
    odontologos: [
      { nombre: 'Dra. Carolina Ruiz Díaz', especialidad: 'Ortodoncia', matricula: 'F-4581', colorAgenda: '#3E7C62' },
      { nombre: 'Dr. Raúl Espínola', especialidad: 'Implantología', matricula: 'F-3927', colorAgenda: '#2F6690' },
      { nombre: 'Dra. Leticia Gauto', especialidad: 'Periodoncia', matricula: 'F-5112', colorAgenda: '#8E5A9B' },
      { nombre: 'Dr. Federico Bogado', especialidad: 'Rehabilitación oral', matricula: 'F-4770', colorAgenda: '#9C6B30' },
    ],
  },
  {
    nombre: 'Sonrisas del Este', slug: 'sonrisas-del-este', plan: 'completo', desdeMeses: 7, pagos: 1,
    contacto: ['Lic. Andrea Maidana', '0900 420 002', 'contacto@sonrisasdeleste.dova.invalid'],
    direccion: 'Avda. San Blas km 3,5 c/ Paí Pérez, Ciudad del Este', ciudades: ['Ciudad del Este', 'Hernandarias', 'Presidente Franco', 'Minga Guazú'],
    horario: 'Lunes a viernes de 08:00 a 19:00. Sábados de 08:00 a 12:00.', pacientes: 48, turnosPorDia: [2, 4], ultimoIngreso: 1,
    odontologos: [
      { nombre: 'Dr. Hernán Maidana', especialidad: 'Cirugía bucal', matricula: 'F-3305', colorAgenda: '#2F6690' },
      { nombre: 'Dra. Romina Silvero', especialidad: 'Estética dental', matricula: 'F-5524', colorAgenda: '#3E7C62' },
      { nombre: 'Dr. Gustavo Talavera', especialidad: 'Odontología general', matricula: 'F-4908', colorAgenda: '#9C6B30' },
    ],
  },
  {
    nombre: 'Centro Dental Encarnación', slug: 'dental-encarnacion', plan: 'base', desdeMeses: 5, pagos: 'al_dia',
    contacto: ['Dr. Esteban Quiñónez', '0900 430 003', 'turnos@dentalencarnacion.dova.invalid'],
    direccion: 'Mcal. Estigarribia 1180 c/ Juan L. Mallorquín, Encarnación', ciudades: ['Encarnación', 'Cambyretá', 'Capitán Miranda', 'Hohenau'],
    horario: 'Lunes a viernes de 08:00 a 12:00 y de 15:00 a 19:00.', pacientes: 40, turnosPorDia: [2, 3], ultimoIngreso: 2,
    odontologos: [
      { nombre: 'Dr. Esteban Quiñónez', especialidad: 'Ortodoncia', matricula: 'F-4142', colorAgenda: '#3E7C62' },
      { nombre: 'Dra. Daniela Irala', especialidad: 'Endodoncia', matricula: 'F-5236', colorAgenda: '#2F6690' },
    ],
  },
  {
    nombre: 'Consultorio Dra. Mirna Cáceres', slug: 'consultorio-caceres', plan: 'esencial', desdeMeses: 6, pagos: 2,
    contacto: ['Dra. Mirna Cáceres', '0900 440 004', 'mirna.caceres@consultorio.dova.invalid'],
    direccion: 'Gral. Aquino 345 c/ Sportivo Luqueño, Luque', ciudades: ['Luque', 'Luque', 'Areguá', 'Limpio'],
    horario: 'Lunes a viernes de 14:00 a 19:00. Sábados de 08:00 a 12:00.', pacientes: 26, turnosPorDia: [2, 3], ultimoIngreso: 12,
    odontologos: [
      { nombre: 'Dra. Mirna Cáceres', especialidad: 'Odontología general', matricula: 'F-2871', colorAgenda: '#3E7C62' },
    ],
  },
  {
    nombre: 'OdontoKids Fernando de la Mora', slug: 'odontokids-fdm', plan: 'base', desdeMeses: 0, pagos: 'prueba',
    contacto: ['Dra. Paola Recalde', '0900 450 005', 'hola@odontokids.dova.invalid'],
    direccion: 'Avda. Mcal. López 4120 c/ Pitiantuta, Fernando de la Mora', ciudades: ['Fernando de la Mora', 'San Lorenzo', 'Asunción', 'Ñemby'],
    horario: 'Lunes a viernes de 13:00 a 19:00. Sábados de 08:00 a 12:00.', pacientes: 34, anios: [2012, 2022], turnosPorDia: [2, 3], ultimoIngreso: 0,
    odontologos: [
      { nombre: 'Dra. Paola Recalde', especialidad: 'Odontopediatría', matricula: 'F-5689', colorAgenda: '#8E5A9B' },
      { nombre: 'Dra. Noelia Centurión', especialidad: 'Ortodoncia', matricula: 'F-5801', colorAgenda: '#3E7C62' },
    ],
  },
  {
    nombre: 'Centro Odontológico Lambaré', slug: 'centro-lambare', plan: 'completo', desdeMeses: 2, pagos: 'al_dia',
    contacto: ['Dr. Rubén Figueredo', '0900 460 006', 'recepcion@centrolambare.dova.invalid'],
    direccion: 'Avda. Cacique Lambaré 2890 c/ Valois Rivarola, Lambaré', ciudades: ['Lambaré', 'Lambaré', 'Asunción', 'Villa Elisa', 'San Antonio'],
    horario: 'Lunes a viernes de 08:00 a 19:00. Sábados de 08:00 a 12:00.', pacientes: 44, turnosPorDia: [2, 4], ultimoIngreso: 0,
    odontologos: [
      { nombre: 'Dr. Rubén Figueredo', especialidad: 'Endodoncia', matricula: 'F-3650', colorAgenda: '#2F6690' },
      { nombre: 'Dra. Gloria Amarilla', especialidad: 'Odontología general', matricula: 'F-4415', colorAgenda: '#3E7C62' },
      { nombre: 'Dra. Celeste Mereles', especialidad: 'Prótesis', matricula: 'F-5077', colorAgenda: '#9C6B30' },
    ],
  },
];

async function estado() {
  const r = await query('SELECT slug FROM clinicas WHERE slug = ANY($1)', [PERFILES.map((p) => p.slug)]);
  const hay = new Set(r.rows.map((x) => x.slug));
  return PERFILES.map((p, i) => ({ indice: i, nombre: p.nombre, plan: p.plan, pacientes: p.pacientes, odontologos: p.odontologos.length, creada: hay.has(p.slug) }));
}

// Primer día del mes, `meses` atrás (en UTC, como guarda suscripcion_pagos).
function mesAtras(meses) {
  const h = new Date(); return new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - meses, 1)).toISOString().slice(0, 10);
}

async function crear(indice, actor) {
  const p = PERFILES[Number(indice)];
  if (!p) throw new ApiError(404, 'No existe esa clínica ficticia');
  if ((await query('SELECT 1 FROM clinicas WHERE slug=$1', [p.slug])).rowCount) return { creada: false, yaExistia: true, nombre: p.nombre };

  const alta = await plataforma.crear({ nombre: p.nombre, slug: p.slug, plan: p.plan, mensualidad: PRECIO[p.plan], adminNombre: p.contacto[0] }, actor);
  const cid = alta.id;
  // Datos de cliente: contacto, antigüedad, prueba y acceso de soporte para mostrarla por dentro.
  await query(`UPDATE clinicas SET contacto_nombre=$2, contacto_telefono=$3, contacto_correo=$4,
      creado_en = date_trunc('month', now()) - ($5 || ' months')::interval + interval '4 days',
      prueba_hasta = $6, soporte_hasta = now() + interval '1 year',
      config = COALESCE(config, '{}'::jsonb) || '{"ficticia": true}'::jsonb
    WHERE id=$1`, [cid, p.contacto[0], p.contacto[1], p.contacto[2], String(p.desdeMeses),
    p.pagos === 'prueba' ? new Date(Date.now() + 12 * 86400000).toISOString().slice(0, 10) : null]);

  const datos = await demo.cargar(cid, actor, {
    semilla: 7300 + Number(indice) * 131, odontologos: p.odontologos, pacientes: p.pacientes, anios: p.anios,
    ciudades: p.ciudades, direccion: p.direccion, telefono: p.contacto[1], correo: p.contacto[2], horario: p.horario, turnosPorDia: p.turnosPorDia,
  });

  // Kits sugeridos (kit base y kits por tratamiento) con stock inicial, para que la atención descuente insumos.
  await require('../inventario/kits.service').cargarSugeridos(cid, actor);
  const repoInv = require('../inventario/inventario.repository');
  for (const i of (await query('SELECT id FROM insumos WHERE clinica_id=$1 AND stock_actual=0', [cid])).rows) await repoInv.registrarMovimiento(i.id, 'entrada', 120, 'Stock inicial', actor.id);

  // Mensualidades pagadas: desde que es cliente hasta hoy, menos los meses que debe.
  if (p.pagos !== 'prueba') {
    const debe = p.pagos === 'al_dia' ? 0 : Number(p.pagos);
    for (let m = p.desdeMeses - 1; m >= debe; m--) {
      const periodo = mesAtras(m);
      const fecha = new Date(`${periodo}T12:00:00Z`); fecha.setUTCDate(5 + ((m * 3) % 6));
      await query(`INSERT INTO suscripcion_pagos (clinica_id, periodo, monto, fecha_pago, nota, creado_por)
                   VALUES ($1,$2,$3,$4,'Transferencia',$5) ON CONFLICT DO NOTHING`, [cid, periodo, PRECIO[p.plan], fecha.toISOString().slice(0, 10), actor.id]);
    }
  }
  // Último ingreso de su personal (para que el panel muestre uso real).
  await query(`UPDATE usuarios SET ultimo_login = now() - ($2 || ' days')::interval - interval '3 hours', debe_cambiar_clave=false
               WHERE clinica_id=$1 AND username IN ('admin','recepcion')`, [cid, String(p.ultimoIngreso)]);
  return { creada: true, id: cid, nombre: p.nombre, pacientes: datos.pacientes, turnos: datos.turnos, pagos: datos.pagos };
}

module.exports = { estado, crear, PERFILES };
