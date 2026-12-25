/* Automatizaciones: reglas de cada clínica (cuándo → solo si → hacer) y el historial de lo que hizo cada una.
   La clave única por regla hace que un mismo hecho nunca dispare dos veces la misma acción. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE automatizaciones (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, nombre varchar(120) NOT NULL,
      activador varchar(40) NOT NULL, dias int NOT NULL DEFAULT 0 CHECK (dias BETWEEN 0 AND 730), condiciones jsonb NOT NULL DEFAULT '[]',
      accion varchar(20) NOT NULL CHECK (accion IN ('tarea','aviso','correo')), parametros jsonb NOT NULL DEFAULT '{}', horario jsonb NOT NULL DEFAULT '{}',
      activa boolean NOT NULL DEFAULT false, desde timestamptz NOT NULL DEFAULT now(), frenada varchar(200), eliminada_en timestamptz,
      creado_por int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX automatizaciones_clinica ON automatizaciones (clinica_id) WHERE eliminada_en IS NULL;
    CREATE TABLE automatizacion_ejecuciones (
      id bigserial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, automatizacion_id int NOT NULL REFERENCES automatizaciones(id) ON DELETE CASCADE,
      clave varchar(80) NOT NULL, paciente_id int REFERENCES pacientes(id) ON DELETE CASCADE, datos jsonb NOT NULL DEFAULT '{}',
      estado varchar(12) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','en_curso','hecha','omitida','fallida')), intentos int NOT NULL DEFAULT 0, proximo_intento timestamptz NOT NULL DEFAULT now(),
      resultado varchar(300), creado_en timestamptz NOT NULL DEFAULT now(), terminado_en timestamptz, UNIQUE (automatizacion_id, clave));
    CREATE INDEX automatizacion_ej_pendientes ON automatizacion_ejecuciones (proximo_intento) WHERE estado IN ('pendiente','en_curso');
    CREATE INDEX automatizacion_ej_historial ON automatizacion_ejecuciones (clinica_id, id DESC);
    CREATE INDEX automatizacion_ej_paciente ON automatizacion_ejecuciones (paciente_id);
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE automatizacion_ejecuciones; DROP TABLE automatizaciones;'); };
