/* La cédula del paciente se guarda sin puntos ni espacios. Antes «4.567.890» y «4567890» podían ser dos fichas de la
   misma persona, y la web (que siempre los quita) no encontraba al paciente cargado con puntos y le abría otra ficha.
   A las fichas que ya están se les quita el formato, salvo que choquen con otra: esas quedan como están para unirlas a mano. */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE OR REPLACE FUNCTION dova_ci(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$ SELECT regexp_replace(p, '[.,[:space:]]', '', 'g') $f$;

    WITH limpias AS (
      SELECT id, clinica_id, dova_ci(ci) AS nueva, row_number() OVER (PARTITION BY clinica_id, dova_ci(ci) ORDER BY activo DESC, id) AS orden
      FROM pacientes WHERE ci ~ '[.,[:space:]]'
    )
    UPDATE pacientes p SET ci = l.nueva FROM limpias l
    WHERE p.id = l.id AND (l.nueva = '' OR (l.orden = 1 AND NOT EXISTS (SELECT 1 FROM pacientes o WHERE o.clinica_id = l.clinica_id AND o.ci = l.nueva)));

    CREATE OR REPLACE FUNCTION dova_pacientes_ci() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      IF NEW.ci IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.ci IS DISTINCT FROM OLD.ci) THEN NEW.ci := dova_ci(NEW.ci); END IF;
      RETURN NEW;
    END $f$;
    DROP TRIGGER IF EXISTS dova_pacientes_ci ON pacientes;
    CREATE TRIGGER dova_pacientes_ci BEFORE INSERT OR UPDATE OF ci ON pacientes FOR EACH ROW EXECUTE FUNCTION dova_pacientes_ci();
  `);
};
exports.down = (pgm) => { pgm.sql('DROP TRIGGER IF EXISTS dova_pacientes_ci ON pacientes; DROP FUNCTION IF EXISTS dova_pacientes_ci(); DROP FUNCTION IF EXISTS dova_ci(text);'); };
