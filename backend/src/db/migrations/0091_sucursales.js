/* Sucursales de UNA misma clínica (no son clientes distintos de DOVA). Sin filas en «sedes» todo queda en NULL y funciona igual que antes.
   Comparten: pacientes, historia, precios, usuarios. Tiene cada una: sillones, turnos, caja y stock.
   La sucursal de un turno la decide un disparador (sillón → profesional ese día → principal), así vale para cualquier camino que cree turnos. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE sedes (id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, nombre varchar(80) NOT NULL, direccion varchar(200), telefono varchar(40),
      principal boolean NOT NULL DEFAULT false, activa boolean NOT NULL DEFAULT true, creado_en timestamptz NOT NULL DEFAULT now());
    CREATE UNIQUE INDEX sedes_nombre ON sedes (clinica_id, lower(nombre)); CREATE UNIQUE INDEX sedes_principal ON sedes (clinica_id) WHERE principal;
    CREATE TABLE usuario_sedes (usuario_id int NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, sede_id int NOT NULL REFERENCES sedes(id) ON DELETE CASCADE, PRIMARY KEY (usuario_id, sede_id));
    CREATE INDEX usuario_sedes_sede ON usuario_sedes (sede_id);
    ALTER TABLE sillones ADD COLUMN sede_id int REFERENCES sedes(id); ALTER TABLE turnos ADD COLUMN sede_id int REFERENCES sedes(id); ALTER TABLE caja_aperturas ADD COLUMN sede_id int REFERENCES sedes(id);
    ALTER TABLE pagos ADD COLUMN sede_id int REFERENCES sedes(id); ALTER TABLE insumo_lotes ADD COLUMN sede_id int REFERENCES sedes(id); ALTER TABLE movimientos_inventario ADD COLUMN sede_id int REFERENCES sedes(id);
    ALTER TABLE ordenes_compra ADD COLUMN sede_id int REFERENCES sedes(id); ALTER TABLE odontologos ADD COLUMN sede_id int REFERENCES sedes(id), ADD COLUMN sedes_dias jsonb NOT NULL DEFAULT '{}';
    CREATE INDEX turnos_sede ON turnos (sede_id, fecha) WHERE sede_id IS NOT NULL; CREATE INDEX pagos_sede ON pagos (sede_id, fecha) WHERE sede_id IS NOT NULL;
    DROP INDEX caja_una_abierta_por_clinica; CREATE UNIQUE INDEX caja_una_abierta_por_sede ON caja_aperturas (clinica_id, COALESCE(sede_id,0)) WHERE estado='abierta';

    CREATE FUNCTION dova_sede_dia(p_odontologo int, p_fecha date) RETURNS int LANGUAGE sql STABLE AS $f$
      SELECT COALESCE((SELECT s.id FROM sedes s WHERE s.id = COALESCE((o.sedes_dias->>(extract(dow FROM p_fecha)::int)::text)::int, o.sede_id) AND s.clinica_id=o.clinica_id AND s.activa),
                      (SELECT s.id FROM sedes s WHERE s.clinica_id=o.clinica_id AND s.principal)) FROM odontologos o WHERE o.id=p_odontologo $f$;
    CREATE FUNCTION dova_stock(p_insumo int, p_total numeric, p_sede int) RETURNS numeric LANGUAGE sql STABLE AS $f$
      SELECT CASE WHEN p_sede IS NULL THEN p_total ELSE (SELECT COALESCE(sum(l.cantidad_actual),0) FROM insumo_lotes l WHERE l.insumo_id=p_insumo AND l.sede_id=p_sede) END $f$;
    CREATE FUNCTION dova_lugar(p_sede int) RETURNS text LANGUAGE sql STABLE AS $f$ SELECT nombre || COALESCE(', ' || NULLIF(direccion,''), '') FROM sedes WHERE id=p_sede $f$;
    CREATE FUNCTION dova_turno_sede() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM sedes WHERE clinica_id=NEW.clinica_id) THEN RETURN NEW; END IF;
      IF NEW.sillon_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.sillon_id IS DISTINCT FROM OLD.sillon_id) THEN
        NEW.sede_id := COALESCE((SELECT sede_id FROM sillones WHERE id=NEW.sillon_id), NEW.sede_id, dova_sede_dia(NEW.odontologo_id, NEW.fecha));
      ELSIF NEW.sede_id IS NULL OR (TG_OP='UPDATE' AND NEW.sede_id IS NOT DISTINCT FROM OLD.sede_id AND NEW.sillon_id IS NULL AND (NEW.odontologo_id <> OLD.odontologo_id OR NEW.fecha <> OLD.fecha)) THEN
        NEW.sede_id := dova_sede_dia(NEW.odontologo_id, NEW.fecha);
      END IF;
      RETURN NEW;
    END $f$;
    CREATE TRIGGER dova_turno_sede BEFORE INSERT OR UPDATE OF odontologo_id, fecha, sillon_id, sede_id ON turnos FOR EACH ROW EXECUTE FUNCTION dova_turno_sede();
  `);
};
exports.down = () => { throw new Error('Volver atrás perdería a qué sucursal corresponde cada turno, caja y stock. Restaurá una copia.'); };
