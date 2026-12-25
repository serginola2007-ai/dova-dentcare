/* Personas interesadas que todavía no son pacientes: de dónde llegaron, en qué quedaron y qué toca hacer.
   No es una ficha clínica: al hacerse paciente se crea (o se vincula) su ficha y queda el origen. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE interesados (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, nombre varchar(200) NOT NULL, telefono varchar(40), email varchar(150),
      origen varchar(40) NOT NULL DEFAULT 'otro', interes varchar(200), tratamiento_id int REFERENCES tratamientos(id) ON DELETE SET NULL,
      etapa varchar(12) NOT NULL DEFAULT 'nuevo' CHECK (etapa IN ('nuevo','contactado','decidiendo','paciente','perdido')), motivo_perdido varchar(200),
      responsable_id int REFERENCES usuarios(id) ON DELETE SET NULL, proxima_fecha date, proxima_accion varchar(200), avisado_en timestamptz,
      paciente_id int REFERENCES pacientes(id) ON DELETE SET NULL, solicitud_id int UNIQUE REFERENCES web_solicitudes(id) ON DELETE SET NULL, conversacion_id int REFERENCES wa_conversaciones(id) ON DELETE SET NULL,
      creado_por int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now(), etapa_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX interesados_clinica ON interesados (clinica_id, etapa, creado_en DESC);
    CREATE INDEX interesados_proxima ON interesados (proxima_fecha) WHERE etapa IN ('nuevo','contactado','decidiendo');
    CREATE TABLE interesado_actividad (
      id serial PRIMARY KEY, interesado_id int NOT NULL REFERENCES interesados(id) ON DELETE CASCADE, tipo varchar(20) NOT NULL DEFAULT 'nota', texto varchar(1000) NOT NULL,
      usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX interesado_actividad_int ON interesado_actividad (interesado_id, creado_en);
    CREATE TRIGGER dova_tiempo_real AFTER INSERT OR UPDATE OR DELETE ON interesados FOR EACH ROW EXECUTE FUNCTION dova_avisar_cambio();
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE interesado_actividad; DROP TABLE interesados;'); };
