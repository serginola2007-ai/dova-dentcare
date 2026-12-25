/* Conciliación bancaria: extractos cargados desde el archivo del banco y a qué cobro (o compra) corresponde cada movimiento.
   - Un cobro o una compra se usa una sola vez: lo asegura la base.
   - `huella` + `repeticion`: el mismo extracto cargado dos veces no duplica movimientos, y dos transferencias iguales del mismo día sí se conservan. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE extractos_bancarios (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, cuenta varchar(80) NOT NULL, archivo varchar(160),
      desde date, hasta date, creado_por int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX extractos_bancarios_clinica ON extractos_bancarios (clinica_id, creado_en DESC);
    CREATE TABLE extracto_movimientos (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, extracto_id int NOT NULL REFERENCES extractos_bancarios(id) ON DELETE CASCADE,
      cuenta varchar(80) NOT NULL, fecha date NOT NULL, descripcion varchar(300) NOT NULL DEFAULT '', referencia varchar(80), importe numeric(14,2) NOT NULL CHECK (importe <> 0),
      huella char(64) NOT NULL, repeticion int NOT NULL DEFAULT 1,
      estado varchar(15) NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','conciliado','aparte')), nota varchar(300),
      resuelto_por int REFERENCES usuarios(id) ON DELETE SET NULL, resuelto_en timestamptz,
      UNIQUE (clinica_id, huella, repeticion));
    CREATE INDEX extracto_movimientos_estado ON extracto_movimientos (clinica_id, estado, fecha);
    CREATE INDEX extracto_movimientos_extracto ON extracto_movimientos (extracto_id);
    CREATE TABLE conciliacion_vinculos (
      id serial PRIMARY KEY, movimiento_id int NOT NULL REFERENCES extracto_movimientos(id) ON DELETE CASCADE,
      pago_id int UNIQUE REFERENCES pagos(id) ON DELETE CASCADE, compra_id int UNIQUE REFERENCES compras(id) ON DELETE CASCADE,
      CHECK ((pago_id IS NULL) <> (compra_id IS NULL)));
    CREATE INDEX conciliacion_vinculos_movimiento ON conciliacion_vinculos (movimiento_id);
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TABLE conciliacion_vinculos; DROP TABLE extracto_movimientos; DROP TABLE extractos_bancarios;'); };
