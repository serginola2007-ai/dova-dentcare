/* Aprender DOVA. Los recorridos viven en el frente (app/components/recorridos.js); acá solo se guarda quién terminó cuál. */
const express = require('express');
const { query } = require('../../config/db');
const { authMiddleware } = require('../../middlewares/auth.middleware');
const { resolverClinicaMiddleware } = require('../../middlewares/clinica.middleware');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');

const LECCIONES = ['agenda', 'pacientes', 'cobrar', 'presupuesto', 'seguimiento', 'whatsapp', 'consulta', 'inventario', 'sala', 'dueno', 'equipo', 'cuenta'];
const router = express.Router();
router.use(authMiddleware, resolverClinicaMiddleware);
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
router.get('/', h(async (q) => ({ nuevo: !q.usuario.soporte && (await query("SELECT 1 FROM usuarios u WHERE u.id=$1 AND u.creado_en > now() - interval '30 days' AND NOT EXISTS (SELECT 1 FROM capacitacion_avance a WHERE a.usuario_id=u.id)", [q.usuario.id])).rowCount > 0, terminadas: (await query('SELECT leccion, terminada_en AS "terminadaEn" FROM capacitacion_avance WHERE usuario_id=$1', [q.usuario.id])).rows })));
// Quien administra usuarios ve cuánto avanzó cada uno. Nada más: no mide errores ni tiempo.
router.get('/equipo', requirePermiso('usuarios.manage'), h(async (q) => (await query(`SELECT u.id, u.nombre, r.nombre AS rol, COALESCE(array_agg(a.leccion) FILTER (WHERE a.leccion IS NOT NULL), '{}') AS terminadas, max(a.terminada_en) AS ultima
    FROM usuarios u LEFT JOIN roles r ON r.id=u.rol_id LEFT JOIN capacitacion_avance a ON a.usuario_id=u.id WHERE u.clinica_id=$1 AND u.activo AND u.eliminado_en IS NULL GROUP BY u.id, r.nombre ORDER BY u.nombre`, [q.clinicaId])).rows));
router.post('/:leccion', h(async (q) => {
  if (!LECCIONES.includes(q.params.leccion)) throw new ApiError(404, 'Recorrido no encontrado');
  if (!q.usuario.soporte) await query('INSERT INTO capacitacion_avance (usuario_id, leccion) VALUES ($1,$2) ON CONFLICT DO NOTHING', [q.usuario.id, q.params.leccion]); return { ok: true };
}));
module.exports = { router, LECCIONES };
