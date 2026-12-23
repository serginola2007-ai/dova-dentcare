/* Credenciales de servicios externos POR CLÍNICA (las carga el dueño de DOVA desde el panel).
   Si una clínica no tiene las suyas, se usan las del servidor (variables de entorno), como antes.
   Los secretos (token de WhatsApp, clave privada de Pagopar) se guardan cifrados (utils/secretos.js). */
exports.up = (pgm) => {
  pgm.createTable('clinica_integraciones', {
    clinica_id: { type: 'integer', primaryKey: true, references: 'clinicas', onDelete: 'CASCADE' },
    wa_token_cifrado: { type: 'text' },
    wa_numero_id: { type: 'varchar(40)' },
    wa_idioma: { type: 'varchar(10)' },
    pp_publica: { type: 'varchar(200)' },
    pp_privada_cifrada: { type: 'text' },
    actualizado_en: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
    actualizado_por: { type: 'integer' },
  });
};

exports.down = (pgm) => { pgm.dropTable('clinica_integraciones'); };
