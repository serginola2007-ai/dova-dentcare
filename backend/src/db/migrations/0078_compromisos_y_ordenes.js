/* - compromisos_pago: lo que un paciente prometió pagar y cuándo. El cumplimiento NO se guarda: se calcula con los cobros
     (así anular un cobro lo corrige solo). Uno vigente por paciente.
   - Órdenes de compra: solicitud → aprobación → pedido → recepción (total o parcial, con diferencias) → stock.
   - insumos.dias_reposicion: cuánto tarda en llegar, para saber cuándo pedir. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE compromisos_pago (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, paciente_id int NOT NULL REFERENCES pacientes(id) ON DELETE CASCADE,
      monto numeric(14,2) NOT NULL CHECK (monto > 0), fecha date NOT NULL, nota varchar(300),
      responsable_id int REFERENCES usuarios(id) ON DELETE SET NULL, creado_por int REFERENCES usuarios(id) ON DELETE SET NULL,
      creado_en timestamptz NOT NULL DEFAULT now(), cancelado_en timestamptz, cancelado_motivo varchar(200), avisado_en timestamptz);
    CREATE INDEX compromisos_pago_paciente ON compromisos_pago (paciente_id, creado_en);
    CREATE INDEX compromisos_pago_clinica ON compromisos_pago (clinica_id, fecha) WHERE cancelado_en IS NULL;
    ALTER TABLE cobranza_envios DROP CONSTRAINT cobranza_envios_tipo_check, ADD CONSTRAINT cobranza_envios_tipo_check CHECK (tipo IN ('cuota','presupuesto','atencion','compromiso'));
    CREATE INDEX IF NOT EXISTS pagos_paciente_fecha ON pagos (paciente_id, fecha);
    ALTER TABLE insumos ADD COLUMN dias_reposicion int NOT NULL DEFAULT 7 CHECK (dias_reposicion BETWEEN 0 AND 365);
    CREATE TABLE ordenes_compra (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, numero int NOT NULL, proveedor_id int REFERENCES proveedores(id),
      estado varchar(20) NOT NULL DEFAULT 'solicitada' CHECK (estado IN ('solicitada','aprobada','rechazada','recibida_parcial','recibida','cancelada')),
      nota varchar(500), motivo varchar(300),
      solicitada_por int REFERENCES usuarios(id) ON DELETE SET NULL, solicitada_en timestamptz NOT NULL DEFAULT now(),
      resuelta_por int REFERENCES usuarios(id) ON DELETE SET NULL, resuelta_en timestamptz, entrega_prevista date, cerrada_en timestamptz,
      UNIQUE (clinica_id, numero));
    CREATE TABLE orden_compra_items (
      id serial PRIMARY KEY, orden_id int NOT NULL REFERENCES ordenes_compra(id) ON DELETE CASCADE, insumo_id int NOT NULL REFERENCES insumos(id),
      cantidad numeric(12,2) NOT NULL CHECK (cantidad > 0), precio_unitario numeric(14,2) NOT NULL DEFAULT 0 CHECK (precio_unitario >= 0),
      recibido numeric(12,2) NOT NULL DEFAULT 0, UNIQUE (orden_id, insumo_id));
    CREATE INDEX orden_compra_items_insumo ON orden_compra_items (insumo_id);
    CREATE TABLE orden_recepciones (
      id serial PRIMARY KEY, orden_id int NOT NULL REFERENCES ordenes_compra(id) ON DELETE CASCADE, compra_id int REFERENCES compras(id) ON DELETE SET NULL,
      items jsonb NOT NULL, nota varchar(500), usuario_id int REFERENCES usuarios(id) ON DELETE SET NULL, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE INDEX orden_recepciones_orden ON orden_recepciones (orden_id);
  `);
};
exports.down = (pgm) => {
  pgm.sql(`DROP TABLE orden_recepciones; DROP TABLE orden_compra_items; DROP TABLE ordenes_compra; ALTER TABLE insumos DROP COLUMN dias_reposicion;
    DROP INDEX IF EXISTS pagos_paciente_fecha; DROP TABLE compromisos_pago; DELETE FROM cobranza_envios WHERE tipo='compromiso';
    ALTER TABLE cobranza_envios DROP CONSTRAINT cobranza_envios_tipo_check, ADD CONSTRAINT cobranza_envios_tipo_check CHECK (tipo IN ('cuota','presupuesto','atencion'));`);
};
