/* Controles periódicos que funcionan solos en clínicas nuevas.
   - tratamientos.recall_elegido: la clínica eligió a mano el control (o «ninguno») de ese tratamiento;
     DOVA no lo vuelve a sugerir ni a tocar.
   - Completa los tratamientos que nunca tuvieron control y cuyo nombre coincide claramente
     (mismas reglas que modules/recalls/sugerencias.js). */
exports.up = (pgm) => {
  pgm.addColumns('tratamientos', { recall_elegido: { type: 'boolean', notNull: true, default: false } });
  pgm.sql('UPDATE tratamientos SET recall_elegido = true WHERE recall_tipo_id IS NOT NULL');
  pgm.sql(`UPDATE tratamientos t SET recall_tipo_id = rt.id
    FROM recall_tipos rt
    WHERE t.recall_tipo_id IS NULL AND NOT t.recall_elegido AND rt.clinica_id = t.clinica_id AND rt.activo
      AND t.nombre !~* '(control de|urgencia|consulta|diagn[oó]stico)'
      AND rt.codigo = CASE
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* '(retiro de brackets|contenci[oó]n|retenedor)' THEN 'contencion_ortodoncia'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* '(mantenimiento periodontal|raspaje|alisado radicular|periodon)' THEN 'perio_mantenimiento'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* '(limpieza|profilaxis|tartrectom|destartraje)' THEN 'profilaxis'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* 'fl[uú]or' THEN 'fluor'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* 'sellante' THEN 'sellantes'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* '(endodoncia|conducto|pulpectom)' THEN 'control_endodoncia'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* 'implante' THEN 'control_implante'
        WHEN (t.nombre || ' ' || COALESCE(t.categoria,'')) ~* '(corona|pr[oó]tesis|puente|incrustaci[oó]n|carilla)' THEN 'control_protesis'
        ELSE NULL END`);
};

exports.down = (pgm) => { pgm.dropColumns('tratamientos', ['recall_elegido']); };
