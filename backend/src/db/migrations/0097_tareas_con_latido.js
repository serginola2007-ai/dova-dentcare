/* Tareas automáticas con dueño y latido: el servidor que la corre avisa cada minuto que sigue vivo. Antes, una tarea
   de más de 30 minutos se daba por caída y otro servidor la empezaba también. */
exports.up = (pgm) => { pgm.sql('ALTER TABLE tareas_ejecuciones ADD COLUMN latido timestamptz, ADD COLUMN dueno varchar(24)'); };
exports.down = (pgm) => { pgm.sql('ALTER TABLE tareas_ejecuciones DROP COLUMN latido, DROP COLUMN dueno'); };
