/* Turnos marcados «Atendido» por error y después cambiados a otro estado: su cargo seguía en la cuenta y el
   paciente figuraba debiendo una atención que no tuvo. Se anulan (sin tocar períodos contables cerrados).
   Desde ahora lo hace DOVA al cambiar el estado (cargo-atencion.anularAtencion). */
exports.up = (pgm) => {
  pgm.sql(`UPDATE ajustes_cuenta a SET anulado=true, turno_id=NULL, motivo=left(a.motivo || ' (se deshizo la atención)', 250)
    FROM turnos t, clinicas c WHERE t.id=a.turno_id AND c.id=a.clinica_id AND a.tipo='atencion' AND NOT a.anulado AND t.estado <> 'atendido'
      AND (c.fecha_bloqueo_contable IS NULL OR a.fecha > c.fecha_bloqueo_contable)`);
};
exports.down = () => {};
