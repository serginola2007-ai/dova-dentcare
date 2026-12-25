/* Plan de pago: se puede anular (quién, cuándo y por qué). Las cuotas sin pagar pasan a 'anulada'.
   Además corrige lo que quedó mal: al anular el cobro de una cuota, la cuota seguía «pagada» y no se
   volvía a reclamar ni se podía cobrar. Las que ya no tienen un cobro vigente vuelven a 'pendiente'. */
exports.up = (pgm) => {
  pgm.addColumns('planes_pago', {
    cancelado_en: { type: 'timestamptz' },
    cancelado_por: { type: 'integer', references: 'usuarios', onDelete: 'SET NULL' },
    cancelado_motivo: { type: 'text' },
  });
  pgm.sql(`UPDATE cuotas c SET estado='pendiente', pagado_en=NULL
    WHERE c.estado='pagada' AND EXISTS (SELECT 1 FROM pagos p WHERE p.cuota_id=c.id AND p.estado='anulado')
      AND NOT EXISTS (SELECT 1 FROM pagos p WHERE p.cuota_id=c.id AND p.estado='pagado')`);
  pgm.sql(`UPDATE planes_pago pp SET estado='activo'
    WHERE pp.estado='finalizado' AND EXISTS (SELECT 1 FROM cuotas c WHERE c.plan_pago_id=pp.id AND c.estado='pendiente')`);
};
exports.down = (pgm) => { pgm.dropColumns('planes_pago', ['cancelado_en', 'cancelado_por', 'cancelado_motivo']); };
