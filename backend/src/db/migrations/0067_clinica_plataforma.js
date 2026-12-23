/* La cuenta del dueño de DOVA (proveedor) no es una clínica: su «clínica» técnica queda marcada
   como de la plataforma y deja de aparecer en el panel (lista, resumen, cobros, fichas, soporte).
   No se borra nada: los datos siguen en la base. */
exports.up = (pgm) => {
  pgm.addColumns('clinicas', { es_plataforma: { type: 'boolean', notNull: true, default: false } });
  pgm.sql(`UPDATE clinicas c SET es_plataforma = true
           WHERE EXISTS (SELECT 1 FROM usuarios u WHERE u.clinica_id = c.id AND u.proveedor)`);
};

exports.down = (pgm) => {
  pgm.dropColumns('clinicas', ['es_plataforma']);
};
