/* Nota de crédito electrónica (SIFEN, tipo de documento 5) asociada a una factura electrónica
   aprobada. Usa su propia serie (mismo timbrado, establecimiento y punto) y guarda su CDC,
   XML firmado, QR y estado igual que la factura. */
exports.up = (pgm) => {
  pgm.dropConstraint('facturacion_series', 'facturacion_series_tipo_check', { ifExists: true });
  pgm.addConstraint('facturacion_series', 'facturacion_series_tipo_check', "CHECK (tipo IN ('comprobante_interno','nota_credito_interna','factura_fiscal','nota_credito_fiscal'))");
  pgm.addColumns('notas_credito', {
    tipo: { type: 'varchar(30)', notNull: true, default: 'nota_credito_interna' },
    motivo_sifen: { type: 'smallint' },
    cdc: { type: 'varchar(44)' },
    sifen_estado: { type: 'varchar(20)', notNull: true, default: 'no_aplica' },
    sifen_xml: { type: 'text' },
    sifen_qr: { type: 'text' },
    sifen_respuesta: { type: 'jsonb' },
    sifen_error: { type: 'text' },
    sifen_intentos: { type: 'integer', notNull: true, default: 0 },
    sifen_enviado_en: { type: 'timestamptz' },
    sifen_evento: { type: 'jsonb' },
  });
  pgm.addConstraint('notas_credito', 'notas_credito_sifen_estado_check', "CHECK (sifen_estado IN ('no_aplica','pendiente','enviado','aprobado','rechazado','cancelado'))");
  pgm.createIndex('notas_credito', 'cdc', { unique: true, where: 'cdc IS NOT NULL' });
  pgm.createIndex('notas_credito', ['sifen_estado'], { where: "sifen_estado IN ('pendiente','enviado')" });
};
exports.down = (pgm) => {
  pgm.dropIndex('notas_credito', ['sifen_estado']);
  pgm.dropIndex('notas_credito', 'cdc');
  pgm.dropConstraint('notas_credito', 'notas_credito_sifen_estado_check');
  pgm.dropColumns('notas_credito', ['tipo', 'motivo_sifen', 'cdc', 'sifen_estado', 'sifen_xml', 'sifen_qr', 'sifen_respuesta', 'sifen_error', 'sifen_intentos', 'sifen_enviado_en', 'sifen_evento']);
  pgm.dropConstraint('facturacion_series', 'facturacion_series_tipo_check');
  pgm.addConstraint('facturacion_series', 'facturacion_series_tipo_check', "CHECK (tipo IN ('comprobante_interno','nota_credito_interna','factura_fiscal'))");
};
