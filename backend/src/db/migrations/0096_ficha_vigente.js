/* Lo que se guarda para una ficha que se acaba de unir a otra va a la ficha vigente, y un cobro, un plan o un cargo queda siempre en la
   ficha de lo que lo origina. Cubre lo que se estaba guardando en el mismo instante en que alguien unía o separaba (el FOR KEY SHARE
   espera a que termine). Solo mira las altas. */
const TABLAS = ['turnos', 'pagos', 'presupuestos', 'planes_pago', 'planes_tratamiento', 'ajustes_cuenta', 'facturas', 'historia_clinica', 'recetas', 'consentimientos', 'estudios',
  'fotos_clinicas', 'paciente_notas', 'evaluaciones_clinicas', 'signos_vitales', 'lista_espera', 'compromisos_pago', 'orto_casos'];
exports.up = (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION dova_ficha_vigente() RETURNS trigger LANGUAGE plpgsql AS $f$
    DECLARE destino int; madre int; n jsonb := to_jsonb(NEW);
    BEGIN
      IF NEW.paciente_id IS NULL THEN RETURN NEW; END IF;
      SELECT unida_a INTO destino FROM pacientes WHERE id = NEW.paciente_id FOR KEY SHARE;
      IF n->>'cuota_id' IS NOT NULL THEN SELECT pp.paciente_id INTO madre FROM cuotas c JOIN planes_pago pp ON pp.id = c.plan_pago_id WHERE c.id = (n->>'cuota_id')::int;
      ELSIF n->>'presupuesto_id' IS NOT NULL THEN SELECT paciente_id INTO madre FROM presupuestos WHERE id = (n->>'presupuesto_id')::int;
      ELSIF TG_TABLE_NAME = 'ajustes_cuenta' AND n->>'turno_id' IS NOT NULL THEN SELECT paciente_id INTO madre FROM turnos WHERE id = (n->>'turno_id')::int;
      END IF;
      -- Solo entre fichas que estuvieron unidas: un dato ajeno mal cargado lo tiene que rechazar el servicio, no corregirse solo.
      IF madre IS NOT NULL AND madre <> NEW.paciente_id AND EXISTS (SELECT 1 FROM pacientes_uniones u WHERE (u.principal_id, u.unida_id) IN ((madre, NEW.paciente_id), (NEW.paciente_id, madre)))
        THEN NEW.paciente_id := madre;
      ELSIF destino IS NOT NULL THEN NEW.paciente_id := destino; END IF;
      RETURN NEW;
    END $f$;
    ${TABLAS.map((t) => `DROP TRIGGER IF EXISTS dova_ficha_vigente ON ${t}; CREATE TRIGGER dova_ficha_vigente BEFORE INSERT ON ${t} FOR EACH ROW EXECUTE FUNCTION dova_ficha_vigente();`).join('\n    ')}
  `);
};
exports.down = (pgm) => { pgm.sql(`${TABLAS.map((t) => `DROP TRIGGER IF EXISTS dova_ficha_vigente ON ${t};`).join(' ')} DROP FUNCTION IF EXISTS dova_ficha_vigente();`); };
