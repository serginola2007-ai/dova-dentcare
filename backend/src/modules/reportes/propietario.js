/* Informes → Panel del dueño: el mes hasta hoy contra el mismo tramo del anterior, la ocupación de la agenda y qué conviene mirar.
   No calcula nada nuevo a su manera: usa los mismos servicios que las demás pantallas, para que los números coincidan. */
const express = require('express');
const { query } = require('../../config/db');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { hoyIso } = require('../../utils/recurso');
const { periodo } = require('./informes');

const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (f) => new Date(`${f}T12:00:00Z`).getUTCDay();

/* Minutos atendidos sobre los que cada profesional tenía abiertos (su horario o el de la clínica, menos los bloqueos). */
async function ocupacion(clinicaId, desde, hasta) {
  const cfg = await require('../web/web.service').obtenerConfig(clinicaId);
  const [odos, bloq, tur] = await Promise.all([
    query('SELECT id, nombre, horarios, LEAST(creado_en::date, (SELECT min(fecha) FROM turnos t WHERE t.odontologo_id=odontologos.id))::text AS alta FROM odontologos WHERE clinica_id=$1 AND activo ORDER BY nombre', [clinicaId]),
    query(`SELECT odontologo_id, fecha::text AS d, COALESCE(fecha_hasta, fecha)::text AS h, to_char(hora_desde,'HH24:MI') AS a, to_char(hora_hasta,'HH24:MI') AS b FROM agenda_bloqueos
            WHERE clinica_id=$1 AND sillon_id IS NULL AND fecha <= $3 AND COALESCE(fecha_hasta, fecha) >= $2`, [clinicaId, desde, hasta]),
    query("SELECT odontologo_id AS o, count(*) FILTER (WHERE estado='atendido')::int AS atendidos, count(*) FILTER (WHERE estado='no_asistio')::int AS faltas, COALESCE(sum(duracion_minutos) FILTER (WHERE estado='atendido'),0)::int AS min FROM turnos WHERE clinica_id=$1 AND fecha BETWEEN $2 AND $3 GROUP BY 1", [clinicaId, desde, hasta])]);
  const de = new Map(tur.rows.map((t) => [t.o, t]));
  const filas = odos.rows.map((o) => {
    const h = o.horarios && typeof o.horarios === 'object' ? o.horarios : (cfg.horarios || {}); let abiertos = 0;
    for (let f = o.alta > desde ? o.alta : desde; f <= hasta; f = sumar(f, 1)) {
      const b = bloq.rows.filter((x) => (x.odontologo_id === null || x.odontologo_id === o.id) && f >= x.d && f <= x.h);
      for (const [x, y] of h[String(dow(f))] || []) for (let m = aMin(x); m < aMin(y); m += 5) if (!b.some((k) => !k.a || (m >= aMin(k.a) && m < aMin(k.b)))) abiertos += 5;
    }
    const t = de.get(o.id) || { atendidos: 0, faltas: 0, min: 0 };
    return { odontologoId: o.id, odontologo: o.nombre, atendidos: t.atendidos, faltas: t.faltas, minutos: t.min, abiertos, ocupacion: abiertos ? Math.round((t.min / abiertos) * 100) : null };
  });
  const s = filas.reduce((a, x) => ({ m: a.m + x.minutos, b: a.b + x.abiertos }), { m: 0, b: 0 });
  return { odontologos: filas, total: s.b ? Math.round((s.m / s.b) * 100) : null };
}

/* Qué mirar: solo lo que tiene algo para hacer, con el lugar donde se resuelve. Si una parte falla, las demás se muestran igual. */
async function avisos(clinicaId) {
  const n = async (sql, p = []) => (await query(sql, [clinicaId, ...p])).rows[0]; const hoy = hoyIso();
  const l = [
    async () => { const { totales: t } = await require('../finanzas-ext/cuentas.service').reporteAntiguedad(clinicaId); return t.vencido > 0 && { orden: 1, texto: `${t.conDeudaVencida} paciente${t.conDeudaVencida === 1 ? '' : 's'} con deuda vencida`, monto: t.vencido, detalle: t['90_mas'] > 0 ? 'Una parte tiene más de 90 días' : null, ruta: 'finanzas', sub: 'deuda' }; },
    async () => { const r = (await require('../cobranza/compromisos').listar(clinicaId, { estado: 'abiertos' })).resumen; return r.vencidos > 0 && { orden: 2, texto: `${r.vencidos} compromiso${r.vencidos === 1 ? '' : 's'} de pago sin cumplir`, ruta: 'finanzas', sub: 'compromisos' }; },
    async () => { const r = await n("SELECT count(*)::int AS n, COALESCE(sum(total),0)::float AS m FROM presupuestos WHERE clinica_id=$1 AND estado='enviado' AND fecha BETWEEN $2::date - 90 AND $2::date - 15", [hoy]); return r.n > 0 && { orden: 3, texto: `${r.n} presupuesto${r.n === 1 ? '' : 's'} sin respuesta hace más de 15 días`, monto: r.m, ruta: 'seguimiento', sub: 'presupuestos' }; },
    async () => { const r = await n("SELECT count(*)::int AS n FROM postratamiento_controles c JOIN postratamientos s ON s.id=c.postratamiento_id WHERE c.clinica_id=$1 AND s.cerrado_en IS NULL AND c.nivel IN ('urgente','atencion') AND c.visto_en IS NULL"); return r.n > 0 && { orden: 0, texto: `${r.n} paciente${r.n === 1 ? ' avisó' : 's avisaron'} molestias después de un tratamiento`, ruta: 'seguimiento', sub: 'postratamiento' }; },
    async () => { const r = await n("SELECT count(*)::int AS n FROM wa_conversaciones WHERE clinica_id=$1 AND estado<>'cerrada' AND espera_desde < now() - interval '2 hours'"); return r.n > 0 && { orden: 0, texto: `${r.n} conversaci${r.n === 1 ? 'ón' : 'ones'} de WhatsApp sin contestar hace más de 2 horas`, ruta: 'whatsapp' }; },
    async () => { const u = (await require('../inventario/ordenes').pronostico(clinicaId)).items.filter((x) => x.urgente); return u.length > 0 && { orden: 2, texto: `${u.length} insumo${u.length === 1 ? '' : 's'} para pedir ya`, detalle: u.slice(0, 3).map((x) => x.insumo).join(', '), ruta: 'inventario', sub: 'ordenes' }; },
    async () => { const r = await n("SELECT count(*)::int AS n FROM ordenes_compra WHERE clinica_id=$1 AND estado='solicitada'"); return r.n > 0 && { orden: 3, texto: `${r.n} orden${r.n === 1 ? '' : 'es'} de compra para aprobar`, ruta: 'inventario', sub: 'ordenes' }; },
    async () => { const r = await n("SELECT count(*)::int AS n, COALESCE(sum(importe) FILTER (WHERE importe>0),0)::float AS m FROM extracto_movimientos WHERE clinica_id=$1 AND estado='pendiente'"); return r.n > 0 && { orden: 4, texto: `${r.n} movimiento${r.n === 1 ? '' : 's'} del banco sin conciliar`, ruta: 'finanzas', sub: 'banco' }; },
    async () => { const r = await n("SELECT count(*)::int AS n FROM interesados WHERE clinica_id=$1 AND etapa IN ('nuevo','contactado','decidiendo') AND (proxima_fecha < $2::date OR (etapa='nuevo' AND creado_en < now() - interval '2 days'))", [hoy]); return r.n > 0 && { orden: 3, texto: `${r.n} interesado${r.n === 1 ? '' : 's'} esperando que alguien lo${r.n === 1 ? '' : 's'} contacte`, ruta: 'interesados', sub: 'tablero' }; },
    async () => { const r = await n("SELECT count(*)::int AS n FROM turnos WHERE clinica_id=$1 AND estado IN ('reservado','confirmado') AND fecha BETWEEN $2::date - 30 AND $2::date - 1", [hoy]); return r.n > 0 && { orden: 4, texto: `${r.n} turno${r.n === 1 ? '' : 's'} de días pasados sin cerrar`, detalle: 'Falta marcar si vinieron: cambia los números de este panel', ruta: 'agenda', sub: 'dia' }; },
  ];
  const r = await Promise.all(l.map((f) => f().catch((e) => { console.error('[panel del dueño]', e.message); return { orden: 9, texto: 'Una parte de este panel no se pudo calcular', error: true }; })));
  const out = r.filter(Boolean); const err = out.filter((x) => x.error); return [...out.filter((x) => !x.error), ...err.slice(0, 1)].sort((a, b) => a.orden - b.orden).map(({ orden, ...x }) => x); // eslint-disable-line no-unused-vars
}

async function panel(clinicaId) {
  const p = await periodo(clinicaId, 'mes'); const hoy = hoyIso();
  const [oc, ocAntes, av, prod, inter, metas] = await Promise.all([
    ocupacion(clinicaId, p.desde, hoy), ocupacion(clinicaId, p.anterior.desde, p.anterior.hasta), avisos(clinicaId),
    require('../finanzas-ext/cuentas.service').calcularComisiones(clinicaId, { desde: p.desde, hasta: hoy }),
    query("SELECT count(*)::int AS n, count(*) FILTER (WHERE etapa='paciente')::int AS p FROM interesados WHERE clinica_id=$1 AND (creado_en AT TIME ZONE 'America/Asuncion')::date >= $2", [clinicaId, p.desde]),
    require('../finanzas-ext/cuentas.service').progresoMetas(clinicaId, p.desde.slice(0, 7)).then((x) => x.metas).catch(() => [])]);
  const realizado = new Map(prod.odontologos.map((o) => [o.odontologoId, o.produccion])); const cobrado = new Map(p.odontologos.map((o) => [o.id, o.cobrado]));
  return {
    desde: p.desde, hasta: hoy, anterior: p.anterior, actual: { ...p.actual, realizado: prod.odontologos.reduce((a, o) => a + o.produccion, 0), ocupacion: oc.total }, previo: { ...p.previo, ocupacion: ocAntes.total }, serie: p.serie.filter((s) => s.k <= hoy),
    odontologos: oc.odontologos.map((o) => ({ ...o, realizado: realizado.get(o.odontologoId) || 0, cobrado: cobrado.get(o.odontologoId) || 0 })).filter((o) => o.atendidos || o.realizado || o.abiertos).sort((a, b) => b.realizado - a.realizado || b.atendidos - a.atendidos),
    interesados: inter.rows[0], metas, avisos: av,
  };
}
const router = express.Router();
router.get('/propietario', requirePermiso('rentabilidad.view'), async (req, res, next) => { try { res.json(await require('../../utils/sede').enToda(() => panel(req.clinicaId))); } catch (e) { next(e); } });
module.exports = { router, panel, ocupacion };
