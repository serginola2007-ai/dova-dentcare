/* Cómo sigue el paciente después de un tratamiento:
   - tratamientos.seguimiento_dias: a cuántos días se le pregunta (p. ej. 1, 3 y 7). Vacío = no se pregunta.
   - postratamientos: uno por turno atendido; se cierra a mano o solo, cuando todo respondió bien.
   - postratamiento_controles: cada pregunta, con todo lo que respondió (si vuelve a avisar, se agrega). */
exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE tratamientos ADD COLUMN seguimiento_dias int[] NOT NULL DEFAULT '{}' CHECK (cardinality(seguimiento_dias) <= 6);
    ALTER TABLE clinicas ADD COLUMN postratamiento_auto boolean NOT NULL DEFAULT false;
    CREATE TABLE postratamientos (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, paciente_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      turno_id int UNIQUE REFERENCES turnos(id) ON DELETE CASCADE, tratamiento_id int REFERENCES tratamientos(id) ON DELETE SET NULL, tratamiento varchar(200) NOT NULL,
      odontologo_id int REFERENCES odontologos(id) ON DELETE SET NULL, inicio date NOT NULL, creado_en timestamptz NOT NULL DEFAULT now(),
      cerrado_en timestamptz, cerrado_por int REFERENCES usuarios(id) ON DELETE SET NULL, cierre varchar(500));
    CREATE INDEX postratamientos_clinica ON postratamientos (clinica_id, inicio DESC) WHERE cerrado_en IS NULL;
    CREATE INDEX postratamientos_paciente ON postratamientos (paciente_id);
    CREATE TABLE postratamiento_controles (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, postratamiento_id int NOT NULL REFERENCES postratamientos(id) ON DELETE CASCADE,
      dia int NOT NULL, fecha date NOT NULL, enviado_en timestamptz, respuestas jsonb NOT NULL DEFAULT '[]', nivel varchar(10) CHECK (nivel IN ('bien','atencion','urgente')), respondido_en timestamptz,
      visto_en timestamptz, visto_por int REFERENCES usuarios(id) ON DELETE SET NULL, nota varchar(500), UNIQUE (postratamiento_id, dia));
    CREATE INDEX postratamiento_controles_fecha ON postratamiento_controles (clinica_id, fecha);
    CREATE TRIGGER dova_tiempo_real AFTER INSERT OR UPDATE OR DELETE ON postratamiento_controles FOR EACH ROW EXECUTE FUNCTION dova_avisar_cambio();
    ALTER TABLE avisos_envios DROP CONSTRAINT IF EXISTS avisos_envios_tipo_check, ADD CONSTRAINT avisos_envios_tipo_check CHECK (tipo IN ('oferta','control','encuesta','indicaciones','postratamiento'));
  `);
};
exports.down = (pgm) => {
  pgm.sql(`DROP TABLE postratamiento_controles; DROP TABLE postratamientos; ALTER TABLE clinicas DROP COLUMN postratamiento_auto; ALTER TABLE tratamientos DROP COLUMN seguimiento_dias;
    DELETE FROM avisos_envios WHERE tipo='postratamiento'; ALTER TABLE avisos_envios DROP CONSTRAINT avisos_envios_tipo_check, ADD CONSTRAINT avisos_envios_tipo_check CHECK (tipo IN ('oferta','control','encuesta','indicaciones'));`);
};
