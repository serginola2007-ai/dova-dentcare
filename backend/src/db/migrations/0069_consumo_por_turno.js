/* Inventario que baja con la atención por turnos.
   - consumos_turno: qué insumos se descontaron en cada turno atendido (kit del tratamiento,
     kit base de cada paciente o corrección a mano), con su movimiento de inventario.
   - turnos.kit_aplicado: el turno ya descontó (nunca dos veces).
   - clinicas.kit_base: insumos que se usan con cada paciente [{ insumoId, cantidad }]. */
exports.up = (pgm) => {
  pgm.createTable('consumos_turno', {
    id: 'id',
    clinica_id: { type: 'integer', notNull: true, references: 'clinicas', onDelete: 'CASCADE' },
    turno_id: { type: 'integer', notNull: true, references: 'turnos', onDelete: 'CASCADE' },
    insumo_id: { type: 'integer', notNull: true, references: 'insumos', onDelete: 'CASCADE' },
    cantidad: { type: 'numeric(12,2)', notNull: true },
    origen: { type: 'varchar(20)', notNull: true, check: "origen IN ('kit','base','correccion','devolucion')" },
    movimiento_id: { type: 'integer' },
    usuario_id: { type: 'integer' },
    creado_en: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });
  pgm.createIndex('consumos_turno', ['turno_id']);
  pgm.createIndex('consumos_turno', ['clinica_id', 'creado_en']);
  pgm.addColumns('turnos', { kit_aplicado: { type: 'boolean', notNull: true, default: false } });
  pgm.addColumns('clinicas', { kit_base: { type: 'jsonb', notNull: true, default: pgm.func("'[]'::jsonb") } });
};

exports.down = (pgm) => {
  pgm.dropColumns('clinicas', ['kit_base']);
  pgm.dropColumns('turnos', ['kit_aplicado']);
  pgm.dropTable('consumos_turno');
};
