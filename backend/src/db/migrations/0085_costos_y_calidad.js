/* - costos_clinica: otros costos que la clínica quiera contar en la rentabilidad (por sesión, un porcentaje de lo realizado, o un monto por mes
     que se reparte según los minutos de sillón). Sin ninguno cargado, la rentabilidad da lo mismo que antes.
   - tratamientos.pide_consentimiento: la clínica marca cuáles no se hacen sin consentimiento firmado (lo usa Calidad clínica). */
exports.up = (pgm) => {
  pgm.sql(`
    CREATE TABLE costos_clinica (
      id serial PRIMARY KEY, clinica_id int NOT NULL REFERENCES clinicas(id) ON DELETE CASCADE, nombre varchar(120) NOT NULL,
      tipo varchar(12) NOT NULL CHECK (tipo IN ('por_sesion','porcentaje','mensual')), valor numeric(14,2) NOT NULL CHECK (valor > 0), tratamiento_id int REFERENCES tratamientos(id) ON DELETE CASCADE,
      activo boolean NOT NULL DEFAULT true, creado_en timestamptz NOT NULL DEFAULT now(), CHECK (tipo <> 'porcentaje' OR valor <= 100), CHECK (tipo <> 'mensual' OR tratamiento_id IS NULL));
    CREATE INDEX costos_clinica_clinica ON costos_clinica (clinica_id) WHERE activo;
    ALTER TABLE tratamientos ADD COLUMN pide_consentimiento boolean NOT NULL DEFAULT false;
  `);
};
exports.down = (pgm) => { pgm.sql('ALTER TABLE tratamientos DROP COLUMN pide_consentimiento; DROP TABLE costos_clinica;'); };
