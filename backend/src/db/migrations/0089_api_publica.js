/* API para integraciones: claves de cada clínica (solo se guarda su huella) y registro de pedidos (sin cuerpos ni datos personales). */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE api_claves (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, nombre varchar(80) NOT NULL, prefijo varchar(12) NOT NULL UNIQUE, hash varchar(64) NOT NULL,
      permisos text[] NOT NULL, por_minuto int NOT NULL DEFAULT 60 CHECK (por_minuto BETWEEN 1 AND 600), vence_en date, revocada_en timestamptz, ultimo_uso timestamptz,
      creado_por int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX api_claves_clinica ON api_claves (clinica_id);
    CREATE TABLE api_registros (
      id bigserial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, clave_id int NOT NULL REFERENCES api_claves(id) ON DELETE CASCADE,
      metodo varchar(8) NOT NULL, ruta varchar(80) NOT NULL, estado int NOT NULL, ms int NOT NULL, ip varchar(60), creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX api_registros_clinica ON api_registros (clinica_id, id DESC);
    CREATE INDEX api_registros_fecha ON api_registros (creado_en);
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE api_registros; DROP TABLE api_claves;'); };
