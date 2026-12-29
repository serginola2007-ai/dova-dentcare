/* Panel del dueño de la plataforma: las clínicas que alquilan DOVA, su plan,
   si están al día y si están suspendidas.
   Es lo único del sistema que mira TODAS las clínicas; solo lo abre un usuario
   marcado como "proveedor" (permiso sintetizado plataforma.manage). Nunca da
   acceso a datos de pacientes: solo cuenta y plan de cada clínica. */
const cifrado = require('../../utils/claves');
const crypto = require('crypto');
const { query, pool } = require('../../config/db');
const { ApiError } = require('../../middlewares/error.middleware');
const { str } = require('../../utils/texto');
const planes = require('../../config/planes');
const { PERMISOS, PERMISOS_POR_ROL } = require('../../config/permisos');

const auditar = (actor, clinicaId, accion, detalle) => require('../../utils/auditoria').registrar({
  clinicaId: actor.clinicaId, usuarioId: actor.id, usuarioNombre: actor.nombre, accion, modulo: 'plataforma', entidadId: clinicaId, detalle,
});
const olvidar = () => require('../../middlewares/auth.middleware').olvidarUsuario();

const primeroDelMes = (v) => {
  const m = /^(\d{4})-(\d{2})/.exec(str(v));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) throw new ApiError(400, 'Período inválido (usá AAAA-MM)');
  return `${m[1]}-${m[2]}-01`;
};
const monto = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100000000000 || !Number.isInteger(n)) throw new ApiError(400, 'Monto inválido (guaraníes, sin decimales)');
  return n;
};
const modulosValidos = (v, campo) => {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) throw new ApiError(400, `${campo} tiene que ser una lista`);
  const l = [...new Set(v.map(str))];
  const mal = l.find((k) => !planes.MODULOS[k]);
  if (mal) throw new ApiError(400, `Módulo desconocido: ${mal.slice(0, 40)}`);
  return l;
};

function catalogo() {
  return {
    planes: planes.PLANES.map((p) => ({ clave: p, nombre: planes.NOMBRE_PLAN[p], precio: planes.PRECIO_PLAN[p] })),
    modulos: Object.entries(planes.MODULOS).map(([clave, m]) => ({ clave, nombre: m.nombre, desde: m.desde })),
  };
}

async function listar() {
  const r = await query(`
    SELECT c.id, c.nombre, c.slug, c.plan, c.modulos_extra, c.modulos_quitar, c.activa, c.suspendida_motivo, c.mensualidad, c.creado_en,
           (SELECT count(*)::int FROM usuarios u WHERE u.clinica_id=c.id AND u.activo AND u.eliminado_en IS NULL) AS usuarios,
           (SELECT max(periodo) FROM suscripcion_pagos s WHERE s.clinica_id=c.id) AS ultimo_periodo,
           NOT EXISTS (SELECT 1 FROM pacientes p WHERE p.clinica_id=c.id) AS vacia,
           COALESCE((c.config->>'demo')::boolean, false) AND NOT COALESCE((c.config->>'ficticia')::boolean, false) AS demo,
           COALESCE((c.config->>'ficticia')::boolean, false) AS ficticia,
           c.contacto_nombre, c.contacto_telefono, c.prueba_hasta, (c.soporte_hasta > now()) AS soporte_vigente, c.soporte_hasta,
           (SELECT max(u.ultimo_login) FROM usuarios u WHERE u.clinica_id=c.id) AS ultimo_ingreso
    FROM clinicas c WHERE NOT c.es_plataforma ORDER BY c.id`);
  const actual = new Date(`${fechaISO(new Date()).slice(0, 7)}-01T00:00:00Z`);
  return r.rows.map((c) => {
    let mesesAtraso = 0;
    const enPrueba = !!c.prueba_hasta && fechaISO(c.prueba_hasta) >= fechaISO(new Date());
    // Mientras dura la prueba gratis no hay deuda.
    if (c.mensualidad > 0 && !enPrueba) {
      const b = new Date(`${fechaISO(c.ultimo_periodo || c.creado_en).slice(0, 7)}-01T00:00:00Z`);
      mesesAtraso = Math.max(0, (actual.getUTCFullYear() - b.getUTCFullYear()) * 12 + actual.getUTCMonth() - b.getUTCMonth() - (c.ultimo_periodo ? 0 : 1));
    }
    return {
      id: c.id, nombre: c.nombre, slug: c.slug, plan: c.plan, nombrePlan: planes.NOMBRE_PLAN[c.plan],
      modulosExtra: c.modulos_extra || [], modulosQuitar: c.modulos_quitar || [], tienePagina: planes.modulosHabilitados(c).has('web_portal'),
      vacia: c.vacia, demo: c.demo, ficticia: c.ficticia,
      activa: c.activa, motivoSuspension: c.suspendida_motivo, mensualidad: Number(c.mensualidad), usuarios: c.usuarios,
      ultimoPeriodoPagado: c.ultimo_periodo ? new Date(c.ultimo_periodo).toISOString().slice(0, 7) : null, mesesAtraso,
      deuda: mesesAtraso * Number(c.mensualidad),
      contactoNombre: c.contacto_nombre || null, contactoTelefono: c.contacto_telefono || null,
      pruebaHasta: c.prueba_hasta ? fechaISO(c.prueba_hasta) : null,
      enPrueba,
      soporteHasta: c.soporte_vigente ? c.soporte_hasta : null,
      ultimoIngreso: c.ultimo_ingreso || null,
      creadaEn: c.creado_en,
    };
  });
}

// Fecha AAAA-MM-DD en hora de Paraguay. Una columna `date` ya llega como texto y se usa tal cual:
// pasarla por Date la toma como medianoche universal y en Paraguay da el día anterior.
const fechaISO = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) ? d : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(d instanceof Date ? d : new Date(d));

async function existe(id) {
  if (!/^\d{1,9}$/.test(String(id))) throw new ApiError(404, 'Clínica no encontrada');
  const r = await query('SELECT id, nombre, activa FROM clinicas WHERE id=$1 AND NOT es_plataforma', [Number(id)]);
  if (!r.rowCount) throw new ApiError(404, 'Clínica no encontrada');
  return r.rows[0];
}

async function crear(d, actor) {
  const nombre = str(d.nombre).trim().slice(0, 150);
  const slug = str(d.slug).trim().toLowerCase();
  const plan = str(d.plan || 'esencial');
  if (!nombre) throw new ApiError(400, 'Falta el nombre de la clínica');
  if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(slug)) throw new ApiError(400, 'El código de la clínica usa solo minúsculas, números y guiones (2 a 60)');
  if (!planes.PLANES.includes(plan)) throw new ApiError(400, 'Plan inválido');
  const mensualidad = d.mensualidad === undefined || d.mensualidad === '' ? 0 : monto(d.mensualidad);
  const adminNombre = str(d.adminNombre || 'Administrador').trim().slice(0, 120) || 'Administrador';
  // Prueba sin costo: mientras dura, la clínica no genera deuda.
  const meses = d.pruebaMeses === undefined || d.pruebaMeses === '' ? 0 : Number(d.pruebaMeses);
  if (!Number.isInteger(meses) || meses < 0 || meses > 6) throw new ApiError(400, 'La prueba sin costo puede ser de 0 a 6 meses');
  const clave = `Dova-${crypto.randomBytes(9).toString('base64url')}`;
  const cli = await pool.connect();
  try {
    await cli.query('BEGIN');
    const dup = await cli.query('SELECT 1 FROM clinicas WHERE slug=$1', [slug]);
    if (dup.rowCount) throw new ApiError(409, 'Ya existe una clínica con ese código');
    const c = await cli.query('INSERT INTO clinicas (nombre, slug, plan, mensualidad, plan_actualizado_en, prueba_hasta) VALUES ($1,$2,$3,$4,now(), CASE WHEN $5::int > 0 THEN ($6::date + ($5::int * interval \'1 month\'))::date END) RETURNING id', [nombre, slug, plan, mensualidad, meses, fechaISO(new Date())]);
    const cid = c.rows[0].id;
    const permisos = Object.fromEntries((await cli.query('SELECT id, codigo FROM permisos')).rows.map((p) => [p.codigo, p.id]));
    const roles = { admin: 'Administrador', gerente: 'Gerente', odontologo: 'Odontólogo', recepcion: 'Recepción', asistente: 'Asistente', helpdesk: 'Soporte técnico' };
    const rolId = {};
    for (const [codigo, nom] of Object.entries(roles)) {
      const r = await cli.query('INSERT INTO roles (clinica_id, codigo, nombre, es_sistema) VALUES ($1,$2,$3,true) RETURNING id', [cid, codigo, nom]);
      rolId[codigo] = r.rows[0].id;
      const lista = PERMISOS_POR_ROL[codigo] === '*' ? PERMISOS.map((p) => p.codigo) : (PERMISOS_POR_ROL[codigo] || []);
      for (const cod of new Set(lista)) if (permisos[cod]) await cli.query('INSERT INTO rol_permisos (rol_id, permiso_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [r.rows[0].id, permisos[cod]]);
    }
    await cli.query(`INSERT INTO recall_tipos (clinica_id, codigo, nombre, intervalo_meses, descripcion, color)
      SELECT $1, codigo, nombre, intervalo_meses, descripcion, color FROM recall_tipos WHERE clinica_id=(SELECT min(id) FROM clinicas WHERE id<>$1) ON CONFLICT DO NOTHING`, [cid]);
    await cli.query(`INSERT INTO usuarios (clinica_id, rol_id, nombre, username, password_hash, activo, es_admin_protegido, debe_cambiar_clave)
      VALUES ($1,$2,$3,'admin',$4,true,true,true)`, [cid, rolId.admin, adminNombre, await cifrado.cifrar(clave)]);
    await cli.query('COMMIT');
    await auditar(actor, cid, 'clinica_creada', { nombre, slug, plan, mensualidad, pruebaMeses: meses });
    return { id: cid, slug, usuario: 'admin', claveTemporal: clave, aviso: 'Anotá la clave ahora: no se vuelve a mostrar. Se pide cambiarla al ingresar.' };
  } catch (e) { await cli.query('ROLLBACK'); throw e; } finally { cli.release(); }
}

async function editar(id, d, actor) {
  const antes = await existe(id);
  const sets = []; const vals = [Number(id)];
  const poner = (col, v) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };
  if (d.plan !== undefined) { if (!planes.PLANES.includes(str(d.plan))) throw new ApiError(400, 'Plan inválido'); poner('plan', str(d.plan)); sets.push('plan_actualizado_en=now()'); }
  const extra = modulosValidos(d.modulosExtra, 'modulosExtra'); if (extra !== undefined) poner('modulos_extra', extra);
  const quitar = modulosValidos(d.modulosQuitar, 'modulosQuitar'); if (quitar !== undefined) poner('modulos_quitar', quitar);
  if (d.mensualidad !== undefined) poner('mensualidad', monto(d.mensualidad));
  if (d.nombre !== undefined) { const n = str(d.nombre).trim().slice(0, 150); if (!n) throw new ApiError(400, 'El nombre no puede quedar vacío'); poner('nombre', n); }
  // Datos del cliente (solo los ve el proveedor)
  // eslint-disable-next-line no-control-regex
  const texto = (v, max) => { const t = str(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max); return t || null; };
  if (d.contactoNombre !== undefined) poner('contacto_nombre', texto(d.contactoNombre, 120));
  if (d.contactoTelefono !== undefined) {
    const t = texto(d.contactoTelefono, 40);
    if (t && !/^[0-9+()\s-]{6,40}$/.test(t)) throw new ApiError(400, 'Teléfono de contacto inválido');
    poner('contacto_telefono', t);
  }
  if (d.contactoCorreo !== undefined) {
    const t = texto(d.contactoCorreo, 150);
    if (t && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) throw new ApiError(400, 'Correo de contacto inválido');
    poner('contacto_correo', t);
  }
  if (d.notas !== undefined) { vals.push(str(d.notas).slice(0, 4000).trim() || null); sets.push(`notas_plataforma=$${vals.length}`); }
  if (d.pruebaHasta !== undefined) {
    const f = str(d.pruebaHasta).slice(0, 10);
    if (f && (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(`${f}T12:00:00Z`)))) throw new ApiError(400, 'Fecha de fin de prueba inválida');
    poner('prueba_hasta', f || null);
  }
  if (!sets.length) throw new ApiError(400, 'No hay nada para cambiar');
  await query(`UPDATE clinicas SET ${sets.join(', ')} WHERE id=$1`, vals);
  olvidar();
  // En la auditoría no se guardan las notas internas completas, solo que cambiaron.
  const cambios = { ...d }; if (cambios.notas !== undefined) cambios.notas = '(cambiadas)';
  await auditar(actor, id, 'clinica_editada', { clinica: antes.nombre, cambios });
  return (await listar()).find((c) => c.id === Number(id));
}

async function suspender(id, motivo, actor) {
  const c = await existe(id);
  if (Number(id) === Number(actor.clinicaId)) throw new ApiError(400, 'No podés suspender tu propia clínica desde el panel');
  const m = str(motivo || 'Falta de pago').trim().slice(0, 200) || 'Falta de pago';
  await query('UPDATE clinicas SET activa=false, suspendida_motivo=$2 WHERE id=$1', [Number(id), m]);
  olvidar();
  await auditar(actor, id, 'clinica_suspendida', { clinica: c.nombre, motivo: m });
  return { ok: true };
}

async function reactivar(id, actor) {
  const c = await existe(id);
  await query('UPDATE clinicas SET activa=true, suspendida_motivo=NULL WHERE id=$1', [Number(id)]);
  olvidar();
  await auditar(actor, id, 'clinica_reactivada', { clinica: c.nombre });
  return { ok: true };
}

async function pagos(id) {
  await existe(id);
  const r = await query("SELECT id, to_char(periodo,'YYYY-MM') AS periodo, monto, fecha_pago, nota FROM suscripcion_pagos WHERE clinica_id=$1 ORDER BY periodo DESC LIMIT 60", [Number(id)]);
  return r.rows.map((p) => ({ ...p, monto: Number(p.monto) }));
}

async function registrarPago(id, d, actor) {
  const c = await existe(id);
  const periodo = primeroDelMes(d.periodo);
  const m = monto(d.monto);
  const nota = str(d.nota || '').trim().slice(0, 200) || null;
  let fecha = str(d.fechaPago || '').slice(0, 10);
  if (fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`)))) throw new ApiError(400, 'Fecha de pago inválida');
  fecha = fecha || require('../../utils/recurso').hoyIso();
  try {
    const r = await query('INSERT INTO suscripcion_pagos (clinica_id, periodo, monto, fecha_pago, nota, creado_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [Number(id), periodo, m, fecha, nota, actor.id]);
    await auditar(actor, id, 'clinica_pago_registrado', { clinica: c.nombre, periodo, monto: m });
    return { id: r.rows[0].id };
  } catch (e) {
    if (e.code === '23505') throw new ApiError(409, 'Ese mes ya figura como pagado');
    throw e;
  }
}

async function borrarPago(id, pagoId, actor) {
  const c = await existe(id);
  const r = await query('DELETE FROM suscripcion_pagos WHERE id=$1 AND clinica_id=$2 RETURNING periodo', [Number(pagoId), Number(id)]);
  if (!r.rowCount) throw new ApiError(404, 'Pago no encontrado');
  await auditar(actor, id, 'clinica_pago_eliminado', { clinica: c.nombre, periodo: r.rows[0].periodo });
  return { ok: true };
}

// ---- Resumen del negocio: cuántas clínicas, cuánto entra por mes, quién debe ----
async function resumen() {
  const cl = await listar();
  const mes = fechaISO(new Date()).slice(0, 7);
  const cobradoMes = await query("SELECT COALESCE(sum(monto),0)::bigint AS t, count(*)::int AS n FROM suscripcion_pagos WHERE to_char(periodo,'YYYY-MM')=$1", [mes]);
  const ultimos = await query(`SELECT to_char(periodo,'YYYY-MM') AS periodo, sum(monto)::bigint AS total FROM suscripcion_pagos
    WHERE periodo >= date_trunc('month', now()) - interval '5 months' GROUP BY 1 ORDER BY 1`);
  const reales = cl.filter((c) => !c.demo);
  const activas = reales.filter((c) => c.activa);
  const hace30 = Date.now() - 30 * 864e5;
  const pagan = activas.filter((c) => c.mensualidad > 0 && !c.enPrueba);
  return {
    mes,
    clinicas: reales.length,
    activas: activas.length,
    suspendidas: reales.filter((c) => !c.activa).length,
    enPrueba: activas.filter((c) => c.enPrueba).length,
    demo: cl.filter((c) => c.demo).length,
    mensualEsperado: pagan.reduce((a, c) => a + c.mensualidad, 0),
    cobradoMes: Number(cobradoMes.rows[0].t),
    pagosMes: cobradoMes.rows[0].n,
    deudaTotal: activas.reduce((a, c) => a + c.deuda, 0),
    conDeuda: activas.filter((c) => c.mesesAtraso > 0).map((c) => ({ id: c.id, nombre: c.nombre, meses: c.mesesAtraso, deuda: c.deuda })).sort((a, b) => b.deuda - a.deuda),
    pruebaPorVencer: activas.filter((c) => c.enPrueba && (Date.parse(`${c.pruebaHasta}T23:59:59`) - Date.now()) < 7 * 864e5).map((c) => ({ id: c.id, nombre: c.nombre, pruebaHasta: c.pruebaHasta })),
    sinUso: activas.filter((c) => !c.ultimoIngreso || new Date(c.ultimoIngreso).getTime() < hace30).map((c) => ({ id: c.id, nombre: c.nombre, ultimoIngreso: c.ultimoIngreso })),
    porPlan: planes.PLANES.map((p) => ({ plan: p, nombre: planes.NOMBRE_PLAN[p], cantidad: activas.filter((c) => c.plan === p).length })),
    ultimosMeses: ultimos.rows.map((r) => ({ periodo: r.periodo, total: Number(r.total) })),
  };
}

// ---- Ficha de una clínica: datos del cliente, uso del sistema (solo números) y usuarios ----
// Nunca devuelve datos de pacientes: solo cantidades.
async function detalle(id) {
  await existe(id);
  const cid = Number(id);
  const base = (await listar()).find((c) => c.id === cid);
  const c = (await query(`SELECT ruc, telefono, email, direccion, contacto_correo, notas_plataforma, plan_actualizado_en FROM clinicas WHERE id=$1`, [cid])).rows[0];
  const uso = (await query(`SELECT
      (SELECT count(*)::int FROM pacientes WHERE clinica_id=$1 AND activo) AS pacientes,
      (SELECT count(*)::int FROM pacientes WHERE clinica_id=$1 AND creado_en >= now() - interval '30 days') AS pacientes_nuevos_30,
      (SELECT count(*)::int FROM turnos WHERE clinica_id=$1 AND fecha >= (now() - interval '30 days')::date AND fecha <= now()::date) AS turnos_30,
      (SELECT count(*)::int FROM turnos WHERE clinica_id=$1 AND fecha > now()::date) AS turnos_futuros,
      (SELECT count(*)::int FROM sesiones s JOIN usuarios u ON u.id=s.usuario_id WHERE u.clinica_id=$1 AND s.cerrada_en IS NULL AND s.ultimo_uso > now() - interval '12 hours') AS sesiones_abiertas`, [cid])).rows[0];
  const usuarios = (await query(`SELECT u.id, u.nombre, u.username, u.activo, u.ultimo_login, u.es_admin_protegido, u.debe_cambiar_clave, r.nombre AS rol
    FROM usuarios u LEFT JOIN roles r ON r.id=u.rol_id WHERE u.clinica_id=$1 AND u.eliminado_en IS NULL ORDER BY u.es_admin_protegido DESC, u.activo DESC, u.nombre`, [cid])).rows;
  const historial = (await query(`SELECT accion, usuario_nombre, detalle, creado_en FROM auditoria
    WHERE modulo='plataforma' AND entidad_id=$1 ORDER BY creado_en DESC LIMIT 25`, [String(cid)])).rows;
  return {
    ...base,
    ruc: c.ruc || null, telefono: c.telefono || null, email: c.email || null, direccion: c.direccion || null,
    contactoCorreo: c.contacto_correo || null, notas: c.notas_plataforma || '',
    planCambiadoEn: c.plan_actualizado_en,
    uso: {
      pacientes: uso.pacientes, pacientesNuevos30: uso.pacientes_nuevos_30, turnos30: uso.turnos_30, turnosFuturos: uso.turnos_futuros, sesionesAbiertas: uso.sesiones_abiertas,
    },
    usuarios: usuarios.map((u) => ({
      id: u.id, nombre: u.nombre, usuario: u.username, rol: u.rol, activo: u.activo, ultimoIngreso: u.ultimo_login, principal: u.es_admin_protegido, debeCambiarClave: u.debe_cambiar_clave,
    })),
    historial: historial.map((h) => ({ accion: h.accion, por: h.usuario_nombre, detalle: h.detalle, cuando: h.creado_en })),
  };
}

// ---- Soporte: nueva contraseña temporal para el administrador principal de la clínica ----
async function nuevaClaveAdmin(id, actor) {
  const c = await existe(id);
  const u = (await query('SELECT id, username FROM usuarios WHERE clinica_id=$1 AND es_admin_protegido AND eliminado_en IS NULL ORDER BY id LIMIT 1', [Number(id)])).rows[0];
  if (!u) throw new ApiError(404, 'La clínica no tiene administrador principal');
  if (Number(u.id) === Number(actor.id)) throw new ApiError(400, 'Tu propia contraseña se cambia desde Configuración');
  const clave = `Dova-${crypto.randomBytes(9).toString('base64url')}`;
  const hash = await cifrado.cifrar(clave);
  await require('../../config/db').conCandado(`usuario:${Number(u.id)}`, async () => {
    await query('UPDATE usuarios SET password_hash=$2, debe_cambiar_clave=true, activo=true WHERE id=$1', [u.id, hash]);
    await require('../../utils/sesiones').invalidarSesiones(u.id, 'clave_por_soporte');
  });
  await auditar(actor, id, 'clinica_clave_admin', { clinica: c.nombre, usuario: u.username });
  return { usuario: u.username, claveTemporal: clave, aviso: 'Anotá la clave ahora: no se vuelve a mostrar. Se pide cambiarla al ingresar y se cerraron sus sesiones abiertas.' };
}

// ---- Soporte: cerrar todas las sesiones abiertas de la clínica (por ejemplo, ante un robo de equipo) ----
async function cerrarSesiones(id, actor) {
  const c = await existe(id);
  const us = (await query('SELECT id FROM usuarios WHERE clinica_id=$1 AND id<>$2', [Number(id), Number(actor.id)])).rows;
  const ses = require('../../utils/sesiones');
  for (const u of us) await ses.invalidarSesiones(u.id, 'cierre_por_soporte');
  await auditar(actor, id, 'clinica_sesiones_cerradas', { clinica: c.nombre, usuarios: us.length });
  return { ok: true, usuarios: us.length };
}

// ---- Cobros de un mes: qué clínica pagó y cuál falta ----
async function cobros(mes) {
  const periodo = primeroDelMes(mes || fechaISO(new Date()));
  const cl = (await listar()).filter((c) => !c.demo);
  const pg = (await query('SELECT id, clinica_id, monto, fecha_pago, nota FROM suscripcion_pagos WHERE periodo=$1', [periodo])).rows;
  const porClinica = new Map(pg.map((p) => [p.clinica_id, p]));
  const filas = cl.filter((c) => c.activa || porClinica.has(c.id)).map((c) => {
    const p = porClinica.get(c.id);
    return {
      id: c.id, nombre: c.nombre, plan: c.nombrePlan, mensualidad: c.mensualidad, activa: c.activa, enPrueba: c.enPrueba,
      pago: p ? { id: p.id, monto: Number(p.monto), fechaPago: fechaISO(p.fecha_pago), nota: p.nota } : null,
    };
  });
  const cobran = filas.filter((f) => f.activa && f.mensualidad > 0 && !f.enPrueba);
  return {
    mes: periodo.slice(0, 7),
    esperado: cobran.reduce((a, f) => a + f.mensualidad, 0),
    cobrado: filas.reduce((a, f) => a + (f.pago ? f.pago.monto : 0), 0),
    faltan: cobran.filter((f) => !f.pago).length,
    filas,
  };
}

module.exports = { cobros, catalogo, listar, crear, editar, suspender, reactivar, pagos, registrarPago, borrarPago, resumen, detalle, nuevaClaveAdmin, cerrarSesiones };
