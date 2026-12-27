/* Unir fichas repetidas.
   GET  /pacientes/repetidos                 posibles repetidas y uniones hechas
   GET  /pacientes/:id/unir/:otroId          vista previa: las dos fichas y qué se pasa
   POST /pacientes/:id/unir                  {otroId, cedulasDistintas?} todo lo de «otro» pasa a :id
   POST /pacientes/repetidos/distintos       {a, b} «no son la misma persona»
   POST /pacientes/uniones/:id/deshacer
   Las tablas que se mueven salen del esquema (toda columna `paciente_id`): una tabla nueva entra sola. */
const express = require('express');
const { query, conCandado } = require('../../config/db');
const { requirePermiso } = require('../../middlewares/rbac.middleware');
const { ApiError } = require('../../middlewares/error.middleware');
const auditoria = require('../../utils/auditoria');
const { limpiarCi } = require('../../utils/cedula');

const router = express.Router();
const permiso = [requirePermiso('pacientes.delete'), requirePermiso('pacientes.edit')];
const h = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (e) { next(e); } };
const entero = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0 || n > 2147483647) throw new ApiError(400, 'Paciente inválido'); return n; };

// Estas se resuelven aparte (solo puede haber una por paciente) o se quedan en su ficha (registro de quién la abrió).
const APARTE = ['odontograma_piezas', 'paciente_recalls', 'web_cuentas', 'ficha_accesos'];
const TEXTOS = ['alergias', 'medicamentos', 'antecedentes_medicos', 'antecedentes_odontologicos', 'observaciones', 'contacto_emergencia'];
const DATOS = ['ci', 'fecha_nacimiento', 'sexo', 'telefono', 'whatsapp', 'email', 'direccion', 'ciudad', 'ocupacion', 'odontologo_principal_id', 'fuente_referencia',
  'referido_por_paciente_id', 'responsable_paciente_id', 'responsable_nombre', 'responsable_parentesco', 'responsable_telefono', 'responsable_ci', 'grupo_familiar',
  'grupo_sanguineo', 'lista_precio_id', 'ruc', 'razon_social', 'odontograma_denticion'];
const NOMBRES = { turnos: 'Turnos', pagos: 'Cobros', presupuestos: 'Presupuestos', planes_pago: 'Planes de cuotas', planes_tratamiento: 'Planes de tratamiento', facturas: 'Facturas',
  historia_clinica: 'Historia clínica', recetas: 'Recetas', consentimientos: 'Consentimientos', estudios: 'Estudios', fotos_clinicas: 'Fotos', ajustes_cuenta: 'Cargos y ajustes',
  paciente_notas: 'Notas internas', orto_casos: 'Ortodoncia', laboratorio: 'Trabajos de laboratorio' };

let tablas = null;
async function tablasDePaciente() {
  if (!tablas) {
    const r = await query(`SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name)
      WHERE c.table_schema='public' AND x.table_type='BASE TABLE' AND c.column_name='paciente_id' ORDER BY 1`);
    tablas = r.rows.map((x) => x.t).filter((t) => /^[a-z_]+$/.test(t) && !APARTE.includes(t));
  }
  return tablas;
}
// Qué registro del paciente depende de cuál (el cobro de un presupuesto, el cargo de un turno…), según las claves de la base.
async function vinculos() {
  const ts = await tablasDePaciente();
  const r = await query(`SELECT k.conrelid::regclass::text AS hija, a.attname AS columna, k.confrelid::regclass::text AS madre
    FROM pg_constraint k JOIN pg_attribute a ON a.attrelid=k.conrelid AND a.attnum=k.conkey[1] WHERE k.contype='f' AND array_length(k.conkey,1)=1`);
  const sql = r.rows.filter((v) => ts.includes(v.hija) && ts.includes(v.madre)).map((v) => [v.hija, `h.${v.columna} IN (SELECT m.id FROM ${v.madre} m WHERE m.paciente_id=$1)`]);
  const cuotas = r.rows.filter((v) => ts.includes(v.hija) && v.madre === 'cuotas').map((v) => [v.hija, `h.${v.columna} IN (SELECT c.id FROM cuotas c JOIN planes_pago pp ON pp.id=c.plan_pago_id WHERE pp.paciente_id=$1)`]);
  // Una factura sigue a sus cobros solo si todos son de esa ficha.
  const facturas = ['facturas', `EXISTS (SELECT 1 FROM factura_pagos fp WHERE fp.factura_id=h.id) AND NOT EXISTS (SELECT 1 FROM factura_pagos fp JOIN pagos g ON g.id=fp.pago_id WHERE fp.factura_id=h.id AND g.paciente_id<>$1)`];
  return [...sql, ...cuotas, facturas];
}
const vacio = (v) => v === null || v === undefined || String(v).trim() === '';
const saldo = async (ids) => Number((await query('SELECT COALESCE(sum(debe-haber),0)::float8 AS s FROM dova_cuenta WHERE paciente_id = ANY($1::int[])', [ids])).rows[0].s);

// Todo lo de las dos fichas queda quieto mientras se mueve, antes de tocar los pacientes: nadie anula un cobro ni suma una sesión en el medio.
// NO KEY: un cobro que se está guardando para ese presupuesto no queda trabado con esto (se cruzarían las esperas).
async function frenar(ids) {
  for (const t of await tablasDePaciente()) await query(`SELECT id FROM ${t} WHERE paciente_id = ANY($1::int[]) ORDER BY id FOR NO KEY UPDATE`, [ids]);
}
// Si en el mismo instante cambió algo de la cuenta (o dos personas se cruzaron), se vuelve a intentar desde cero.
async function conReintento(fn) {
  for (let i = 1; ; i += 1) {
    try { return await fn(); } catch (e) { if (i >= 5 || !(e.cruce || ['40P01', '40001'].includes(e.code))) throw e; await new Promise((ok) => setTimeout(ok, 60 * i)); }
  }
}
const cruce = (texto) => Object.assign(new ApiError(409, texto), { cruce: true });

async function dos(clinicaId, id, otroId, bloquear) {
  const a = entero(id); const b = entero(otroId);
  if (a === b) throw new ApiError(400, 'Elegí dos fichas distintas');
  // FOR UPDATE: un cobro o un turno que se esté guardando para cualquiera de las dos espera a que termine la unión.
  const r = await query(`SELECT * FROM pacientes WHERE clinica_id=$1 AND id = ANY($2::int[]) ORDER BY id${bloquear ? ' FOR UPDATE' : ''}`, [clinicaId, [a, b]]);
  const p = r.rows.find((x) => x.id === a); const o = r.rows.find((x) => x.id === b);
  if (!p || !o) throw new ApiError(404, 'Paciente no encontrado');
  if (!p.activo) throw new ApiError(409, 'La ficha que queda está eliminada. Restaurala primero.');
  if (o.unida_a) throw new ApiError(409, 'Esa ficha ya se unió a otra');
  return { p, o };
}
const cedulasDistintas = (p, o) => !vacio(p.ci) && !vacio(o.ci) && limpiarCi(p.ci) !== limpiarCi(o.ci);

// Lo que cambia en la ficha que queda: se completa lo vacío y los textos clínicos se suman, nunca se pierden.
function juntar(p, o) {
  const cambios = {};
  for (const k of DATOS) if (vacio(p[k]) && !vacio(o[k]) && !(k.endsWith('_paciente_id') && o[k] === p.id)) cambios[k] = o[k];
  for (const k of TEXTOS) {
    if (vacio(o[k])) continue;
    if (vacio(p[k])) cambios[k] = o[k];
    else if (!p[k].toLowerCase().includes(o[k].trim().toLowerCase())) cambios[k] = `${p[k].trim()}\n${o[k].trim()}`;
  }
  // Si en alguna de las dos pidió que no le escriban, se respeta.
  for (const k of ['acepta_whatsapp', 'acepta_recordatorios']) if (p[k] && !o[k]) cambios[k] = false;
  return cambios;
}

const FICHA = (p, s) => ({ id: p.id, nombre: p.nombre, apellido: p.apellido, ci: p.ci, fechaNacimiento: p.fecha_nacimiento, telefono: p.telefono || p.whatsapp, email: p.email, creadoEn: p.creado_en, activo: p.activo, saldo: s });

async function contar(id) {
  const ts = await tablasDePaciente();
  const r = await query(ts.map((t) => `SELECT '${t}' AS t, count(*)::int AS n FROM ${t} WHERE paciente_id=$1`).join(' UNION ALL '), [id]);
  const n = Object.fromEntries(r.rows.map((x) => [x.t, x.n]));
  const lista = Object.keys(NOMBRES).filter((t) => n[t]).map((t) => ({ que: NOMBRES[t], cantidad: n[t] }));
  const otros = r.rows.filter((x) => !NOMBRES[x.t]).reduce((s, x) => s + x.n, 0);
  if (otros) lista.push({ que: 'Otros registros', cantidad: otros });
  return lista;
}

async function vistaPrevia(clinicaId, id, otroId) {
  const { p, o } = await dos(clinicaId, id, otroId);
  const [sp, so, np, no] = [await saldo([p.id]), await saldo([o.id]), await contar(p.id), await contar(o.id)];
  const cambios = juntar(p, o);
  return {
    queda: { ...FICHA(p, sp), tiene: np }, seUne: { ...FICHA(o, so), tiene: no }, saldoFinal: sp + so, cedulasDistintas: cedulasDistintas(p, o),
    nacimientoDistinto: !vacio(p.fecha_nacimiento) && !vacio(o.fecha_nacimiento) && p.fecha_nacimiento !== o.fecha_nacimiento,
    seCompleta: Object.keys(cambios).filter((k) => vacio(p[k])).length, textosSumados: TEXTOS.filter((k) => cambios[k] && !vacio(p[k])),
  };
}

async function unir(clinicaId, id, d, usuario) {
  const r = await conReintento(() => conCandado([`paciente:unir:${clinicaId}`], async () => {
    await frenar([entero(id), entero(d.otroId)]);
    const { p, o } = await dos(clinicaId, id, d.otroId, true);
    if (cedulasDistintas(p, o) && d.cedulasDistintas !== true) throw new ApiError(409, 'Las dos fichas tienen cédulas distintas. Confirmá que son la misma persona.');
    const antes = await saldo([p.id, o.id]);
    const movidos = {};
    await query("SELECT set_config('dova.uniendo_fichas','on',true)");
    for (const t of await tablasDePaciente()) {
      const extra = t === 'consentimientos' ? ', paciente_firma_id=COALESCE(paciente_firma_id, paciente_id)' : '';
      const m = await query(`UPDATE ${t} SET paciente_id=$1${extra} WHERE paciente_id=$2 RETURNING id`, [p.id, o.id]);
      if (m.rowCount) movidos[t] = m.rows.map((x) => x.id);
    }
    await query("SELECT set_config('dova.uniendo_fichas','off',true)");

    // Odontograma: lo que falta pasa; si las dos tienen algo cargado en la misma cara, vale lo último.
    const odo = (await query(`UPDATE odontograma_piezas x SET paciente_id=$1 WHERE paciente_id=$2
      AND NOT EXISTS (SELECT 1 FROM odontograma_piezas y WHERE y.paciente_id=$1 AND y.pieza=x.pieza AND y.superficie=x.superficie) RETURNING id`, [p.id, o.id])).rows.map((x) => x.id);
    const odoCambios = (await query(`SELECT y.id, y.estado, y.tratamiento, y.observacion, y.odontologo_id, y.actualizado_en, x.id AS de FROM odontograma_piezas x
      JOIN odontograma_piezas y ON y.paciente_id=$1 AND y.pieza=x.pieza AND y.superficie=x.superficie WHERE x.paciente_id=$2 AND x.actualizado_en > y.actualizado_en`, [p.id, o.id])).rows;
    for (const c of odoCambios) {
      await query(`UPDATE odontograma_piezas y SET estado=x.estado, tratamiento=x.tratamiento, observacion=x.observacion, odontologo_id=x.odontologo_id, actualizado_en=x.actualizado_en
        FROM odontograma_piezas x WHERE y.id=$1 AND x.id=$2`, [c.id, c.de]);
    }
    // Controles periódicos: uno por tipo; si están en las dos, queda el que se hizo último.
    const rec = (await query(`UPDATE paciente_recalls x SET paciente_id=$1 WHERE paciente_id=$2
      AND NOT EXISTS (SELECT 1 FROM paciente_recalls y WHERE y.paciente_id=$1 AND y.recall_tipo_id=x.recall_tipo_id) RETURNING id`, [p.id, o.id])).rows.map((x) => x.id);
    const recCambios = (await query(`SELECT y.id, y.ultima_fecha, y.proxima_fecha, y.estado, x.ultima_fecha AS u, x.proxima_fecha AS px, x.estado AS e FROM paciente_recalls x
      JOIN paciente_recalls y ON y.paciente_id=$1 AND y.recall_tipo_id=x.recall_tipo_id WHERE x.paciente_id=$2 AND x.ultima_fecha IS NOT NULL AND (y.ultima_fecha IS NULL OR x.ultima_fecha > y.ultima_fecha)`, [p.id, o.id])).rows;
    for (const c of recCambios) await query('UPDATE paciente_recalls SET ultima_fecha=$2, proxima_fecha=$3, estado=$4, actualizado_en=now() WHERE id=$1', [c.id, c.u, c.px, c.e]);
    // Cuenta web: si la que queda no tiene, pasa; si tiene, la otra se cierra.
    const cuenta = (await query(`UPDATE web_cuentas x SET paciente_id=$1, version_token=version_token+1 WHERE paciente_id=$2
      AND NOT EXISTS (SELECT 1 FROM web_cuentas y WHERE y.paciente_id=$1) RETURNING id`, [p.id, o.id])).rows.map((x) => x.id);
    const cerrada = (await query('UPDATE web_cuentas SET activa=false, version_token=version_token+1 WHERE paciente_id=$1 AND activa RETURNING id', [o.id])).rows.map((x) => x.id);

    // Familiares y referidos que apuntaban a la ficha unida.
    const familia = {};
    for (const k of ['referido_por_paciente_id', 'responsable_paciente_id']) {
      familia[k] = (await query(`UPDATE pacientes SET ${k}=$1 WHERE clinica_id=$3 AND ${k}=$2 AND id<>$1 RETURNING id`, [p.id, o.id, clinicaId])).rows.map((x) => x.id);
    }
    const cambios = juntar(p, o); const previo = Object.fromEntries(Object.keys(cambios).map((k) => [k, p[k]]));
    for (const k of ['referido_por_paciente_id', 'responsable_paciente_id']) if (p[k] === o.id) { cambios[k] = null; previo[k] = o.id; }
    await query('UPDATE pacientes SET activo=false, unida_a=$2, ci=NULL, actualizado_en=now() WHERE id=$1', [o.id, p.id]);
    const ks = Object.keys(cambios);
    if (ks.length) await query(`UPDATE pacientes SET ${ks.map((k, i) => `${k}=$${i + 2}`).join(', ')}, actualizado_en=now() WHERE id=$1`, [p.id, ...ks.map((k) => cambios[k])]);
    // Quien se había unido antes a la ficha que ahora se une, pasa a apuntar a la definitiva.
    const cadena = (await query('UPDATE pacientes SET unida_a=$1 WHERE unida_a=$2 RETURNING id', [p.id, o.id])).rows.map((x) => x.id);

    if (Math.abs(await saldo([p.id]) - antes) > 0.001 || Math.abs(await saldo([o.id])) > 0.001) throw cruce('Alguien está cambiando la cuenta de este paciente. No se unió nada: probá de nuevo.');
    const datos = { movidos, odo, odoCambios, rec, recCambios: recCambios.map(({ u: _u, px: _p, e: _e, ...x }) => x), cuenta, cerrada, familia, cadena, cambios, previo, otro: { ci: o.ci, activo: o.activo } };
    const u = (await query('INSERT INTO pacientes_uniones (clinica_id, principal_id, unida_id, datos, usuario_id, usuario_nombre) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [clinicaId, p.id, o.id, JSON.stringify(datos), usuario.id, usuario.nombre])).rows[0];
    return { unionId: u.id, pacienteId: p.id, unidaId: o.id, registros: Object.values(movidos).reduce((s, l) => s + l.length, 0) + odo.length + rec.length };
  }));
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'unir_fichas', modulo: 'pacientes', entidadId: r.pacienteId, detalle: { fichaUnida: r.unidaId, registros: r.registros } });
  return r;
}

// Vuelve cada registro a su ficha. Lo que se cargó después de unir queda en la principal, salvo lo que depende de algo
// que vuelve: el cobro de una cuota de la otra ficha se va con su cuota.
async function deshacer(clinicaId, unionId, usuario) {
  const r = await conReintento(() => conCandado([`paciente:unir:${clinicaId}`], async () => {
    const u = (await query('SELECT * FROM pacientes_uniones WHERE clinica_id=$1 AND id=$2 FOR UPDATE', [clinicaId, entero(unionId)])).rows[0];
    if (!u) throw new ApiError(404, 'No se encontró esa unión');
    if (u.deshecha_en) throw new ApiError(409, 'Esa unión ya se deshizo');
    await frenar([u.principal_id, u.unida_id]);
    const p = (await query('SELECT * FROM pacientes WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [[u.principal_id, u.unida_id]])).rows.find((x) => x.id === u.principal_id);
    if (p.unida_a) throw new ApiError(409, 'Esta ficha después se unió a otra. Deshacé primero esa unión.');
    const { datos: d, unida_id: o } = u; const total = await saldo([p.id, o]);
    await query("SELECT set_config('dova.uniendo_fichas','on',true)");
    for (const [t, ids] of Object.entries(d.movidos)) {
      if (!(await tablasDePaciente()).includes(t)) continue;
      await query(`UPDATE ${t} SET paciente_id=$1${t === 'consentimientos' ? ', paciente_firma_id=COALESCE(paciente_firma_id, paciente_id)' : ''} WHERE paciente_id=$2 AND id = ANY($3::int[])`, [o, p.id, ids]);
    }
    const lazos = await vinculos();
    for (let vuelta = 0, hubo = true; hubo && vuelta < 10; vuelta += 1) {
      hubo = false;
      for (const [t, cond] of lazos) if ((await query(`UPDATE ${t} h SET paciente_id=$1${t === 'consentimientos' ? ', paciente_firma_id=COALESCE(paciente_firma_id, paciente_id)' : ''} WHERE h.paciente_id=$2 AND ${cond}`, [o, p.id])).rowCount) hubo = true;
    }
    await query("SELECT set_config('dova.uniendo_fichas','off',true)");
    for (const c of d.odoCambios) await query('UPDATE odontograma_piezas SET estado=$2, tratamiento=$3, observacion=$4, odontologo_id=$5, actualizado_en=$6 WHERE id=$1 AND actualizado_en=(SELECT actualizado_en FROM odontograma_piezas WHERE id=$7)', [c.id, c.estado, c.tratamiento, c.observacion, c.odontologo_id, c.actualizado_en, c.de]);
    await query('UPDATE odontograma_piezas SET paciente_id=$1 WHERE paciente_id=$2 AND id = ANY($3::int[])', [o, p.id, d.odo]);
    for (const c of d.recCambios) await query('UPDATE paciente_recalls SET ultima_fecha=$2, proxima_fecha=$3, estado=$4 WHERE id=$1', [c.id, c.ultima_fecha, c.proxima_fecha, c.estado]);
    await query('UPDATE paciente_recalls SET paciente_id=$1 WHERE paciente_id=$2 AND id = ANY($3::int[])', [o, p.id, d.rec]);
    await query('UPDATE web_cuentas SET paciente_id=$1, version_token=version_token+1 WHERE paciente_id=$2 AND id = ANY($3::int[])', [o, p.id, d.cuenta]);
    await query('UPDATE web_cuentas SET activa=true WHERE id = ANY($1::int[])', [d.cerrada]);
    for (const [k, ids] of Object.entries(d.familia)) if (['referido_por_paciente_id', 'responsable_paciente_id'].includes(k)) await query(`UPDATE pacientes SET ${k}=$1 WHERE ${k}=$2 AND id = ANY($3::int[])`, [o, p.id, ids]);
    // Solo se vuelve atrás lo que nadie tocó después de la unión.
    const vuelven = Object.keys(d.previo).filter((k) => [...DATOS, ...TEXTOS, 'acepta_whatsapp', 'acepta_recordatorios'].includes(k) && String(p[k] ?? '') === String(d.cambios[k] ?? ''));
    if (vuelven.length) await query(`UPDATE pacientes SET ${vuelven.map((k, i) => `${k}=$${i + 2}`).join(', ')}, actualizado_en=now() WHERE id=$1`, [p.id, ...vuelven.map((k) => d.previo[k])]);
    const ocupada = d.otro.ci && (await query('SELECT 1 FROM pacientes WHERE clinica_id=$1 AND ci=$2 AND id<>$3', [clinicaId, d.otro.ci, o])).rowCount;
    await query('UPDATE pacientes SET activo=$2, unida_a=NULL, ci=$3, actualizado_en=now() WHERE id=$1', [o, d.otro.activo, ocupada ? null : d.otro.ci]);
    await query('UPDATE pacientes SET unida_a=$1 WHERE unida_a=$2 AND id = ANY($3::int[])', [o, p.id, d.cadena]);
    if (Math.abs(await saldo([p.id, o]) - total) > 0.001) throw cruce('Alguien está cambiando la cuenta de este paciente. No se separó nada: probá de nuevo.');
    await query('UPDATE pacientes_uniones SET deshecha_en=now(), deshecha_por=$2 WHERE id=$1', [u.id, usuario.nombre]);
    return { pacienteId: p.id, separadaId: o };
  }));
  await auditoria.registrar({ clinicaId, usuarioId: usuario.id, usuarioNombre: usuario.nombre, accion: 'separar_fichas', modulo: 'pacientes', entidadId: r.pacienteId, detalle: { fichaSeparada: r.separadaId } });
  return r;
}

const NORM = (c) => `translate(lower(regexp_replace(btrim(${c}), '\\s+', ' ', 'g')), 'áéíóúàèìòùäëïöüâêîôûñ', 'aeiouaeiouaeiouaeioun')`;
const TEL = "NULLIF(right(regexp_replace(COALESCE(NULLIF(telefono,''), whatsapp, ''), '\\D', '', 'g'), 9), '')";
async function repetidos(clinicaId) {
  // Al menos una de las dos sin cédula (con cédulas distintas son dos personas: homónimos, familiares).
  // Mismo nombre completo, o mismo teléfono y mismo primer nombre.
  const r = await query(`WITH f AS MATERIALIZED (
      SELECT id, nombre, apellido, NULLIF(dova_ci(ci),'') AS ci, fecha_nacimiento AS nac, telefono, creado_en, ${NORM("nombre || ' ' || apellido")} AS completo, split_part(${NORM('nombre')}, ' ', 1) AS primero, ${TEL} AS tel
      FROM pacientes WHERE clinica_id=$1 AND activo
    ), s AS (SELECT * FROM f WHERE ci IS NULL), pares AS (
      SELECT least(a.id,b.id) AS a, greatest(a.id,b.id) AS b, 1 AS nivel FROM s a JOIN f b ON b.completo=a.completo AND b.id<>a.id
      UNION SELECT least(a.id,b.id), greatest(a.id,b.id), 2 FROM s a JOIN f b ON b.tel=a.tel AND b.primero=a.primero AND b.id<>a.id AND length(a.tel)=9
      UNION SELECT a.id, b.id, 0 FROM f a JOIN f b ON b.ci=a.ci AND b.id>a.id
    ), unicos AS (SELECT a, b, min(nivel) AS nivel, bool_or(nivel=1) AND bool_or(nivel=2) AS ambos FROM pares GROUP BY 1,2)
    SELECT u.a, u.b, u.nivel, u.ambos, count(*) OVER () AS total, row_to_json(x.*) AS fa, row_to_json(y.*) AS fb FROM unicos u JOIN f x ON x.id=u.a JOIN f y ON y.id=u.b
    WHERE (x.nac IS NULL OR y.nac IS NULL OR x.nac=y.nac)
      AND NOT EXISTS (SELECT 1 FROM pacientes_distintos d WHERE d.menor_id=u.a AND d.mayor_id=u.b)
    ORDER BY u.nivel=0 DESC, u.ambos DESC, u.nivel, u.a DESC LIMIT 100`, [clinicaId]);
  const uniones = (await query(`SELECT u.id, u.creado_en AS "creadoEn", u.usuario_nombre AS usuario, p.id AS "pacienteId", p.nombre || ' ' || p.apellido AS paciente, o.nombre || ' ' || o.apellido AS unida, u.unida_id AS "unidaId",
      u.deshecha_en AS "deshechaEn", u.deshecha_por AS "deshechaPor" FROM pacientes_uniones u JOIN pacientes p ON p.id=u.principal_id JOIN pacientes o ON o.id=u.unida_id WHERE u.clinica_id=$1 ORDER BY u.id DESC LIMIT 50`, [clinicaId])).rows;
  const ficha = (x) => ({ id: x.id, nombre: `${x.nombre} ${x.apellido}`, ci: x.ci, telefono: x.telefono, fechaNacimiento: x.nac, creadoEn: x.creado_en });
  return {
    total: r.rowCount ? Number(r.rows[0].total) : 0, uniones,
    pares: r.rows.map((x) => ({ a: ficha(x.fa), b: ficha(x.fb), motivo: x.nivel === 0 ? 'Misma cédula' : x.ambos ? 'Mismo nombre y teléfono' : x.nivel === 1 ? 'Mismo nombre' : 'Mismo teléfono y primer nombre' })),
  };
}

async function distintos(clinicaId, d, usuario) {
  const ids = [entero(d.a), entero(d.b)].sort((x, y) => x - y);
  if (ids[0] === ids[1] || (await query('SELECT 1 FROM pacientes WHERE clinica_id=$1 AND id = ANY($2::int[])', [clinicaId, ids])).rowCount !== 2) throw new ApiError(404, 'Paciente no encontrado');
  await query('INSERT INTO pacientes_distintos (clinica_id, menor_id, mayor_id, usuario_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [clinicaId, ...ids, usuario.id]);
  return { ok: true };
}

router.get('/repetidos', permiso, h((q) => repetidos(q.clinicaId)));
router.post('/repetidos/distintos', permiso, h((q) => distintos(q.clinicaId, q.body || {}, q.usuario)));
router.post('/uniones/:id/deshacer', permiso, h((q) => deshacer(q.clinicaId, q.params.id, q.usuario)));
router.get('/:id/unir/:otroId', permiso, h((q) => vistaPrevia(q.clinicaId, q.params.id, q.params.otroId)));
router.post('/:id/unir', permiso, h((q) => unir(q.clinicaId, q.params.id, q.body || {}, q.usuario)));

module.exports = router;
Object.assign(module.exports, { unir, deshacer, repetidos, vistaPrevia });
