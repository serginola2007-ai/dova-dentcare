/* Centro de privacidad:
   - privacidad_solicitudes: lo que pide una persona sobre sus datos, con su plazo (30 días, el que promete el aviso de la página) y la respuesta.
   - ficha_accesos: quién abrió la ficha de cada paciente, una fila por persona y día.
   - clinicas.interesados_borrar_meses: borrar solos los interesados que no siguieron (NULL = no se borran). */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE privacidad_solicitudes (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, paciente_id int REFERENCES pacientes(id) ON DELETE SET NULL, nombre varchar(200) NOT NULL, contacto varchar(150),
      tipo varchar(15) NOT NULL CHECK (tipo IN ('copia','correccion','eliminacion','mensajes','otro')), detalle varchar(1000), origen varchar(10) NOT NULL DEFAULT 'clinica' CHECK (origen IN ('portal','clinica')),
      estado varchar(12) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','resuelta','rechazada')), vence date NOT NULL, respuesta varchar(1000), avisada_en timestamptz,
      creado_por int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now(), resuelta_por int REFERENCES usuarios(id) ON DELETE SET NULL, resuelta_en timestamptz);
    CREATE INDEX privacidad_solicitudes_clinica ON privacidad_solicitudes (clinica_id, estado, vence);
    CREATE INDEX privacidad_solicitudes_paciente ON privacidad_solicitudes (paciente_id);
    CREATE TABLE ficha_accesos (
      clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, paciente_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE, usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
      dia date NOT NULL, veces int NOT NULL DEFAULT 1, primero timestamptz NOT NULL DEFAULT now(), ultimo timestamptz NOT NULL DEFAULT now(), soporte boolean NOT NULL DEFAULT false, PRIMARY KEY (paciente_id, usuario_id, dia, soporte));
    CREATE INDEX ficha_accesos_clinica ON ficha_accesos (clinica_id, dia DESC);
    ALTER TABLE clinicas ADD COLUMN interesados_borrar_meses smallint CHECK (interesados_borrar_meses BETWEEN 1 AND 60);
  `);
};
exports.down = (pgm) => { pgm.sql('ALTER TABLE clinicas DROP COLUMN interesados_borrar_meses; DROP TABLE ficha_accesos; DROP TABLE privacidad_solicitudes;'); };
