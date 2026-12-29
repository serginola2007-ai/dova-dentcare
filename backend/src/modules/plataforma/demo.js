/* Datos de demostración para una clínica vacía.
   Sirve para mostrar DOVA a una clínica nueva con la agenda, la caja y las
   fichas "vivas" en vez de pantallas vacías.

   Reglas de seguridad:
   - Solo carga en una clínica SIN pacientes (nunca mezcla con datos reales).
   - Todo pasa por los servicios de siempre (validaciones, auditoría, cargo al
     atender, caja), así los números cierran igual que en una clínica real.
   - Los teléfonos de ejemplo empiezan con 0900 (ninguna línea real del país usa
     ese prefijo) y utils/whatsapp.js se niega a mandarles mensajes; los correos
     terminan en .invalid (dominio reservado, nunca se entrega).
   - Los envíos automáticos de la clínica quedan apagados.
   Todo es inventado: nombres, cédulas y montos no corresponden a personas reales. */
const cifrado = require('../../utils/claves');
const crypto = require('crypto');
const { query } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { hoyIso } = require('../../utils/recurso');

const PREFIJO_DEMO = '0900';
// 0900 123 456 · +595 900 123 456 · 595900123456 → número de demostración.
function esTelefonoDemo(tel) {
  const d = String(tel || '').replace(/\D/g, '').replace(/^595/, '').replace(/^0/, '');
  return d.startsWith('900');
}

// Generador pseudoaleatorio con semilla: la demo sale siempre igual.
function azar(semilla) {
  let s = semilla >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const NOMBRES = [
  ['María José', 'Benítez', 'F'], ['Juan Carlos', 'González', 'M'], ['Ana Belén', 'Ramírez', 'F'], ['Luis Alberto', 'Martínez', 'M'],
  ['Rocío', 'Fernández', 'F'], ['Diego', 'Villalba', 'M'], ['Gabriela', 'Duarte', 'F'], ['Hugo', 'Cáceres', 'M'],
  ['Natalia', 'Ortiz', 'F'], ['Fernando', 'Rojas', 'M'], ['Patricia', 'Acosta', 'F'], ['Ricardo', 'Giménez', 'M'],
  ['Lorena', 'Báez', 'F'], ['Sebastián', 'Núñez', 'M'], ['Carolina', 'Sosa', 'F'], ['Marcelo', 'Insfrán', 'M'],
  ['Andrea', 'Cabrera', 'F'], ['José Luis', 'Franco', 'M'], ['Verónica', 'Aquino', 'F'], ['Rodrigo', 'Escobar', 'M'],
  ['Camila', 'Ayala', 'F'], ['Óscar', 'Medina', 'M'], ['Liz', 'Paredes', 'F'], ['Matías', 'Chamorro', 'M'],
  ['Silvia', 'Vera', 'F'], ['Alejandro', 'Riquelme', 'M'], ['Fátima', 'Galeano', 'F'], ['Gustavo', 'Ocampos', 'M'],
  ['Mónica', 'Brítez', 'F'], ['Iván', 'Samaniego', 'M'], ['Valeria', 'Coronel', 'F'], ['Néstor', 'Alonso', 'M'],
  ['Elena', 'Cardozo', 'F'], ['Tomás', 'Morínigo', 'M'], ['Belén', 'Ledesma', 'F'], ['Pablo', 'Zárate', 'M'],
];
const CIUDADES = ['Asunción', 'Lambaré', 'Fernando de la Mora', 'San Lorenzo', 'Luque', 'Villa Elisa', 'Mariano Roque Alonso', 'Capiatá'];

const ODONTOLOGOS = [
  { nombre: 'Dra. Laura Benítez', especialidad: 'Ortodoncia', matricula: 'DEMO-1001', colorAgenda: '#3E7C62' },
  { nombre: 'Dr. Martín Giménez', especialidad: 'Endodoncia', matricula: 'DEMO-1002', colorAgenda: '#2F6690' },
  { nombre: 'Dra. Sofía Ayala', especialidad: 'Odontología general', matricula: 'DEMO-1003', colorAgenda: '#9C6B30' },
];

// [nombre, categoría, precio, duración, peso para la agenda (0 = solo en presupuestos)]
const TRATAMIENTOS = [
  ['Consulta y diagnóstico', 'Diagnóstico', 100000, 30, 8],
  ['Limpieza dental (profilaxis)', 'Prevención', 180000, 45, 9],
  ['Aplicación de flúor', 'Prevención', 80000, 20, 2],
  ['Sellante de fosas y fisuras', 'Prevención', 90000, 20, 2],
  ['Restauración con resina (1 cara)', 'Operatoria', 250000, 45, 8],
  ['Restauración con resina (2 caras)', 'Operatoria', 320000, 60, 4],
  ['Endodoncia unirradicular', 'Endodoncia', 850000, 90, 3],
  ['Endodoncia multirradicular', 'Endodoncia', 1300000, 120, 2],
  ['Extracción simple', 'Cirugía', 250000, 30, 4],
  ['Extracción de muela de juicio', 'Cirugía', 750000, 60, 2],
  ['Corona de porcelana', 'Prótesis', 1800000, 60, 1],
  ['Blanqueamiento en consultorio', 'Estética', 1200000, 90, 2],
  ['Control de ortodoncia', 'Ortodoncia', 200000, 30, 6],
  ['Instalación de brackets', 'Ortodoncia', 3500000, 120, 0],
  ['Implante dental', 'Implantes', 6500000, 120, 0],
  ['Urgencia odontológica', 'Urgencias', 150000, 30, 3],
];

const INSUMOS = [
  // nombre, categoría, stock, mínimo, precio de compra, proveedor (0/1), vence en días (o null)
  ['Guantes de nitrilo (caja x100)', 'Descartables', 24, 10, 45000, 0, null],
  ['Barbijos tricapa (caja x50)', 'Descartables', 6, 8, 25000, 0, null],
  ['Eyectores de saliva (bolsa x100)', 'Descartables', 15, 5, 18000, 0, null],
  ['Baberos descartables (x500)', 'Descartables', 4, 2, 60000, 0, null],
  ['Anestesia lidocaína 2% (caja x50)', 'Anestesia', 3, 4, 220000, 1, 40],
  ['Agujas dentales cortas (caja x100)', 'Anestesia', 5, 2, 95000, 1, null],
  ['Resina compuesta A2', 'Operatoria', 9, 4, 150000, 1, 300],
  ['Adhesivo universal', 'Operatoria', 4, 2, 280000, 1, 200],
  ['Ácido grabador 37%', 'Operatoria', 6, 3, 60000, 1, 250],
  ['Limas endodónticas (set)', 'Endodoncia', 7, 3, 180000, 1, null],
  ['Conos de gutapercha', 'Endodoncia', 10, 4, 75000, 1, null],
  ['Pasta profiláctica', 'Prevención', 2, 3, 70000, 1, 25],
  ['Flúor barniz', 'Prevención', 8, 3, 110000, 1, 180],
  ['Alginato para impresiones', 'Prótesis', 5, 2, 90000, 1, 120],
];

const pad = (n) => String(n).padStart(2, '0');
function sumarDias(iso, dias) {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
const diaSemana = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay(); // 0 domingo
function horaLocal() {
  const p = new Intl.DateTimeFormat('es-PY', { timeZone: process.env.DOVA_TZ || 'America/Asuncion', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const v = (t) => Number((p.find((x) => x.type === t) || {}).value || 0);
  return v('hour') * 60 + v('minute');
}
const aMin = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Nombres para armar pacientes distintos en cada clínica (combinaciones inventadas).
const NOMBRES_F = ['María José', 'Ana Belén', 'Rocío', 'Gabriela', 'Natalia', 'Patricia', 'Lorena', 'Carolina', 'Andrea', 'Verónica', 'Camila', 'Liz', 'Silvia', 'Fátima', 'Mónica', 'Valeria', 'Elena', 'Belén', 'Romina', 'Daniela', 'Paola', 'Leticia', 'Mirian', 'Gloria', 'Sandra', 'Noelia', 'Jazmín', 'Fiorella', 'Luz Marina', 'Celeste', 'Tamara', 'Sofía', 'Martina', 'Lucía', 'Milagros', 'Rosa', 'Ramona', 'Graciela', 'Nilda', 'Teresa'];
const NOMBRES_M = ['Juan Carlos', 'Luis Alberto', 'Diego', 'Hugo', 'Fernando', 'Ricardo', 'Sebastián', 'Marcelo', 'José Luis', 'Rodrigo', 'Óscar', 'Matías', 'Alejandro', 'Gustavo', 'Iván', 'Néstor', 'Tomás', 'Pablo', 'Derlis', 'Osvaldo', 'Arnaldo', 'Celso', 'Rubén', 'Víctor', 'Enrique', 'Hernán', 'Fabián', 'Lucas', 'Thiago', 'Mateo', 'Benjamín', 'Joaquín', 'César', 'Ramón', 'Blas', 'Aníbal', 'Cristian', 'Gerardo', 'Mario', 'Julio'];
const APELLIDOS = ['Benítez', 'González', 'Ramírez', 'Martínez', 'Fernández', 'Villalba', 'Duarte', 'Cáceres', 'Ortiz', 'Rojas', 'Acosta', 'Giménez', 'Báez', 'Núñez', 'Sosa', 'Insfrán', 'Cabrera', 'Franco', 'Aquino', 'Escobar', 'Ayala', 'Medina', 'Paredes', 'Chamorro', 'Vera', 'Riquelme', 'Galeano', 'Ocampos', 'Brítez', 'Samaniego', 'Coronel', 'Alonso', 'Cardozo', 'Morínigo', 'Ledesma', 'Zárate', 'Espínola', 'Florentín', 'Torres', 'Amarilla', 'López', 'Areco', 'Jara', 'Mereles', 'Recalde', 'Valdez', 'Bogado', 'Centurión', 'Figueredo', 'Gauto', 'Irala', 'Maidana', 'Ojeda', 'Portillo', 'Quiñónez', 'Silvero', 'Talavera', 'Velázquez', 'Zaracho', 'Romero'];
const OCUPACIONES = ['Docente', 'Comerciante', 'Estudiante', 'Contadora', 'Ingeniero', 'Abogada', 'Enfermera', 'Jubilado', 'Administrativo', 'Arquitecta', 'Vendedor', 'Chofer', 'Médica', 'Funcionario público', 'Ama de casa', 'Electricista', 'Peluquera', 'Cajera', 'Programador', 'Agrónomo'];
const CALLES = ['Mcal. Estigarribia', 'Eusebio Ayala', 'España', 'Brasilia', 'Sacramento', 'Defensores del Chaco', 'Mcal. López', 'Gral. Díaz', 'Cerro Corá', 'Tte. Fariña', 'Carlos Antonio López', 'Avda. Artigas', 'Yegros', 'Independencia Nacional', 'San Blas', 'Rca. Argentina'];

// Lista de pacientes [nombre, apellido, sexo, añoDeNacimiento] sin repetir, con la semilla de la clínica.
function generarPacientes(cantidad, r, [desde, hasta]) {
  const vistos = new Set(); const lista = [];
  while (lista.length < cantidad) {
    const sexo = r() < 0.55 ? 'F' : 'M';
    const nombre = (sexo === 'F' ? NOMBRES_F : NOMBRES_M)[Math.floor(r() * (sexo === 'F' ? NOMBRES_F : NOMBRES_M).length)];
    const a1 = APELLIDOS[Math.floor(r() * APELLIDOS.length)];
    let a2 = APELLIDOS[Math.floor(r() * APELLIDOS.length)];
    if (a2 === a1) a2 = 'Romero';
    const apellido = r() < 0.7 ? `${a1} ${a2}` : a1;
    const clave = `${nombre}|${apellido}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push([nombre, apellido, sexo, desde + Math.floor(r() * (hasta - desde + 1))]);
  }
  return lista;
}
const sinTildes = (t) => t.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase();

const HORARIO = 'Lunes a viernes de 08:00 a 12:00 y de 14:00 a 19:00. Sábados de 08:00 a 12:00.';
// «Lunes a viernes de 08:00 a 12:00 y de 15:00 a 19:00. Sábados de 08:00 a 12:00.» → { 0: [], 1: [['08:00','12:00'], …], … } (0 = domingo)
function horariosDe(texto) {
  const rangos = (t) => [...t.matchAll(/(\d{2}:\d{2}) a (\d{2}:\d{2})/g)].map((m) => [m[1], m[2]]);
  const [semana, sabado = ''] = texto.split(/S[áa]bados?/);
  return { 0: [], 1: rangos(semana), 2: rangos(semana), 3: rangos(semana), 4: rangos(semana), 5: rangos(semana), 6: rangos(sabado) };
}

/* Carga la demo en la clínica `clinicaId`. `actor` es quien la pide (para la
   auditoría). Devuelve un resumen y los usuarios de prueba con su clave. */
/* `op` (opcional, para clínicas ficticias): { semilla, odontologos: [{ nombre, especialidad, matricula, colorAgenda }],
   pacientes (cantidad), anios: [desde, hasta] de nacimiento, ciudades, direccion, telefono, horario, turnosPorDia: [min, max] }.
   Sin `op` carga la demo de siempre. */
async function cargar(clinicaId, actor, op = {}) {
  const cid = Number(clinicaId);
  const cli = await query('SELECT id, nombre FROM clinicas WHERE id=$1 AND NOT es_plataforma', [cid]);
  if (!cli.rowCount) throw new ApiError(404, 'Clínica no encontrada');
  const hayPacientes = await query('SELECT 1 FROM pacientes WHERE clinica_id=$1 LIMIT 1', [cid]);
  if (hayPacientes.rowCount) throw new ApiError(409, 'Esta clínica ya tiene pacientes. Los datos de demostración solo se cargan en una clínica vacía.');

  const adm = await query(`SELECT u.id, u.nombre FROM usuarios u JOIN roles r ON r.id=u.rol_id
                            WHERE u.clinica_id=$1 AND r.codigo='admin' AND u.eliminado_en IS NULL ORDER BY u.id LIMIT 1`, [cid]);
  if (!adm.rowCount) throw new ApiError(409, 'La clínica no tiene usuario administrador');
  const usuario = { id: adm.rows[0].id, nombre: adm.rows[0].nombre, clinicaId: cid };

  const pacientesSrv = require('../pacientes/pacientes.service');
  const odontologosSrv = require('../odontologos/odontologos.service');
  const tratamientosSrv = require('../tratamientos/tratamientos.service');
  const agenda = require('../agenda/agenda.service');
  const pagos = require('../pagos/pagos.service');
  const planesPago = require('../planes-pago/planespago.service');
  const presupuestos = require('../presupuestos/presupuestos.service');
  const caja = require('../caja/caja.service');
  const inventario = require('../inventario/inventario.service');
  const odontograma = require('../odontograma/odontograma.service');
  const historia = require('../historia-clinica/historia.service');

  const r = azar(op.semilla || (20261129 + cid));
  const ODS = op.odontologos && op.odontologos.length ? op.odontologos : ODONTOLOGOS;
  const ciudades = op.ciudades && op.ciudades.length ? op.ciudades : CIUDADES;
  const [tMin, tMax] = op.turnosPorDia || [2, 4];
  const elegir = (l) => l[Math.floor(r() * l.length)];
  const hoy = hoyIso();
  const resumen = { pacientes: 0, turnos: 0, pagos: 0, presupuestos: 0, insumos: 0 };

  // 1) Clínica: datos visibles y envíos automáticos apagados.
  await query(`UPDATE clinicas SET
      direccion = COALESCE(NULLIF(direccion,''), $2),
      telefono = COALESCE(NULLIF(telefono,''), $3),
      whatsapp = COALESCE(NULLIF(whatsapp,''), $3),
      email = COALESCE(NULLIF(email,''), $5),
      horario_atencion = COALESCE(NULLIF(horario_atencion,''), $4),
      recordatorio_auto=false, cobranza_auto=false, lista_espera_auto=false, controles_auto=false, encuesta_auto=false,
      resumen_activo=false, indicaciones_auto=false, presupuesto_seguimiento=false, cargo_al_atender=true,
      config = COALESCE(config, '{}'::jsonb) || '{"demo": true, "puesta_en_marcha_oculta": true}'::jsonb, actualizado_en=now()
    WHERE id=$1`, [cid, op.direccion || 'Av. Mcal. López 1234 c/ Kubitschek, Asunción', op.telefono || '0900 100 000',
    op.horario || HORARIO, op.correo || 'contacto@demo.dova.invalid']);

  // 2) Sillones
  const sillones = [];
  for (let k = 0; k < Math.max(ODS.length, 1); k++) {
    const nombre = `Sillón ${k + 1}`; const ubicacion = `Consultorio ${'ABCDEF'[k] || k + 1}`;
    const s = await query('INSERT INTO sillones (clinica_id, nombre, ubicacion, activo) VALUES ($1,$2,$3,true) RETURNING id', [cid, nombre, ubicacion]);
    sillones.push(s.rows[0].id);
  }

  // 3) Odontólogos con su horario: el mismo que dice la clínica y que muestra su página
  const horarios = horariosDe(op.horario || HORARIO);
  await require('../web/web.service').guardarConfig(cid, { horarios }, usuario);
  const odontologos = [];
  for (const [i, o] of ODS.entries()) {
    const creado = await odontologosSrv.crear(cid, { ...o, telefono: `${PREFIJO_DEMO} 100 0${pad(i + 1)}`, email: `odontologo${i + 1}@demo.dova.invalid` }, usuario);
    await odontologosSrv.guardarHorarios(cid, Number(creado.id), { horarios }, usuario);
    odontologos.push(creado.id);
    // Comisión general de ejemplo (en clínicas reales la carga la clínica; DOVA no pone porcentajes por defecto).
    await query('INSERT INTO comision_reglas (clinica_id, odontologo_id, porcentaje, activa) VALUES ($1,$2,$3,true)', [cid, creado.id, [40, 35, 45, 40, 38, 42][i % 6]]);
  }

  // 4) Tratamientos
  const tratamientos = [];
  for (const [nombre, categoria, precio, duracionMinutos, peso] of TRATAMIENTOS) {
    const t = await tratamientosSrv.crear(cid, { nombre, categoria, precio, duracionMinutos, descripcion: '' }, usuario);
    tratamientos.push({ id: t.id, nombre, precio, duracion: duracionMinutos, peso, categoria });
  }
  const porNombre = (n) => tratamientos.find((t) => t.nombre === n);
  const pesoTotal = tratamientos.reduce((a, t) => a + t.peso, 0);
  const tratamientoAlAzar = () => { let x = r() * pesoTotal; for (const t of tratamientos) { x -= t.peso; if (x <= 0) return t; } return tratamientos[0]; };

  // 5) Pacientes
  const pacientes = [];
  const listaPacientes = op.pacientes
    ? generarPacientes(op.pacientes, r, op.anios || [1955, 2012])
    : NOMBRES.map(([n, a, sx]) => [n, a, sx, null]);
  const ciBase = 1000000 + Math.floor(r() * 5000000);
  for (const [i, [nombre, apellido, sexo, anioFijo]] of listaPacientes.entries()) {
    const anio = anioFijo || (1955 + Math.floor(r() * 55));
    const menor = anio > new Date().getFullYear() - 18;
    const p = await pacientesSrv.crear(cid, {
      nombre, apellido, sexo,
      ci: op.pacientes ? String(ciBase + i * 7919) : String(9100100 + i * 37),
      fechaNacimiento: `${anio}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`,
      telefono: `${PREFIJO_DEMO} 2${pad(i)} ${100 + i}`,
      whatsapp: `${PREFIJO_DEMO} 2${pad(i)} ${100 + i}`,
      email: i % 3 === 0 || menor ? null : `${sinTildes(nombre.split(' ')[0])}.${sinTildes(apellido.split(' ')[0])}${op.pacientes ? i : ''}@demo.dova.invalid`,
      ciudad: elegir(ciudades),
      direccion: `${elegir(CALLES)} ${100 + Math.floor(r() * 3000)}`,
      ocupacion: menor ? 'Estudiante' : elegir(op.pacientes ? OCUPACIONES : ['Docente', 'Comerciante', 'Estudiante', 'Contadora', 'Ingeniero', 'Abogada', 'Enfermera', 'Jubilado', 'Administrativo', 'Arquitecta']),
      alergias: i % 9 === 4 ? 'Penicilina' : null,
      antecedentesMedicos: i % 7 === 3 ? 'Hipertensión controlada' : null,
      odontologoPrincipalId: odontologos[i % odontologos.length],
    }, usuario);
    pacientes.push(p);
    resumen.pacientes++;
  }

  // 6) Agenda: 9 semanas atrás (así el mes se compara con otro completo), hoy y 2 semanas adelante.
  const HORAS = ['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
  const ahora = horaLocal();
  const atendidos = [];
  for (let d = -62; d <= 14; d++) {
    const fecha = sumarDias(hoy, d);
    const dow = diaSemana(fecha);
    if (dow === 0) continue;
    for (const [k, odontologoId] of odontologos.entries()) {
      const horas = HORAS.filter((h) => horarios[dow].some(([a, b]) => aMin(h) >= aMin(a) && aMin(h) + 60 <= aMin(b)));
      const cantidad = d === 0 ? Math.min(4, tMax) : (d > 7 ? 1 + Math.floor(r() * 2) : tMin + Math.floor(r() * (tMax - tMin + 1)));
      const elegidas = [...horas].sort(() => r() - 0.5).slice(0, cantidad).sort();
      for (const horaInicio of elegidas) {
        const t = odontologoId === odontologos[0] && /ortodoncia/i.test(ODS[0].especialidad || '') && r() < 0.5 ? porNombre('Control de ortodoncia') : tratamientoAlAzar();
        const paciente = elegir(d < -20 ? pacientes.slice(0, Math.ceil(pacientes.length * 0.8)) : pacientes); // el resto llegó este mes
        let turno;
        try {
          turno = await agenda.crear(cid, {
            pacienteId: paciente.id, odontologoId, sillonId: sillones[k], fecha, horaInicio,
            duracionMinutos: Math.min(t.duracion, 60), tratamientoId: t.id, motivo: t.nombre, forzar: true,
          }, usuario);
        } catch (_e) { continue; } // choque de horario: se saltea
        resumen.turnos++;
        let estado = null;
        if (d < 0) { const x = r(); estado = x < 0.82 ? 'atendido' : (x < 0.91 ? 'no_asistio' : 'cancelado'); }
        else if (d === 0) estado = aMin(horaInicio) + 60 <= ahora ? 'atendido' : 'confirmado';
        else if (d <= 2) estado = r() < 0.7 ? 'confirmado' : null;
        if (estado) await agenda.actualizar(cid, turno.id, { estado }, usuario);
        if (estado === 'atendido') atendidos.push({ turno, paciente, tratamiento: t, fecha, horaInicio, odontologoId });
      }
    }
  }

  // La ficha se abrió antes de la primera visita, no hoy: los informes cuentan bien a los pacientes nuevos.
  await query(`UPDATE pacientes p SET creado_en = LEAST(now(), COALESCE((SELECT min(t.fecha) FROM turnos t WHERE t.paciente_id=p.id), now()::date)::timestamptz) - (CASE WHEN EXISTS (SELECT 1 FROM turnos t WHERE t.paciente_id=p.id AND t.fecha < $2::date - 20) THEN (p.id % 5) * 11 ELSE 0 END || ' days')::interval WHERE clinica_id=$1`, [cid, hoy]);

  // 7) Cobros de las atenciones (la mayoría pagada; algunos quedan debiendo).
  const metodos = ['efectivo', 'efectivo', 'efectivo', 'transferencia', 'tarjeta_debito', 'tarjeta_credito', 'qr'];
  const pagosHoy = [];
  for (const a of atendidos) {
    if (a.tratamiento.precio <= 0) continue;
    const esHoy = a.fecha === hoy;
    if (!esHoy && r() < 0.06) continue; // queda pendiente
    const pago = await pagos.crear(cid, {
      pacienteId: a.paciente.id, monto: a.tratamiento.precio, metodo: elegir(metodos), concepto: a.tratamiento.nombre,
    }, usuario);
    resumen.pagos++;
    if (esHoy) pagosHoy.push(pago);
    else await query(`UPDATE pagos SET fecha = ($3::date + $4::time + interval '50 minutes') AT TIME ZONE $5 WHERE clinica_id=$1 AND id=$2`,
      [cid, pago.id, a.fecha, a.horaInicio, process.env.DOVA_TZ || 'America/Asuncion']);
  }

  // 8) Evoluciones clínicas y odontograma de los últimos atendidos.
  const PIEZAS = ['11', '12', '14', '16', '21', '24', '26', '36', '37', '46', '47'];
  for (const a of atendidos.slice(-30)) {
    const pieza = elegir(PIEZAS);
    try {
      await historia.crear(cid, {
        pacienteId: a.paciente.id, odontologoId: a.odontologoId, fecha: a.fecha, turnoId: a.turno.id, tratamientoId: a.tratamiento.id,
        motivoConsulta: a.tratamiento.categoria === 'Prevención' ? 'Control y limpieza' : 'Molestia al masticar',
        diagnostico: a.tratamiento.categoria === 'Operatoria' ? `Caries en pieza ${pieza}` : 'Sin hallazgos de urgencia',
        procedimiento: a.tratamiento.nombre,
        piezas: ['Operatoria', 'Endodoncia', 'Cirugía'].includes(a.tratamiento.categoria) ? [pieza] : null,
        indicaciones: 'Evitar alimentos muy fríos o calientes por 24 horas.',
      }, usuario);
    } catch (_e) { /* una evolución que no entra no frena la demo */ }
  }
  const marcas = [
    ['16', 'restauracion', 'oclusal_incisal'], ['26', 'caries', 'oclusal_incisal'], ['36', 'endodoncia', 'raiz'], ['36', 'corona', 'general'],
    ['46', 'caries', 'distal'], ['18', 'ausente', 'general'], ['48', 'extraccion_indicada', 'general'], ['11', 'restauracion', 'mesial'],
    ['24', 'sellante', 'oclusal_incisal'], ['37', 'restauracion', 'vestibular'], ['21', 'fractura', 'general'], ['46', 'implante', 'general'],
  ];
  for (const p of pacientes.slice(0, 14)) {
    const cuantas = 2 + Math.floor(r() * 4);
    const usadas = new Set();
    for (let k = 0; k < cuantas; k++) {
      const [pieza, estado, superficie] = elegir(marcas);
      if (usadas.has(pieza)) continue;
      usadas.add(pieza);
      try { await odontograma.actualizarPieza(cid, p.id, { pieza, estado, superficie, observacion: null }, usuario); } catch (_e) { /* idem */ }
    }
  }

  // 9) Presupuestos y planes de pago en cuotas.
  const od = (k) => odontologos[k % odontologos.length];
  const presu = async (paciente, odontologoId, items, estado) => {
    const pr = await presupuestos.crear(cid, {
      pacienteId: paciente.id, odontologoId,
      items: items.map(([t, pieza]) => ({ tratamientoId: t.id, descripcion: t.nombre, cantidad: 1, precioUnitario: t.precio, pieza: pieza || null })),
      observaciones: 'Presupuesto válido por 30 días.',
    }, usuario);
    if (estado === 'rechazado') await presupuestos.cambiarEstado(cid, pr.id, 'enviado', usuario);
    if (estado !== 'borrador') await presupuestos.cambiarEstado(cid, pr.id, estado, usuario);
    resumen.presupuestos++;
    return pr;
  };
  await presu(pacientes[2], od(1), [[porNombre('Endodoncia multirradicular'), '36'], [porNombre('Corona de porcelana'), '36']], 'enviado');
  await presu(pacientes[5], od(2), [[porNombre('Restauración con resina (2 caras)'), '16'], [porNombre('Restauración con resina (1 cara)'), '26']], 'enviado');
  await presu(pacientes[11], od(2), [[porNombre('Blanqueamiento en consultorio')]], 'rechazado');
  await presu(pacientes[17], od(1), [[porNombre('Extracción de muela de juicio'), '48']], 'borrador');
  const prMes = await presu(pacientes[14], od(1), [[porNombre('Corona de porcelana'), '26']], 'aceptado');
  const prOrto = await presu(pacientes[0], od(0), [[porNombre('Instalación de brackets')]], 'aceptado');
  const prImpl = await presu(pacientes[8], od(1), [[porNombre('Implante dental'), '46']], 'aceptado');

  const cuotas = async (paciente, presupuesto, total, entrega, cantidad, mesesAtras, pagadas) => {
    const plan = await planesPago.crear(cid, {
      pacienteId: paciente.id, presupuestoId: presupuesto.id, total, entrega, cantidadCuotas: cantidad, fechaInicio: sumarDias(hoy, -30 * mesesAtras),
    }, usuario);
    const lista = (await query('SELECT c.id, c.monto, c.vencimiento FROM cuotas c WHERE c.plan_pago_id=$1 ORDER BY c.numero', [plan.id])).rows;
    for (const c of lista.slice(0, pagadas)) {
      const pago = await pagos.crear(cid, { pacienteId: paciente.id, cuotaId: c.id, monto: Number(c.monto), metodo: 'transferencia', concepto: 'Cuota' }, usuario);
      await query(`UPDATE pagos SET fecha = ($3::date + time '10:30') AT TIME ZONE $4 WHERE clinica_id=$1 AND id=$2`,
        [cid, pago.id, new Date(c.vencimiento).toISOString().slice(0, 10), process.env.DOVA_TZ || 'America/Asuncion']);
      resumen.pagos++;
    }
  };
  // Ortodoncia: 12 cuotas, empezó hace 4 meses, pagó 2 (la 3ª está vencida).
  await cuotas(pacientes[0], prOrto, 3500000, 500000, 12, 4, 2);
  // Implante: 6 cuotas, empezó hace 2 meses, al día.
  await cuotas(pacientes[8], prImpl, 6500000, 2000000, 6, 2, 1);

  // Fechas repartidas: un presupuesto de hoy con cuotas de hace meses no existe.
  for (const [pr, dias] of [[prOrto, 120], [prImpl, 60], [prMes, 6]]) await query('UPDATE presupuestos SET fecha=$3 WHERE clinica_id=$1 AND id=$2', [cid, pr.id, sumarDias(hoy, -dias)]);
  await query(`UPDATE presupuestos SET fecha=$2::date - CASE estado WHEN 'rechazado' THEN 21 WHEN 'enviado' THEN 4 + (id % 3) * 3 ELSE 0 END WHERE clinica_id=$1 AND estado IN ('enviado','rechazado')`, [cid, hoy]);

  // Ortodoncia: casos en curso, con sus controles y cuotas (si el plan la incluye y hay ortodoncista).
  const kOrto = ODS.findIndex((o) => /ortodoncia/i.test(o.especialidad || '')); const edad = (p) => Number(hoy.slice(0, 4)) - Number(String(p.fecha_nacimiento || '').slice(0, 4));
  const usados = new Set([0, 2, 5, 8, 11, 14, 17].map((k) => pacientes[k] && pacientes[k].id));
  const paraOrto = pacientes.filter((p) => !usados.has(p.id)).sort((x, y) => (edad(x) >= 12 && edad(x) <= 35 ? 0 : 1) - (edad(y) >= 12 && edad(y) <= 35 ? 0 : 1));
  if (kOrto >= 0) resumen.ortodoncia = await require('./demo.ortodoncia').cargarOrtodoncia(cid, { pacientes: paraOrto, odontologoId: odontologos[kOrto], hoy, sumarDias, usuario, resumen });

  // 10) Inventario
  const proveedores = [];
  for (const p of [
    { nombre: 'Distribuidora Odonto Sur (demo)', empresa: 'Odonto Sur S.A.', telefono: `${PREFIJO_DEMO} 300 001`, email: 'ventas@demo.dova.invalid' },
    { nombre: 'Dental Insumos Paraguay (demo)', empresa: 'DIP S.R.L.', telefono: `${PREFIJO_DEMO} 300 002`, email: 'pedidos@demo.dova.invalid' },
  ]) proveedores.push((await inventario.crearProveedor(cid, p, usuario)).id);
  for (const [nombre, categoria, stockActual, stockMinimo, precioCompra, prov, vence] of INSUMOS) {
    await inventario.crearInsumo(cid, {
      nombre, categoria, stockActual, stockMinimo, precioCompra, proveedorId: proveedores[prov],
      lote: vence ? `L-${2600 + Math.floor(r() * 300)}` : null, fechaVencimiento: vence ? sumarDias(hoy, vence) : null,
    }, usuario);
    resumen.insumos++;
  }

  // 11) Caja de hoy abierta (toma los cobros de hoy) y un gasto chico.
  try {
    await caja.abrir(cid, { montoInicial: 300000 }, usuario);
    await caja.registrarMovimiento(cid, { tipo: 'egreso', concepto: 'Compra de agua y café para sala de espera', monto: 45000, metodo: 'efectivo' }, usuario);
  } catch (_e) { /* si ya había caja abierta, se deja como está */ }

  // 12) Usuarios de prueba para mostrar cada rol.
  const roles = Object.fromEntries((await query('SELECT id, codigo FROM roles WHERE clinica_id=$1', [cid])).rows.map((x) => [x.codigo, x.id]));
  const usuarios = [];
  for (const u of [
    { username: 'recepcion', nombre: 'Recepción (demo)', rol: 'recepcion', odontologoId: null },
    { username: 'odontologa', nombre: ODS[Math.min(2, ODS.length - 1)].nombre, rol: 'odontologo', odontologoId: odontologos[Math.min(2, odontologos.length - 1)] },
  ]) {
    if (!roles[u.rol]) continue;
    const clave = `Demo-${crypto.randomBytes(6).toString('base64url')}`;
    const ins = await query(`INSERT INTO usuarios (clinica_id, rol_id, nombre, username, password_hash, odontologo_id, activo, debe_cambiar_clave)
                             VALUES ($1,$2,$3,$4,$5,$6,true,false) ON CONFLICT DO NOTHING RETURNING id`,
    [cid, roles[u.rol], u.nombre, u.username, await cifrado.cifrar(clave), u.odontologoId]);
    if (ins.rowCount) usuarios.push({ usuario: u.username, clave, rol: u.rol });
  }

  // Controles periódicos de los pacientes ya atendidos (limpiezas, endodoncias, etc.).
  resumen.controles = (await require('../recalls/recalls.service').programarAnteriores(cid, usuario)).programados;

  await require('../../utils/auditoria').registrar({
    clinicaId: actor && actor.clinicaId ? actor.clinicaId : cid, usuarioId: actor && actor.id, usuarioNombre: actor && actor.nombre,
    accion: 'demo_cargada', modulo: 'plataforma', entidadId: cid, detalle: resumen,
  });
  return { ...resumen, usuarios, aviso: 'Anotá las claves ahora: no se vuelven a mostrar. Los datos son inventados y los envíos automáticos quedaron apagados.' };
}

module.exports = { cargar, esTelefonoDemo, PREFIJO_DEMO };
