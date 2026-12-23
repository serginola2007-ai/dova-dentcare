/* Acceso de soporte del dueño de DOVA a una clínica, SOLO con permiso de la clínica.
   - clinicas.soporte_hasta: hasta cuándo el administrador de la clínica habilitó el acceso (NULL = no habilitado).
   - sesiones.soporte_clinica_id: la sesión del proveedor que está adentro de esa clínica (NULL = en su panel). */
exports.up = (pgm) => {
  pgm.addColumns('clinicas', { soporte_hasta: { type: 'timestamptz' } });
  pgm.addColumns('sesiones', { soporte_clinica_id: { type: 'integer', references: 'clinicas', onDelete: 'SET NULL' } });
  pgm.createIndex('sesiones', 'soporte_clinica_id', { where: 'soporte_clinica_id IS NOT NULL' });
};

exports.down = (pgm) => {
  pgm.dropColumns('sesiones', ['soporte_clinica_id']);
  pgm.dropColumns('clinicas', ['soporte_hasta']);
};
