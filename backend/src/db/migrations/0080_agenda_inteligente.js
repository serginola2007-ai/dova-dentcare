/* Agenda: ajustes de las sugerencias de horario y del aviso de posibles faltas. NULL = los valores por defecto
   (modules/agenda/agenda.inteligente.js → POR_DEFECTO). */
exports.up = (pgm) => { pgm.sql('ALTER TABLE clinicas ADD COLUMN agenda_inteligente jsonb'); };
exports.down = (pgm) => { pgm.sql('ALTER TABLE clinicas DROP COLUMN agenda_inteligente'); };
