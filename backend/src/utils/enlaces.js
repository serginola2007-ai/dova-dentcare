/* Direcciones públicas de cada clínica: https://<dova>/c/<código>/<página>.
   Los mensajes a pacientes (turno, pago, control, encuesta…) siempre llevan la de SU clínica. */
const { query } = require('../config/db');

const urlPublica = () => (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 4000}`).replace(/\/$/, '');
async function urlWeb(clinicaId, pagina = '') {
  const r = await query('SELECT slug FROM clinicas WHERE id=$1', [clinicaId]);
  return r.rowCount && r.rows[0].slug ? `${urlPublica()}/c/${encodeURIComponent(r.rows[0].slug)}/${pagina}` : `${urlPublica()}/web/${pagina}`;
}
module.exports = { urlPublica, urlWeb };
