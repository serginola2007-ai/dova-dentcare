/* Bandeja de WhatsApp (API oficial de Meta): conversaciones y mensajes de cada clínica.
   - wa_mensajes.proveedor_id único: Meta repite los avisos; el mismo mensaje no se procesa dos veces.
   - Índices por los últimos 9 dígitos del teléfono: reconocer al paciente sin recorrer toda la tabla. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE wa_conversaciones (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, telefono varchar(20) NOT NULL, numero_id varchar(40),
      nombre_perfil varchar(120), paciente_id int REFERENCES pacientes(id) ON DELETE SET NULL, asignado_a int REFERENCES usuarios(id) ON DELETE SET NULL,
      estado varchar(12) NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','pendiente','cerrada')), categoria varchar(20) NOT NULL DEFAULT 'otro' CHECK (categoria IN ('turno','pago','presupuesto','urgencia','reclamo','precio','otro')),
      no_leidos int NOT NULL DEFAULT 0, ultimo_texto varchar(200), ultimo_en timestamptz NOT NULL DEFAULT now(), ultimo_entrante_en timestamptz, ultimo_saliente_en timestamptz,
      espera_desde timestamptz, avisada_en timestamptz, auto_en timestamptz, creado_en timestamptz NOT NULL DEFAULT now(), UNIQUE (clinica_id, telefono));
    CREATE INDEX wa_conversaciones_orden ON wa_conversaciones (clinica_id, ultimo_en DESC);
    CREATE INDEX wa_conversaciones_espera ON wa_conversaciones (espera_desde) WHERE espera_desde IS NOT NULL;
    CREATE INDEX wa_conversaciones_paciente ON wa_conversaciones (paciente_id);
    CREATE TABLE wa_mensajes (
      id bigserial PRIMARY KEY, conversacion_id int NOT NULL REFERENCES wa_conversaciones(id) ON DELETE CASCADE, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE,
      direccion varchar(8) NOT NULL CHECK (direccion IN ('entrante','saliente')), tipo varchar(20) NOT NULL DEFAULT 'text', texto varchar(4096), media_id varchar(100), media_mime varchar(100), media_nombre varchar(200),
      proveedor_id varchar(120) UNIQUE, estado varchar(12) NOT NULL DEFAULT 'enviado', error varchar(300), usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL, automatico boolean NOT NULL DEFAULT false, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX wa_mensajes_conversacion ON wa_mensajes (conversacion_id, id);
    ALTER TABLE clinicas ADD COLUMN wa_bandeja jsonb NOT NULL DEFAULT '{"avisarMin":60,"auto":false,"texto":""}';
    CREATE INDEX pacientes_tel9_wa ON pacientes (clinica_id, right(regexp_replace(COALESCE(whatsapp,''),'\\D','','g'),9));
    CREATE INDEX pacientes_tel9 ON pacientes (clinica_id, right(regexp_replace(COALESCE(telefono,''),'\\D','','g'),9));
    CREATE TRIGGER dova_tiempo_real AFTER INSERT OR UPDATE OR DELETE ON wa_conversaciones FOR EACH ROW EXECUTE FUNCTION dova_avisar_cambio();
  `);
};
exports.down = (pgm) => {
  pgm.sql(`DROP INDEX pacientes_tel9; DROP INDEX pacientes_tel9_wa; ALTER TABLE clinicas DROP COLUMN wa_bandeja; DROP TABLE wa_mensajes; DROP TABLE wa_conversaciones;`);
};
