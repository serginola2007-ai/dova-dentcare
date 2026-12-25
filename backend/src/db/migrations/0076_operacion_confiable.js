/* Base para operar con confianza y con más de un servidor:
   - operaciones_unicas: respuesta de cada guardado durante 15 minutos. Antes vivía en la memoria del servidor
     y se perdía al reiniciarse (cada actualización): un reintento justo ahí podía cobrar dos veces. UNLOGGED:
     es descartable, no entra en las copias con datos.
   - tareas_ejecuciones: última corrida de cada proceso automático, para que un fallo no quede oculto.
   - copias_seguridad: resultado de cada copia y prueba de restauración (lo informa GitHub Actions).
   - recordatorios_envios.intentos / reintentar: reintento automático de lo que WhatsApp no llegó a aceptar. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE UNLOGGED TABLE operaciones_unicas (
      clave text PRIMARY KEY, instancia text NOT NULL, estado int, cuerpo text, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX operaciones_unicas_creado ON operaciones_unicas (creado_en);
    CREATE TABLE tareas_ejecuciones (
      nombre varchar(60) PRIMARY KEY, inicio timestamptz NOT NULL, fin timestamptz, ok boolean, duracion_ms int,
      fallos_seguidos int NOT NULL DEFAULT 0, error varchar(300), resultado jsonb, ultimo_ok timestamptz);
    CREATE TABLE copias_seguridad (
      id serial PRIMARY KEY, fecha timestamptz NOT NULL DEFAULT now(), ok boolean NOT NULL, restauracion_ok boolean,
      bytes bigint, tablas int, pacientes int, turnos int, huella varchar(64), detalle varchar(300));
    CREATE INDEX copias_seguridad_fecha ON copias_seguridad (fecha DESC);
    ALTER TABLE recordatorios_envios ADD COLUMN intentos int NOT NULL DEFAULT 1, ADD COLUMN reintentar boolean NOT NULL DEFAULT false;
  `);
};
exports.down = (pgm) => {
  pgm.sql(`ALTER TABLE recordatorios_envios DROP COLUMN intentos, DROP COLUMN reintentar;
    DROP TABLE copias_seguridad; DROP TABLE tareas_ejecuciones; DROP TABLE operaciones_unicas;`);
};
