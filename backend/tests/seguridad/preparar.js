// Prepara usuarios y una segunda clínica para la auditoría (idempotente).
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
(async () => {
  const hash = bcrypt.hashSync('Clave1234!', 10);
  const q = async (s, p) => (await db.query(s, p)).rows;
  let rol = (await q("SELECT id FROM roles WHERE clinica_id=1 AND codigo='sin_permisos'"))[0];
  if (!rol) rol = (await q("INSERT INTO roles (clinica_id, codigo, nombre, es_sistema) VALUES (1,'sin_permisos','Sin permisos (auditoría)',false) RETURNING id"))[0];
  await q('DELETE FROM rol_permisos WHERE rol_id=$1', [rol.id]);
  await q(`INSERT INTO usuarios (clinica_id, rol_id, nombre, username, password_hash, activo) VALUES (1,$1,'Sin Permisos','sinperm',$2,true)
           ON CONFLICT (clinica_id, username) DO UPDATE SET rol_id=EXCLUDED.rol_id, password_hash=EXCLUDED.password_hash, activo=true, debe_cambiar_clave=false`, [rol.id, hash]);
  // Segunda clínica
  let c2 = (await q("SELECT id FROM clinicas WHERE slug='clinica-b'"))[0];
  if (!c2) c2 = (await q("INSERT INTO clinicas (nombre, slug) VALUES ('Clínica B (auditoría)','clinica-b') RETURNING id"))[0];
  let r2 = (await q("SELECT id FROM roles WHERE clinica_id=$1 AND codigo='admin'", [c2.id]))[0];
  if (!r2) r2 = (await q("INSERT INTO roles (clinica_id, codigo, nombre, es_sistema) VALUES ($1,'admin','Administrador',true) RETURNING id", [c2.id]))[0];
  await q('INSERT INTO rol_permisos (rol_id, permiso_id) SELECT $1, id FROM permisos ON CONFLICT DO NOTHING', [r2.id]);
  await q(`INSERT INTO usuarios (clinica_id, rol_id, nombre, username, password_hash, activo) VALUES ($1,$2,'Admin B','adminb',$3,true)
           ON CONFLICT (clinica_id, username) DO UPDATE SET clinica_id=EXCLUDED.clinica_id, rol_id=EXCLUDED.rol_id, password_hash=EXCLUDED.password_hash, activo=true, debe_cambiar_clave=false`, [c2.id, r2.id, hash]);
  let pb = (await q("SELECT id FROM pacientes WHERE clinica_id=$1 AND ci='B-0001'", [c2.id]))[0];
  if (!pb) pb = (await q("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, telefono) VALUES ($1,'Paciente','DeClinicaB','B-0001','0981 999 000') RETURNING id", [c2.id]))[0];
  // Paciente "marcador" de la Clínica A: las pruebas buscan su apellido en todo lo que ve la
  // Clínica B (no tiene que aparecer nunca) y usan sus alergias (recepción no las recibe).
  let marcador = (await q("SELECT id FROM pacientes WHERE clinica_id=1 AND apellido LIKE 'ZZMARCADOR%' LIMIT 1"))[0];
  if (!marcador) marcador = (await q("INSERT INTO pacientes (clinica_id, nombre, apellido, ci, telefono, alergias, antecedentes_medicos) VALUES (1,'Paciente','ZZMARCADOR-A','A-ZZ-0001','0981 111 222','Penicilina','Hipertensión controlada') RETURNING id"))[0];
  // Un usuario por rol en la Clínica A y algunos datos, para no depender de una base ya cargada. La clave de admin queda en «admin» (solo en una base de prueba).
  const h12 = (c) => bcrypt.hashSync(c, 12);
  await q("UPDATE usuarios SET password_hash=$1, debe_cambiar_clave=false WHERE clinica_id=1 AND username='admin'", [h12('admin')]);
  let odo = (await q('SELECT id FROM odontologos WHERE clinica_id=1 ORDER BY id LIMIT 1'))[0];
  if (!odo) odo = (await q("INSERT INTO odontologos (clinica_id, nombre) VALUES (1,'Dr. Auditoría') RETURNING id"))[0];
  for (const [u, r, o] of [['recep1', 'recepcion', null], ['odo1', 'odontologo', odo.id], ['asis1', 'asistente', null]]) await q(`INSERT INTO usuarios (clinica_id, rol_id, nombre, username, password_hash, activo, odontologo_id) SELECT 1, id, $1, $1, $3, true, $4 FROM roles WHERE clinica_id=1 AND codigo=$2 ON CONFLICT (clinica_id, username) DO UPDATE SET password_hash=EXCLUDED.password_hash, activo=true, debe_cambiar_clave=false`, [u, r, h12('clave123'), o]);
  if (!(await q('SELECT 1 FROM historia_clinica WHERE paciente_id=$1', [marcador.id])).length) await q("INSERT INTO historia_clinica (clinica_id, paciente_id, odontologo_id, motivo_consulta) VALUES (1,$1,$2,'Control')", [marcador.id, odo.id]);
  if (!(await q('SELECT 1 FROM pagos WHERE clinica_id=1')).length) await q("INSERT INTO pagos (clinica_id, paciente_id, monto, metodo, estado) VALUES (1,$1,50000,'efectivo','pagado')", [marcador.id]);
  if (!(await q('SELECT 1 FROM insumos WHERE clinica_id=1')).length) await q("INSERT INTO insumos (clinica_id, nombre, stock_actual) VALUES (1,'Guantes',10)");
  if (!(await q('SELECT 1 FROM tratamientos WHERE clinica_id=1')).length) await q("INSERT INTO tratamientos (clinica_id, nombre, precio) VALUES (1,'Limpieza',150000)");
  await q("DELETE FROM login_intentos");
  console.log(JSON.stringify({ rolSinPermisos: rol.id, clinicaB: c2.id, pacienteB: pb.id, marcadorA: marcador.id }));
  await db.end();
})().catch((e) => { console.error(e); process.exit(1); });
