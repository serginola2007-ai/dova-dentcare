/* Unir dos fichas de la misma persona (modules/pacientes/pacientes.unir.js). No se borra nada: la ficha que se une queda dada de baja
   y apunta a la otra (`unida_a`). `pacientes_uniones.datos` guarda qué registros se movieron, para poder deshacer.
   Un consentimiento firmado no cambia: solo se permite pasarlo de ficha al unir, y conserva con qué ficha se firmó
   (`paciente_firma_id`) para que su huella siga siendo válida. */
exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE pacientes ADD COLUMN IF NOT EXISTS unida_a int REFERENCES pacientes(id) ON DELETE SET NULL;
    CREATE TABLE pacientes_uniones (
      id serial PRIMARY KEY,
      clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
      principal_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      unida_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      datos jsonb NOT NULL DEFAULT '{}',
      usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL,
      usuario_nombre varchar(200),
      creado_en timestamptz NOT NULL DEFAULT now(),
      deshecha_en timestamptz,
      deshecha_por varchar(200)
    );
    CREATE INDEX pacientes_uniones_clinica ON pacientes_uniones (clinica_id, id DESC);
    CREATE UNIQUE INDEX pacientes_uniones_vigente ON pacientes_uniones (unida_id) WHERE deshecha_en IS NULL;
    CREATE TABLE pacientes_distintos (
      clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
      menor_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      mayor_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL,
      creado_en timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (menor_id, mayor_id), CHECK (menor_id < mayor_id)
    );
    ALTER TABLE consentimientos ADD COLUMN IF NOT EXISTS paciente_firma_id int;
    CREATE OR REPLACE FUNCTION dova_consentimiento_inmutable() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE uniendo boolean := COALESCE(current_setting('dova.uniendo_fichas', true), '') = 'on' -- sin COALESCE daría NULL y dejaría pasar el cambio
      AND COALESCE(NEW.paciente_firma_id, 0) = COALESCE(OLD.paciente_firma_id, OLD.paciente_id);
    BEGIN
      IF OLD.estado = 'firmado' THEN
        IF NEW.texto IS DISTINCT FROM OLD.texto OR NEW.procedimiento IS DISTINCT FROM OLD.procedimiento
           OR NEW.firma_paciente IS DISTINCT FROM OLD.firma_paciente OR NEW.firma_odontologo IS DISTINCT FROM OLD.firma_odontologo
           OR ((NEW.paciente_id IS DISTINCT FROM OLD.paciente_id OR NEW.paciente_firma_id IS DISTINCT FROM OLD.paciente_firma_id) AND NOT uniendo)
           OR NEW.firmado_en IS DISTINCT FROM OLD.firmado_en
           OR NEW.firmante_nombre IS DISTINCT FROM OLD.firmante_nombre OR NEW.firmante_documento IS DISTINCT FROM OLD.firmante_documento
           OR NEW.hash_documento IS DISTINCT FROM OLD.hash_documento
           OR (NEW.estado <> OLD.estado AND NEW.estado <> 'anulado') THEN
          RAISE EXCEPTION 'Un consentimiento firmado no se puede modificar (solo anular)' USING ERRCODE = '23514';
        END IF;
      END IF;
      IF OLD.estado = 'anulado' AND NEW.estado <> 'anulado' THEN
        RAISE EXCEPTION 'Un consentimiento anulado no vuelve atrás' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END $f$;
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE IF EXISTS pacientes_distintos; DROP TABLE IF EXISTS pacientes_uniones; ALTER TABLE pacientes DROP COLUMN IF EXISTS unida_a;'); };
