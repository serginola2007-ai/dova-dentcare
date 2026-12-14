/* Panel de plataforma: datos del cliente (cada clínica que alquila DOVA).
   - contacto_*: la persona con quien trata DOVA (dueño o administrador), distinta del teléfono público de la clínica.
   - notas_plataforma: notas internas del proveedor (la clínica no las ve).
   - prueba_hasta: fin del período de prueba (NULL = sin prueba). */
exports.up = (pgm) => {
  pgm.addColumns('clinicas', {
    contacto_nombre: { type: 'varchar(120)' },
    contacto_telefono: { type: 'varchar(40)' },
    contacto_correo: { type: 'varchar(150)' },
    notas_plataforma: { type: 'text' },
    prueba_hasta: { type: 'date' },
  });
};

exports.down = (pgm) => {
  pgm.dropColumns('clinicas', ['contacto_nombre', 'contacto_telefono', 'contacto_correo', 'notas_plataforma', 'prueba_hasta']);
};
