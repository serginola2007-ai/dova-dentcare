/* Presupuesto que el paciente responde ítem por ítem:
   - presupuesto_items.alternativa: ítems con el mismo número son opciones entre sí (se elige una; la primera es la recomendada
     y es la que suma en el total hasta que se elija).
   - presupuestos.version y presupuesto_versiones: cada cambio y cada respuesta guarda una foto completa (no se modifica).
   - presupuestos.imagenes: fotos y estudios de su ficha que la clínica decide mostrarle.
   - clinicas.financiacion: qué cuotas se le muestran como simulación. */
exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE presupuesto_items ADD COLUMN alternativa smallint CHECK (alternativa BETWEEN 1 AND 20);
    ALTER TABLE presupuestos ADD COLUMN version int NOT NULL DEFAULT 1, ADD COLUMN imagenes jsonb NOT NULL DEFAULT '[]';
    ALTER TABLE clinicas ADD COLUMN financiacion jsonb NOT NULL DEFAULT '{"activa":false,"cuotas":[3,6,12],"entrega":0}';
    CREATE TABLE presupuesto_versiones (
      id serial PRIMARY KEY,
      presupuesto_id int NOT NULL REFERENCES presupuestos(id) ON DELETE CASCADE,
      version int NOT NULL,
      motivo varchar(20) NOT NULL CHECK (motivo IN ('creado','editado','aceptado','rechazado')),
      contenido jsonb NOT NULL,
      quien varchar(150) NOT NULL,
      por_paciente boolean NOT NULL DEFAULT false,
      ip varchar(64),
      creado_en timestamptz NOT NULL DEFAULT now(),
      UNIQUE (presupuesto_id, version));
  `);
};
exports.down = (pgm) => {
  pgm.sql(`DROP TABLE presupuesto_versiones; ALTER TABLE clinicas DROP COLUMN financiacion;
    ALTER TABLE presupuestos DROP COLUMN version, DROP COLUMN imagenes; ALTER TABLE presupuesto_items DROP COLUMN alternativa;`);
};
