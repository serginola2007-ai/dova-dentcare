/* Dictado en la consulta: apagado por defecto. Queda quién lo autorizó y cuándo. */
exports.up = (pgm) => {
  pgm.sql(`ALTER TABLE clinicas ADD COLUMN dictado_modo varchar(10) NOT NULL DEFAULT 'no' CHECK (dictado_modo IN ('no','equipo','servicio')),
    ADD COLUMN dictado_autorizado_por varchar(150), ADD COLUMN dictado_autorizado_en timestamptz;`);
};
exports.down = (pgm) => { pgm.sql('ALTER TABLE clinicas DROP COLUMN dictado_modo, DROP COLUMN dictado_autorizado_por, DROP COLUMN dictado_autorizado_en;'); };
