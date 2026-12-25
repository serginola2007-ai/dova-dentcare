/* Copias de seguridad: el resultado de cada una lo informa .github/workflows/copias.yml
   (POST /api/recordatorios/cron/copia, con la misma clave X-DOVA-CRON). Acá se guarda, se muestra en
   Plataforma → Estado del sistema y se avisa si falló o si hace más de 36 horas que no hay una buena. */
const { query } = require('../config/db');

const entero = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n >= 0 ? n : null; };

async function avisar(titulo, mensaje) {
  const prov = await query('SELECT id, clinica_id FROM usuarios WHERE proveedor AND activo AND eliminado_en IS NULL');
  const notif = require('../modules/notificaciones/notificaciones.service');
  for (const p of prov.rows) await notif.notificar(p.clinica_id, p.id, { tipo: 'sistema', entidad: 'sistema', ruta: 'plataforma', titulo, mensaje });
}

async function registrar(d = {}) {
  const ok = d.ok === true; const rest = typeof d.restauracion === 'boolean' ? d.restauracion : null;
  await query('INSERT INTO copias_seguridad (ok, restauracion_ok, bytes, tablas, pacientes, turnos, huella, detalle) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [ok, rest, entero(d.bytes), entero(d.tablas), entero(d.pacientes), entero(d.turnos), /^[0-9a-f]{64}$/.test(String(d.huella)) ? d.huella : null, d.detalle ? String(d.detalle).slice(0, 300) : null]);
  await query("DELETE FROM copias_seguridad WHERE fecha < now() - interval '400 days'");
  if (!ok || rest === false) await avisar(ok ? 'La copia de seguridad no se pudo restaurar en la prueba' : 'Falló la copia de seguridad', 'Abrí GitHub → Actions → «Copia de seguridad» para ver el motivo. Guía: docs/COPIAS.md.');
  return { ok: true };
}

async function estado() {
  const r = await query(`SELECT (SELECT max(fecha) FROM copias_seguridad WHERE ok) AS ultima_ok, (SELECT max(fecha) FROM copias_seguridad WHERE restauracion_ok) AS ultima_restauracion`);
  const u = (await query('SELECT fecha, ok, restauracion_ok, bytes, tablas, pacientes, turnos, detalle FROM copias_seguridad ORDER BY fecha DESC LIMIT 7')).rows;
  const f = r.rows[0]; const horas = f.ultima_ok ? (Date.now() - new Date(f.ultima_ok).getTime()) / 3600000 : null;
  return { ultimaOk: f.ultima_ok, ultimaRestauracion: f.ultima_restauracion, alDia: horas !== null && horas < 36, ultimas: u.map((x) => ({ ...x, bytes: x.bytes === null ? null : Number(x.bytes) })) };
}

// Una vez por día como mucho: si la última copia buena es vieja (o nunca hubo), se avisa.
async function vigilar() {
  if (process.env.NODE_ENV !== 'production') return {};
  const e = await estado(); if (e.alDia) return { alDia: true };
  const ya = await query("SELECT 1 FROM notificaciones WHERE tipo='sistema' AND titulo LIKE 'No hay copia de seguridad%' AND creado_en > now() - interval '24 hours' LIMIT 1");
  if (!ya.rowCount) await avisar(e.ultimaOk ? 'No hay copia de seguridad reciente' : 'No hay copia de seguridad todavía', e.ultimaOk ? 'La última buena tiene más de 36 horas. Revisá GitHub → Actions → «Copia de seguridad».' : 'Las copias diarias no están activadas. Pasos en docs/COPIAS.md.');
  return { alDia: false };
}

module.exports = { registrar, estado, vigilar };
