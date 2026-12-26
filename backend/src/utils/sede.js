/* En qué sucursal está trabajando este pedido. La elige la persona arriba de la pantalla (cabecera X-DOVA-Sede) y se valida acá:
   tiene que ser de su clínica, estar activa y, si a esa persona se le asignaron sucursales, ser una de ellas.
   Sin sucursales cargadas, todo devuelve null y DOVA trabaja como siempre.
     filtro()            ids que puede ver ahora (null = todas): para listados
     elegida(clinicaId)  la sucursal para algo que ocurre en UNA (caja, cobro, stock). Si no eligió: 400 ELEGIR_SEDE.
                         Lo automático (sin persona) usa la principal. */
const { query } = require('../config/db');
const contexto = require('./contexto'); const instancias = require('./instancias');
const { ApiError } = require('../middlewares/error.middleware');

const memoria = new Map(); const VIDA = 15000;
const olvidar = (cid) => memoria.delete(Number(cid)); instancias.alRecibir('sedes', olvidar); instancias.alOlvidar(() => memoria.clear());
async function cambio(cid) { olvidar(cid); await instancias.avisar('sedes', Number(cid)); }
async function deClinica(cid) {
  const id = Number(cid); const m = memoria.get(id); if (m && m.vence > Date.now()) return m.v;
  const sedes = (await query('SELECT id, nombre, direccion, telefono, principal, activa FROM sedes WHERE clinica_id=$1 ORDER BY principal DESC, nombre', [id])).rows; const us = sedes.length ? (await query('SELECT us.usuario_id u, us.sede_id s FROM usuario_sedes us JOIN sedes s ON s.id=us.sede_id WHERE s.clinica_id=$1 AND s.activa', [id])).rows : [];
  const porUsuario = new Map(); for (const x of us) porUsuario.set(x.u, [...(porUsuario.get(x.u) || []), x.s]); const v = { sedes, porUsuario }; memoria.set(id, { v, vence: Date.now() + VIDA }); return v;
}
// Las que puede usar una persona; si no se le asignó ninguna, todas.
async function permitidas(cid, usuario) { const { sedes, porUsuario } = await deClinica(cid); const activas = sedes.filter((s) => s.activa); const l = usuario && !usuario.soporte ? porUsuario.get(Number(usuario.id)) : null; return { lista: l ? activas.filter((s) => l.includes(s.id)) : activas, limitada: !!l }; }

async function resolver(req) {
  const c = contexto.actual(); const { lista, limitada } = await permitidas(req.usuario.clinicaId, req.usuario); c.persona = true; c.sedeId = null; c.sedes = limitada ? lista.map((s) => s.id) : null; if (!lista.length) return;
  const pedida = Number(req.get('X-DOVA-Sede')) || null; if (pedida && lista.some((s) => s.id === pedida)) c.sedeId = pedida; else if (lista.length === 1) c.sedeId = lista[0].id;
}
const filtro = () => { const c = contexto.actual(); return c.sedeId ? [c.sedeId] : c.sedes || null; };
// De una lista ya calculada, solo lo de los pacientes de esta sucursal (la de su último turno: dova_sede_paciente). Sin filtro la devuelve igual.
async function soloPacientes(filas, id = (f) => f.paciente_id) {
  const f = filtro(); if (!f || !filas.length) return filas; const ids = [...new Set(filas.map(id).filter(Boolean))];
  const suyos = new Set((await query('SELECT x AS id FROM unnest($1::int[]) x WHERE dova_sede_paciente(x) = ANY($2::int[])', [ids, f])).rows.map((r) => r.id)); return filas.filter((r) => !id(r) || suyos.has(id(r)));
}
// El nombre de lo que se está mirando, para los títulos («Norte»); null = toda la clínica.
async function alcance(cid) { const f = filtro(); if (!f) return null; const { sedes } = await deClinica(cid); return sedes.filter((s) => f.includes(s.id)).map((s) => s.nombre).join(', ') || null; }
// Lo que siempre es de toda la clínica (Panel del dueño, resumen del día), aunque la persona esté parada en una sucursal.
const enToda = (fn) => contexto.correr({ ...contexto.actual(), sedeId: null, sedes: null }, fn);
const actual = () => contexto.actual().sedeId || null;
async function elegida(cid) {
  const { sedes } = await deClinica(cid); if (!sedes.length) return null; const c = contexto.actual(); if (c.sedeId) return c.sedeId;
  if (c.persona) throw new ApiError(400, 'Elegí arriba en qué sucursal estás para hacer esto', { codigo: 'ELEGIR_SEDE' }); return sedes.find((s) => s.principal).id;
}
// Quien tiene sucursales asignadas no toca lo de otra.
function exigir(sedeId, que = 'Ese turno') { const { sedes } = contexto.actual(); if (sedes && sedeId && !sedes.includes(sedeId)) throw new ApiError(403, `${que} es de otra sucursal`, { codigo: 'OTRA_SEDE' }); }
// Hace fn() como si se estuviera en esa sucursal (los insumos de un turno salen de donde se atendió, no de donde está quien lo marca).
const en = (sedeId, fn) => (sedeId ? contexto.correr({ ...contexto.actual(), sedeId: Number(sedeId) }, fn) : fn());
module.exports = { resolver, filtro, actual, elegida, exigir, en, enToda, soloPacientes, alcance, deClinica, permitidas, cambio };
