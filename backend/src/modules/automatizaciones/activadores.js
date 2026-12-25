/* Qué puede disparar una regla. Cada activador es una consulta fija (nada de lo que escribe la clínica llega al SQL):
   devuelve clave (única por hecho), momento, paciente_id y los datos para condiciones y textos.
   $1 = clínica, $2 = zona horaria. porDia: el hecho tiene fecha, no hora.
   Uno nuevo se suma acá; el resto del motor no cambia. */
const PAC = "p.nombre || ' ' || p.apellido AS paciente, date_part('year', age(p.fecha_nacimiento))::int AS edad";
const turno = (estado) => `SELECT 't'||t.id AS clave, CASE WHEN $3::int = 0 THEN t.actualizado_en ELSE (t.fecha + t.hora_inicio) AT TIME ZONE $2 END AS momento, t.paciente_id, ${PAC},
    tr.nombre AS tratamiento, t.tratamiento_id AS "tratamientoId", o.nombre AS profesional, t.odontologo_id AS "odontologoId", to_char(t.fecha,'DD/MM/YYYY') AS fecha, COALESCE(t.primera_vez,false) AS "primeraVez"
  FROM turnos t JOIN pacientes p ON p.id=t.paciente_id AND p.activo LEFT JOIN tratamientos tr ON tr.id=t.tratamiento_id LEFT JOIN odontologos o ON o.id=t.odontologo_id
  WHERE t.clinica_id=$1 AND t.estado='${estado}' AND $2::text IS NOT NULL`;
const presupuesto = (estado, momento) => `SELECT 'p'||b.id AS clave, ${momento} AS momento, b.paciente_id, ${PAC}, b.total::float8 AS monto, o.nombre AS profesional, b.odontologo_id AS "odontologoId", to_char(b.fecha,'DD/MM/YYYY') AS fecha
  FROM presupuestos b JOIN pacientes p ON p.id=b.paciente_id AND p.activo LEFT JOIN odontologos o ON o.id=b.odontologo_id WHERE b.clinica_id=$1 AND b.estado='${estado}' AND $2::text IS NOT NULL AND $3::int IS NOT NULL`;
const CT = ['tratamientoId', 'odontologoId', 'edad', 'primeraVez'];
const ACTIVADORES = {
  turno_atendido: { texto: 'Se atendió un turno', espera: 'después de la atención', campos: CT, vars: ['paciente', 'tratamiento', 'profesional', 'fecha'], sql: turno('atendido') },
  turno_ausente: { texto: 'Un paciente faltó a su turno', espera: 'después de la falta', campos: CT, vars: ['paciente', 'tratamiento', 'profesional', 'fecha'], sql: turno('no_asistio') },
  turno_cancelado: { texto: 'Se canceló un turno', espera: 'después del turno', campos: CT, vars: ['paciente', 'tratamiento', 'profesional', 'fecha'], sql: turno('cancelado') },
  paciente_nuevo: { texto: 'Se cargó un paciente nuevo', espera: 'después de cargarlo', campos: ['edad', 'origen'], vars: ['paciente', 'fecha'],
    sql: `SELECT 'c'||p.id AS clave, p.creado_en AS momento, p.id AS paciente_id, ${PAC}, p.fuente_referencia AS origen, to_char(p.creado_en AT TIME ZONE $2,'DD/MM/YYYY') AS fecha FROM pacientes p WHERE p.clinica_id=$1 AND p.activo AND $3::int IS NOT NULL` },
  paciente_sin_volver: { texto: 'Un paciente no vuelve', espera: 'desde su última atención, sin otro turno agendado', diasPorDefecto: 180, minimo: 1, porDia: true, campos: ['edad'], vars: ['paciente', 'fecha'],
    sql: `SELECT 'v'||p.id||'-'||max(t.fecha) AS clave, max(t.fecha)::timestamp AT TIME ZONE $2 AS momento, p.id AS paciente_id, ${PAC}, to_char(max(t.fecha),'DD/MM/YYYY') AS fecha FROM pacientes p JOIN turnos t ON t.paciente_id=p.id AND t.estado='atendido'
      WHERE p.clinica_id=$1 AND p.activo AND $3::int IS NOT NULL AND NOT EXISTS (SELECT 1 FROM turnos f WHERE f.paciente_id=p.id AND f.estado IN ('reservado','confirmado') AND f.fecha >= (now() AT TIME ZONE $2)::date) GROUP BY p.id` },
  presupuesto_sin_respuesta: { texto: 'Un presupuesto enviado sigue sin respuesta', espera: 'desde la fecha del presupuesto', diasPorDefecto: 7, minimo: 1, porDia: true, campos: ['monto', 'odontologoId', 'edad'], vars: ['paciente', 'monto', 'profesional', 'fecha'], sql: presupuesto('enviado', 'b.fecha::timestamp AT TIME ZONE $2') },
  presupuesto_aceptado: { texto: 'Se aceptó un presupuesto', espera: 'después de la aceptación', campos: ['monto', 'odontologoId', 'edad'], vars: ['paciente', 'monto', 'profesional', 'fecha'], sql: presupuesto('aceptado', 'b.actualizado_en') },
  cuota_vencida: { texto: 'Una cuota está vencida', espera: 'desde el vencimiento', diasPorDefecto: 3, minimo: 1, porDia: true, campos: ['monto'], vars: ['paciente', 'monto', 'fecha'],
    sql: `SELECT 'q'||q.id AS clave, q.vencimiento::timestamp AT TIME ZONE $2 AS momento, pp.paciente_id, ${PAC}, q.monto::float8 AS monto, to_char(q.vencimiento,'DD/MM/YYYY') AS fecha FROM cuotas q JOIN planes_pago pp ON pp.id=q.plan_pago_id AND pp.estado <> 'cancelado' JOIN pacientes p ON p.id=pp.paciente_id AND p.activo
      WHERE pp.clinica_id=$1 AND q.estado NOT IN ('pagada','anulada') AND $3::int IS NOT NULL` },
  interesado_nuevo: { texto: 'Llegó un interesado', espera: 'sin que lo contacten', campos: ['origen', 'tratamientoId'], vars: ['nombre', 'interes', 'origen', 'fecha'],
    sql: `SELECT 'i'||i.id AS clave, i.creado_en AS momento, NULL::int AS paciente_id, i.nombre, i.interes, i.origen, i.tratamiento_id AS "tratamientoId", to_char(i.creado_en AT TIME ZONE $2,'DD/MM/YYYY') AS fecha FROM interesados i WHERE i.clinica_id=$1 AND i.etapa='nuevo' AND $3::int IS NOT NULL` },
  laboratorio_atrasado: { texto: 'Un trabajo de laboratorio está atrasado', espera: 'desde la fecha prometida', diasPorDefecto: 1, minimo: 1, porDia: true, campos: ['odontologoId'], vars: ['paciente', 'trabajo', 'laboratorio', 'profesional', 'fecha'],
    sql: `SELECT 'l'||l.id AS clave, l.fecha_estimada::timestamp AT TIME ZONE $2 AS momento, l.paciente_id, ${PAC}, l.trabajo, l.laboratorio_nombre AS laboratorio, o.nombre AS profesional, l.odontologo_id AS "odontologoId", to_char(l.fecha_estimada,'DD/MM/YYYY') AS fecha
      FROM laboratorio l JOIN pacientes p ON p.id=l.paciente_id LEFT JOIN odontologos o ON o.id=l.odontologo_id WHERE l.clinica_id=$1 AND l.fecha_recepcion IS NULL AND l.estado IN ('enviado','en_proceso') AND $3::int IS NOT NULL` },
  stock_bajo: { texto: 'Un insumo llegó al mínimo', sinEspera: true, porDia: true, ayuda: 'Una vez por semana mientras siga bajo.', campos: [], vars: ['insumo', 'stock', 'minimo'],
    sql: `SELECT 's'||n.id||'-'||to_char(now() AT TIME ZONE $2,'IYYY-IW') AS clave, now() AS momento, NULL::int AS paciente_id, n.nombre AS insumo, n.stock_actual::float8 AS stock, n.stock_minimo::float8 AS minimo FROM insumos n WHERE n.clinica_id=$1 AND n.activo AND n.stock_minimo > 0 AND n.stock_actual <= n.stock_minimo AND $3::int IS NOT NULL` },
};
const CAMPOS = {
  tratamientoId: { texto: 'Tratamiento', tipo: 'lista', ops: ['es', 'no_es'] }, odontologoId: { texto: 'Profesional', tipo: 'lista', ops: ['es', 'no_es'] },
  edad: { texto: 'Edad del paciente', tipo: 'numero', ops: ['desde', 'hasta'] }, monto: { texto: 'Monto (Gs.)', tipo: 'numero', ops: ['desde', 'hasta'] },
  primeraVez: { texto: 'Es su primera vez', tipo: 'si_no', ops: ['es'] }, origen: { texto: 'De dónde llegó', tipo: 'lista', ops: ['es', 'no_es'] },
};
// Los mismos orígenes de pacientes e interesados (pacientes.service FUENTES), con su nombre para los textos.
const ORIGENES = { pagina_web: 'Página web', whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok', google: 'Google', redes_sociales: 'Redes sociales', recomendacion_paciente: 'Recomendación de un paciente', recomendacion_profesional: 'Recomendación de un profesional', cartel: 'Cartel', paso_por_la_zona: 'Pasó por la zona', campana: 'Campaña', seguro_convenio: 'Seguro o convenio', otro: 'Otro' };
module.exports = { ACTIVADORES, CAMPOS, ORIGENES };
