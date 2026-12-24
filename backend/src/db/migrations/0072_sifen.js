/* Factura electrónica (SIFEN / e-Kuatia) por clínica.
   - Configuración del emisor que pide el Manual Técnico v150: tipo de contribuyente, régimen,
     actividad económica, dirección con departamento/distrito/ciudad, inicio del timbrado.
   - Secretos cifrados con utils/secretos.js (AES-256-GCM): CSC, certificado .p12 y su clave.
     Nunca se devuelven al navegador.
   - Cada factura electrónica guarda su CDC, XML firmado, QR, estado, intentos y el último error.
   Mientras la clínica no la active (modo_emision='electronico'), DOVA sigue emitiendo
   comprobantes internos como hasta ahora. */
exports.up = (pgm) => {
  pgm.addColumns('facturacion_config', {
    timbrado_inicio: { type: 'date' },
    sifen_tipo_contribuyente: { type: 'smallint' },
    sifen_tipo_regimen: { type: 'smallint' },
    sifen_actividad_codigo: { type: 'varchar(10)' },
    sifen_numero_casa: { type: 'varchar(10)' },
    sifen_departamento: { type: 'integer' },
    sifen_distrito: { type: 'integer' },
    sifen_ciudad: { type: 'integer' },
    sifen_csc: { type: 'text' },
    sifen_certificado: { type: 'text' },
    sifen_certificado_clave: { type: 'text' },
    sifen_cert_titular: { type: 'varchar(250)' },
    sifen_cert_vence: { type: 'date' },
    sifen_activado_en: { type: 'timestamptz' },
  });
  pgm.addConstraint('facturacion_config', 'fac_config_sifen_ambiente_check', "CHECK (sifen_ambiente IN ('test','prod'))");
  pgm.addColumns('facturas', {
    sifen_qr: { type: 'text' },
    sifen_intentos: { type: 'integer', notNull: true, default: 0 },
    sifen_error: { type: 'text' },
    sifen_evento: { type: 'jsonb' },
  });
  pgm.createIndex('facturas', ['sifen_estado'], { where: "sifen_estado IN ('pendiente','enviado')" });
};
exports.down = (pgm) => {
  pgm.dropIndex('facturas', ['sifen_estado']);
  pgm.dropColumns('facturas', ['sifen_qr', 'sifen_intentos', 'sifen_error', 'sifen_evento']);
  pgm.dropConstraint('facturacion_config', 'fac_config_sifen_ambiente_check');
  pgm.dropColumns('facturacion_config', ['timbrado_inicio', 'sifen_tipo_contribuyente', 'sifen_tipo_regimen', 'sifen_actividad_codigo', 'sifen_numero_casa',
    'sifen_departamento', 'sifen_distrito', 'sifen_ciudad', 'sifen_csc', 'sifen_certificado', 'sifen_certificado_clave', 'sifen_cert_titular', 'sifen_cert_vence', 'sifen_activado_en']);
};
