/* Actualizar precios de a muchos (lista base de la clínica o una lista de precios):
   porcentaje o monto fijo, con redondeo, aplicado ahora o programado para una fecha.
   Cada ajuste guarda el antes y el después de cada tratamiento para poder deshacerlo. */
exports.up = (pgm) => {
  pgm.createTable('ajustes_precios', {
    id: 'id',
    clinica_id: { type: 'integer', notNull: true, references: 'clinicas', onDelete: 'CASCADE' },
    lista_id: { type: 'integer', references: 'listas_precios', onDelete: 'CASCADE' },
    tipo: { type: 'varchar(12)', notNull: true, check: "tipo IN ('porcentaje','monto')" },
    valor: { type: 'numeric(14,2)', notNull: true },
    redondeo: { type: 'integer', notNull: true, default: 0 },
    tratamiento_ids: { type: 'integer[]', notNull: true },
    estado: { type: 'varchar(12)', notNull: true, default: 'aplicado', check: "estado IN ('programado','aplicado','deshecho','cancelado')" },
    aplicar_el: { type: 'date' },
    motivo: { type: 'varchar(200)' },
    creado_por: { type: 'integer', references: 'usuarios', onDelete: 'SET NULL' },
    creado_por_nombre: { type: 'varchar(150)' },
    creado_en: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    aplicado_en: { type: 'timestamptz' },
    deshecho_en: { type: 'timestamptz' },
  });
  pgm.createIndex('ajustes_precios', ['clinica_id', 'estado']);
  pgm.createTable('ajustes_precios_items', {
    id: 'id',
    ajuste_id: { type: 'integer', notNull: true, references: 'ajustes_precios', onDelete: 'CASCADE' },
    tratamiento_id: { type: 'integer', notNull: true, references: 'tratamientos', onDelete: 'CASCADE' },
    antes: { type: 'numeric(14,2)' },
    despues: { type: 'numeric(14,2)', notNull: true },
  });
  pgm.createIndex('ajustes_precios_items', 'ajuste_id');
};
exports.down = (pgm) => { pgm.dropTable('ajustes_precios_items'); pgm.dropTable('ajustes_precios'); };
