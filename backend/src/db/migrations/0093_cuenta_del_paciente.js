/* Una sola definición de la cuenta del paciente: cada cargo («debe») y cada pago o descuento («haber»). Todo saldo sale de sumar esta vista,
   así la ficha, «Quién debe», los reportes y lo que ve el paciente no pueden diferir.
   Suma lo que faltaba: los planes de cuotas SIN presupuesto (ortodoncia). Antes sus cuotas no figuraban como deuda y al pagarlas aparecía un saldo a favor
   que no existía. Un plan anulado cuenta solo lo que se llegó a cobrar de sus cuotas. Es una vista: no cambia ningún dato. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE VIEW dova_cuenta AS
      SELECT clinica_id, paciente_id, 'presupuesto'::text AS tipo, id AS ref, fecha, total AS debe, 0::numeric AS haber FROM presupuestos WHERE estado='aceptado'
      UNION ALL
      SELECT pp.clinica_id, pp.paciente_id, 'plan', pp.id, (pp.creado_en AT TIME ZONE 'America/Asuncion')::date,
             CASE WHEN pp.estado='cancelado' THEN COALESCE((SELECT sum(c.monto) FROM cuotas c WHERE c.plan_pago_id=pp.id AND c.estado='pagada'),0) ELSE pp.total END, 0
        FROM planes_pago pp WHERE pp.presupuesto_id IS NULL
      UNION ALL
      SELECT clinica_id, paciente_id, tipo::text, id, fecha, CASE WHEN tipo IN ('recargo','atencion') THEN monto ELSE 0 END, CASE WHEN tipo IN ('recargo','atencion') THEN 0 ELSE monto END FROM ajustes_cuenta WHERE NOT anulado
      UNION ALL
      SELECT clinica_id, paciente_id, 'pago', id, (fecha AT TIME ZONE 'America/Asuncion')::date, 0, monto FROM pagos WHERE estado='pagado';
    DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='dova_app') THEN GRANT SELECT ON dova_cuenta TO dova_app; END IF; END $$;
  `);
};
exports.down = (pgm) => { pgm.sql('DROP VIEW IF EXISTS dova_cuenta;'); };
