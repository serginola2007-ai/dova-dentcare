/* Criterios con los que cada clínica ordena la lista de espera cuando se libera un turno. Vacío = los de siempre (prioridad y antigüedad). */
exports.up = (pgm) => { pgm.sql("ALTER TABLE clinicas ADD COLUMN lista_espera_criterios jsonb NOT NULL DEFAULT '{}'"); };
exports.down = (pgm) => { pgm.sql('ALTER TABLE clinicas DROP COLUMN lista_espera_criterios'); };
