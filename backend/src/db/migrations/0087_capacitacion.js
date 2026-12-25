/* Aprender DOVA: qué recorridos terminó cada persona. */
exports.up = (pgm) => {
  pgm.sql(`CREATE TABLE capacitacion_avance (usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, leccion varchar(40) NOT NULL, terminada_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (usuario_id, leccion))`);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE capacitacion_avance'); };
