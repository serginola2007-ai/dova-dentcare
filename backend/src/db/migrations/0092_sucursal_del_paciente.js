/* A qué sucursal «pertenece» un paciente para los listados y los informes: la de su último turno en una sucursal activa (el próximo, si tiene);
   quien todavía no tuvo turno va a la principal. No se guarda: se calcula, así acompaña solo a quien cambia de lugar. Sin sucursales da NULL.
   Solo agrega una función: no toca datos. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION dova_sede_paciente(p_paciente int) RETURNS int LANGUAGE sql STABLE AS $f$
      SELECT COALESCE(
        (SELECT t.sede_id FROM turnos t JOIN sedes s ON s.id=t.sede_id AND s.activa WHERE t.paciente_id=p_paciente AND t.estado NOT IN ('cancelado','reprogramado') ORDER BY t.fecha DESC, t.hora_inicio DESC LIMIT 1),
        (SELECT s.id FROM sedes s JOIN pacientes p ON p.clinica_id=s.clinica_id WHERE p.id=p_paciente AND s.principal)) $f$;
  `);
};
exports.down = (pgm) => { pgm.sql('DROP FUNCTION IF EXISTS dova_sede_paciente(int);'); };
